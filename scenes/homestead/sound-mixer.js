// The WebAudio graph of the soundscape, built once per AudioContext (the live one, or an
// OfflineAudioContext for test renders):
//
//   beds (looping buffers through filters) ─┐
//   zone channels (beds -> lowpass -> pan) ──┼─> buses ─> world ─> highpass ─> hush shelf ─> air lowpass ─┐
//   voice strips (pooled one-shots) ─────────┘     │                                                     ├─> master ─> limiter ─> trim ─> out
//   strip sends ─> reverb (convolver) ─> world      └── ui and foley buses (not hushed) ──────────────────┘
//
// The snow hush darkens the world, not your own steps: the crunch underfoot stays crisp.
//
// Nothing is created per frame. One-shots borrow a pooled strip (gain, pan, lowpass, reverb send) and
// only their AudioBufferSourceNode is new (WebAudio sources are single-use by design). Strips, beds and
// zone channels are wired into the graph only while they sound (a bed stops its source after a few
// silent seconds), so the idle parts of the graph cost nothing on the audio thread.

export const BUSES = ['wind', 'rain', 'storm', 'water', 'forest', 'birds', 'night', 'animals', 'places', 'foley', 'ui'];
const DRY = new Set(['ui', 'foley']); // buses that skip the weather hush
const STEAL = 0.016; // a stolen voice fades out over this long before the new one starts (no clicks)

// voice pools per bus: [strips, options]
const POOLS = {
  birds: [8, { lp: true, send: true }],
  animals: [8, { lp: true, send: true }],
  night: [5, { lp: true, send: true }],
  water: [4, { lp: true, send: true }],
  places: [8, { lp: true, send: true }],
  foley: [8, { lp: true, send: true }],
  forest: [4, { lp: true, send: true }],
  rain: [10, { lp: true, send: false }],
  storm: [3, { lp: true, send: true }],
  ui: [4, {}],
};

class Strip {
  constructor(mx, dest, { lp = false, send = false }) {
    const ac = mx.ac;
    this.amp = ac.createGain();
    this.amp.gain.value = 0;
    this.pan = ac.createStereoPanner();
    this.amp.connect(this.pan);
    this.tail = this.pan;
    this.lp = null;
    if (lp) {
      this.lp = ac.createBiquadFilter();
      this.lp.type = 'lowpass';
      this.lp.frequency.value = 18000;
      this.lp.Q.value = 0.5;
      this.pan.connect(this.lp);
      this.tail = this.lp;
    }
    this.dest = dest;
    this.send = null;
    if (send) {
      this.send = ac.createGain();
      this.send.gain.value = 0;
      this.send.connect(mx.verbIn);
    }
    this.until = 0;
    this.src = null;
    this.active = 0; // sources playing or scheduled; the strip is only wired into the graph meanwhile
    this.ended = (e) => {
      e.target.disconnect();
      if (--this.active <= 0) {
        this.active = 0;
        this.tail.disconnect();
      }
    };
  }
  /** wire the strip in for one more source */
  use() {
    if (this.active++ === 0) {
      this.tail.connect(this.dest);
      if (this.send) this.tail.connect(this.send);
    }
  }
}

class Pool {
  constructor(mx, dest, n, opts) {
    this.strips = [];
    for (let i = 0; i < n; i++) this.strips.push(new Strip(mx, dest, opts));
  }
  /** a strip free at time t (or the one that frees up soonest) */
  get(t) {
    const S = this.strips;
    let best = S[0];
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (s.until <= t) return s;
      if (s.until < best.until) best = s;
    }
    return best;
  }
}

/**
 * A looping layer: buffer -> filters -> gain -> dest (an AudioNode or a Channel). The source runs
 * only while the layer is audible, and the layer is only wired into the graph meanwhile, so silent
 * layers cost nothing.
 */
export class Bed {
  constructor(mx, key, dest, chain = [], { rate = 1 } = {}) {
    this.mx = mx;
    this.key = key;
    this.rate = rate;
    this.gain = mx.ac.createGain();
    this.gain.gain.value = 0;
    this.filters = chain.map(([type, f, q = 0.707, g = 0]) => mx.biquad(type, f, q, g));
    let head = this.gain;
    for (let i = this.filters.length - 1; i >= 0; i--) {
      this.filters[i].connect(head);
      head = this.filters[i];
    }
    this.head = head;
    this.channel = dest instanceof Channel ? dest : null;
    this.dest = this.channel ? this.channel.in : dest;
    this.linked = false;
    this.src = null;
    this.v = 0;
    this.quiet = -1;
    this.norm = 1; // makes up for what the filters take away (set by the owner)
    this.fv = this.filters.map((f) => f.frequency.value);
  }
  /** level is linear (1 = about -20 dBFS rms); tc the smoothing time constant (s) */
  set(level, t, tc = 0.6) {
    // below about -70 dBFS a layer is inaudible: let its source stop
    if (level < 0.003) level = 0;
    level *= this.norm;
    if (level > 0) {
      if (!this.src) this.spawn(t);
      this.quiet = -1;
    } else if (this.src) {
      if (this.quiet < 0) this.quiet = t;
      else if (t - this.quiet > 6) this.kill(t);
    }
    if (!this.src) return;
    if (Math.abs(level - this.v) > 1e-5 + this.v * 0.004) {
      this.gain.gain.setTargetAtTime(level, t, tc);
      this.v = level;
    }
  }
  /** move filter i's frequency */
  freq(i, f, t, tc = 0.4) {
    if (!this.src || Math.abs(f - this.fv[i]) < this.fv[i] * 0.01) return;
    this.filters[i].frequency.setTargetAtTime(f, t, tc);
    this.fv[i] = f;
  }
  setRate(r, t) {
    if (Math.abs(r - this.rate) < 0.002) return;
    this.rate = r;
    if (this.src) this.src.playbackRate.setTargetAtTime(r, t, 1.5);
  }
  spawn(t) {
    const buf = this.mx.bank.loop(this.key);
    if (!buf) return;
    if (!this.linked) {
      this.gain.connect(this.dest);
      this.channel?.use(1);
      this.linked = true;
    }
    const s = this.mx.ac.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = this.rate;
    s.connect(this.head);
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setValueAtTime(0, t);
    s.start(t, this.mx.rand() * buf.duration);
    this.src = s;
    this.v = 0;
  }
  kill(t) {
    const s = this.src;
    this.src = null;
    s.onended = () => {
      s.disconnect();
      if (!this.src && this.linked) {
        this.gain.disconnect();
        this.channel?.use(-1);
        this.linked = false;
      }
    };
    s.stop(t + 0.05);
    this.v = 0;
  }
}

/** a positioned group of beds (one per zone kind): input -> lowpass -> stereo pan -> dest */
export class Channel {
  constructor(mx, dest) {
    this.in = mx.ac.createGain();
    this.lp = mx.biquad('lowpass', 18000, 0.5);
    this.pan = mx.ac.createStereoPanner();
    this.in.connect(this.lp);
    this.lp.connect(this.pan);
    this.dest = dest;
    this.users = 0;
    this.pv = 0;
    this.fv = 18000;
  }
  /** beds wire the channel in while any of them plays */
  use(d) {
    const was = this.users;
    this.users = Math.max(0, this.users + d);
    if (!was && this.users) this.pan.connect(this.dest);
    else if (was && !this.users) this.pan.disconnect();
  }
  place(pan, lpf, t) {
    if (Math.abs(pan - this.pv) > 0.01) {
      this.pan.pan.setTargetAtTime(pan, t, 0.35);
      this.pv = pan;
    }
    if (Math.abs(lpf - this.fv) > this.fv * 0.02) {
      this.lp.frequency.setTargetAtTime(lpf, t, 0.5);
      this.fv = lpf;
    }
  }
}

export class Mixer {
  /**
   * @param ac AudioContext or OfflineAudioContext
   * @param bank sound Bank (same sample rate)
   * @param rand () => [0, 1)
   * @param taps offline only: route the master and every bus to separate output channels for metering
   */
  constructor(ac, bank, rand, { taps = false } = {}) {
    this.ac = ac;
    this.bank = bank;
    this.rand = rand;
    const g = (v = 1) => {
      const n = ac.createGain();
      n.gain.value = v;
      return n;
    };
    this.world = g();
    this.hp = this.biquad('highpass', 40, 0.6);
    this.shelf = this.biquad('highshelf', 2400, 0.707, 0);
    this.air = this.biquad('lowpass', 20000, 0.5);
    this.pre = g();
    this.master = g(0);
    this.lim = ac.createDynamicsCompressor();
    this.lim.threshold.value = -6;
    this.lim.knee.value = 3;
    this.lim.ratio.value = 16;
    this.lim.attack.value = 0.002;
    this.lim.release.value = 0.2;
    this.trim = g(1);
    this.world.connect(this.hp);
    this.hp.connect(this.shelf);
    this.shelf.connect(this.air);
    this.air.connect(this.pre);
    this.pre.connect(this.master);
    this.master.connect(this.lim);
    this.lim.connect(this.trim);
    this.out = this.trim;

    // the reverb: one mono convolution (cheap), widened by sending the right side a little later
    this.verbIn = g();
    this.verbIn.channelCount = 1;
    this.verbIn.channelCountMode = 'explicit';
    this.verb = ac.createConvolver();
    this.verb.normalize = false;
    const vd = ac.createDelay(0.05);
    vd.delayTime.value = 0.013;
    const vm = ac.createChannelMerger(2);
    this.verbOut = g(0.4);
    this.verbIn.connect(this.verb);
    this.verb.connect(vm, 0, 0);
    this.verb.connect(vd);
    vd.connect(vm, 0, 1);
    vm.connect(this.verbOut);
    this.verbOut.connect(this.world);
    this.verbReady = false;

    this.bus = {};
    for (const name of BUSES) {
      const b = g(1);
      b.connect(DRY.has(name) ? this.pre : this.world);
      this.bus[name] = b;
    }
    this.pools = {};
    for (const [name, [n, o]] of Object.entries(POOLS)) this.pools[name] = new Pool(this, this.bus[name], n, o);
    this.hushV = 0;

    if (taps) {
      const names = BUSES;
      const merger = ac.createChannelMerger(2 + names.length * 2);
      const tap = (node, ch) => {
        const sp = ac.createChannelSplitter(2);
        node.connect(sp);
        sp.connect(merger, 0, ch);
        sp.connect(merger, 1, ch + 1);
      };
      tap(this.out, 0);
      names.forEach((n, i) => tap(this.bus[n], 2 + i * 2));
      ac.destination.channelCount = 2 + names.length * 2;
      ac.destination.channelCountMode = 'explicit';
      ac.destination.channelInterpretation = 'discrete';
      merger.connect(ac.destination);
      this.tapNames = names;
    } else {
      this.out.connect(ac.destination);
    }
  }

  biquad(type, f, q = 0.707, gain = 0) {
    const n = this.ac.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    n.gain.value = gain;
    return n;
  }

  /** hook the reverb up once its impulse response exists */
  ensureVerb() {
    if (this.verbReady) return;
    const ir = this.bank.loop('IR');
    if (!ir) return;
    this.verb.buffer = ir;
    this.verbReady = true;
  }

  /**
   * Play a one-shot on a bus at time t. gain linear, pan -1..1, lpf Hz, wet = reverb send,
   * rate = playback rate (pitch and length), variant = fixed variant index or -1 for any.
   */
  play(bus, key, t, gain, pan = 0, lpf = 18000, wet = 0, rate = 1, variant = -1) {
    const pool = this.pools[bus];
    if (!pool) return false;
    const buf = this.bank.get(key, this.rand, variant);
    if (!buf) return false;
    const s = pool.get(t);
    if (s.src && s.until > t) {
      // every strip is busy: fade the oldest out, then start the new sound a moment later
      s.amp.gain.cancelScheduledValues(t);
      s.amp.gain.setTargetAtTime(0, t, STEAL / 4);
      try {
        s.src.stop(t + STEAL);
      } catch (e) {
        /* already stopped */
      }
      t += STEAL;
    }
    const src = this.ac.createBufferSource();
    src.buffer = buf;
    if (rate !== 1) src.playbackRate.value = rate;
    src.connect(s.amp);
    s.use();
    s.amp.gain.setValueAtTime(gain, t);
    s.pan.pan.setValueAtTime(pan, t);
    if (s.lp) s.lp.frequency.setValueAtTime(lpf, t);
    if (s.send) s.send.gain.setValueAtTime(this.verbReady ? wet : 0, t);
    src.onended = s.ended;
    src.start(t);
    s.src = src;
    s.until = t + buf.duration / rate + 0.02;
    return true;
  }

  /** weather damping of the world bus: 0 = open air, 1 = deep snow hush */
  hush(k, t) {
    if (Math.abs(k - this.hushV) < 0.01) return;
    this.hushV = k;
    this.shelf.gain.setTargetAtTime(-13 * k, t, 1.2);
    this.air.frequency.setTargetAtTime(Math.exp(Math.log(20000) + (Math.log(3800) - Math.log(20000)) * k), t, 1.2);
  }

  // ---- metering (live): two analysers per bus and on the output, created on first use ----------
  meter() {
    if (this.meters) return this.meters;
    const ac = this.ac;
    this.meters = {};
    const add = (name, node) => {
      const sp = ac.createChannelSplitter(2);
      node.connect(sp);
      const a = [ac.createAnalyser(), ac.createAnalyser()];
      a.forEach((an, i) => {
        an.fftSize = 2048;
        sp.connect(an, i);
      });
      this.meters[name] = a;
    };
    for (const n of BUSES) add(n, this.bus[n]);
    add('out', this.out);
    this.mbuf = new Float32Array(2048);
    return this.meters;
  }
  /** instantaneous mean square and peak per bus over the last 2048 samples */
  levels() {
    const m = this.meter();
    const out = {};
    for (const [name, a] of Object.entries(m)) {
      let s = 0, pk = 0;
      for (const an of a) {
        an.getFloatTimeDomainData(this.mbuf);
        for (let i = 0; i < this.mbuf.length; i++) {
          const v = this.mbuf[i];
          s += v * v;
          if (v > pk) pk = v;
          else if (-v > pk) pk = -v;
        }
      }
      out[name] = { ms: s / (2 * this.mbuf.length), peak: pk };
    }
    return out;
  }
}
