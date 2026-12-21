import { Synth, Noise, SVF, OnePole, Drift, TAU, clamp, lerp, smooth, pw, ar, perc, saw } from './sound-dsp.js';
import { normalize, fadeEdges, dcBlock, loopify, addPanned, mixAt, sum2, comb, peakOf } from './sound-dsp.js';

// Every sound of the Homestead, as recipes that synthesise a Float32Array (mono) or [L, R] (stereo).
// The Bank renders a few seeded variants of each on demand (time-sliced) and hands out AudioBuffers.
// One-shots are normalised to a -6 dBFS peak, loops to a fixed RMS; the mix levels live in sound.js.

// ---------------------------------------------------------------------------------------------
// birds

function whistler(S) {
  // thrush-like flute: a held intro note, then a quick flourish a little higher
  const out = S.buf(1.9);
  const f0 = S.rnd(1750, 2900);
  const d0 = S.rnd(0.22, 0.38);
  const vib = S.rnd(5, 8);
  S.tone(out, 0.02, d0, (u) => f0 * (1 + 0.012 * Math.sin(TAU * vib * u * d0) + 0.02 * u), (u) => ar(u, 0.15, 0.3), [0.1, 0.025]);
  let t = 0.02 + d0 + S.rnd(0.02, 0.06);
  const n = S.int(4, 8);
  const hi = f0 * S.rnd(1.25, 1.6);
  for (let k = 0; k < n; k++) {
    const d = S.rnd(0.035, 0.075);
    const fa = hi * S.rnd(0.85, 1.18), fb = fa * S.rnd(0.8, 1.15);
    const a = 0.55 + 0.4 * S.r();
    S.tone(out, t, d, (u) => fa + (fb - fa) * u, (u) => a * ar(u, 0.2, 0.4), [0.08]);
    t += d + S.rnd(0.008, 0.03);
  }
  if (S.chance(0.5)) {
    const d = S.rnd(0.12, 0.2), f = f0 * S.rnd(1.05, 1.3);
    S.tone(out, t + 0.04, d, (u) => f * (1 - 0.05 * u), (u) => 0.6 * ar(u, 0.2, 0.5), [0.08]);
  }
  return out;
}

function chickadee(S) {
  // a clear two-note whistle, high then lower
  const out = S.buf(1.0);
  const f1 = S.rnd(3700, 4150), f2 = f1 * S.rnd(0.84, 0.89);
  const d1 = S.rnd(0.26, 0.34), d2 = S.rnd(0.28, 0.36);
  S.tone(out, 0.02, d1, (u) => f1 * (1 - 0.015 * u), (u) => ar(u, 0.12, 0.25));
  const t2 = 0.02 + d1 + S.rnd(0.05, 0.09);
  S.tone(out, t2, d2, (u) => f2 * (1 - 0.02 * Math.sin(Math.PI * u)), (u) => 0.85 * ar(u, 0.1, 0.3) * (1 - 0.45 * Math.exp(-(((u - 0.45) / 0.07) ** 2))));
  return out;
}

function trill(S) {
  // warbler: a run of quick down-slurred notes, falling and speeding up, often an up-slur to end
  const n = S.int(9, 15);
  const out = S.buf(0.075 * n + 0.3);
  const f = S.rnd(5000, 6000), fEnd = f * S.rnd(0.64, 0.78);
  let t = 0.02;
  for (let k = 0; k < n; k++) {
    const u = k / (n - 1);
    const d = lerp(0.05, 0.03, u);
    const fk = lerp(f, fEnd, u);
    const a = 0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, u * 1.3));
    S.tone(out, t, d, (v) => fk * (1.12 - 0.24 * v), (v) => a * ar(v, 0.15, 0.4), [0.06]);
    t += d + lerp(0.03, 0.018, u);
  }
  if (S.chance(0.6)) S.tone(out, t + 0.02, 0.07, (v) => fEnd * (0.95 + 0.3 * v), (v) => 0.7 * ar(v, 0.2, 0.4));
  return out;
}

function robin(S) {
  // caroling: two to four rising-falling syllables, each with a short lower tail
  const n = S.int(2, 4);
  const out = S.buf(n * 0.42 + 0.2);
  const base = S.rnd(2100, 2700);
  let t = 0.02;
  for (let k = 0; k < n; k++) {
    const fb = base * S.rnd(0.88, 1.18);
    const d = S.rnd(0.12, 0.19);
    const peak = S.rnd(1.15, 1.35);
    const a = S.rnd(0.7, 1);
    S.tone(out, t, d, (u) => fb * (1 + (peak - 1) * Math.sin(Math.PI * Math.min(1, u * 1.4))) * (u > 0.7 ? 1 - (u - 0.7) * 0.5 : 1), (u) => a * ar(u, 0.1, 0.3), [0.14, 0.03]);
    const d2 = S.rnd(0.05, 0.08);
    S.tone(out, t + d + 0.02, d2, (u) => fb * 0.9 * (1 + 0.1 * u), (u) => a * 0.6 * ar(u, 0.2, 0.4), [0.1]);
    t += d + d2 + S.rnd(0.08, 0.16);
  }
  return out;
}

function wren(S) {
  // bubbly warble: quick notes at scattered pitches with a trill somewhere in the middle
  const dur = S.rnd(1.0, 1.5);
  const out = S.buf(dur + 0.5);
  let t = 0.02;
  const trillAt = S.rnd(0.35, 0.6) * dur;
  let trilled = false;
  while (t < dur) {
    if (!trilled && t > trillAt) {
      trilled = true;
      const f = S.rnd(3600, 5200), m = S.int(6, 10);
      for (let k = 0; k < m; k++) {
        S.tone(out, t, 0.022, (u) => f * (1.06 - 0.12 * u), (u) => 0.8 * ar(u, 0.2, 0.4));
        t += 0.034;
      }
      continue;
    }
    const d = S.rnd(0.02, 0.045);
    const fa = S.rnd(3000, 6000), fb = fa * S.rnd(0.75, 1.3);
    const a = S.rnd(0.45, 1);
    S.tone(out, t, d, (u) => fa + (fb - fa) * u, (u) => a * ar(u, 0.2, 0.4));
    t += d + S.rnd(0.01, 0.035);
  }
  return out;
}

function dove(S) {
  // a soft low coo, hollow and round: hoo-HOOO hoo hoo
  const out = S.buf(2.8);
  const f = S.rnd(470, 590);
  const notes = [[0.25, 1.0, 0.7], [0.55, 1.08, 1.0], [0.3, 1.0, 0.75], [0.3, 0.98, 0.7]];
  if (S.chance(0.4)) notes.pop();
  let t = 0.03;
  for (const [d, fk, a] of notes) {
    S.tone(out, t, d, (u) => f * fk * (1 + 0.05 * Math.sin(Math.PI * Math.min(1, u * 2.5)) - 0.07 * smooth(0.6, 1, u)), (u) => a * ar(u, 0.25, 0.45), [0.12, 0.04]);
    S.burst(out, t, d, 0.03 * a, { type: 'bp', f: f * fk, q: 6, shape: (u) => ar(u, 0.25, 0.45) });
    t += d + S.rnd(0.12, 0.24);
  }
  return out;
}

function cuckoo(S) {
  // a far spring call: two notes a third apart, two or three times
  const out = S.buf(2.9);
  const f = S.rnd(620, 720);
  const reps = S.int(2, 3);
  let t = 0.03;
  for (let k = 0; k < reps; k++) {
    S.tone(out, t, 0.17, (u) => f * (1 + 0.02 * u), (u) => ar(u, 0.2, 0.45), [0.08]);
    S.tone(out, t + 0.27, 0.3, (u) => f * 0.8 * (1 - 0.03 * u), (u) => 0.9 * ar(u, 0.15, 0.5), [0.08]);
    t += 0.9 + S.rnd(-0.05, 0.08);
  }
  return out;
}

function tsee(S) {
  // winter contact calls: thin high notes
  const out = S.buf(1.0);
  const m = S.int(1, 3);
  const f = S.rnd(5800, 6800);
  let t = 0.02;
  for (let k = 0; k < m; k++) {
    const d = S.rnd(0.09, 0.15);
    S.tone(out, t, d, (u) => f * (1.02 - 0.06 * u), (u) => ar(u, 0.25, 0.5));
    t += d + S.rnd(0.12, 0.25);
  }
  return out;
}

function nuthatch(S) {
  // nasal little "yank" notes from the winter woods
  const out = S.buf(1.3);
  const m = S.int(3, 6);
  const f = S.rnd(560, 700);
  let t = 0.02;
  for (let k = 0; k < m; k++) {
    S.tone(out, t, 0.08, (u) => f * 2 * (1 + 0.08 * u), (u) => ar(u, 0.15, 0.4), [0.55, 0.3, 0.12]);
    t += S.rnd(0.13, 0.18);
  }
  return out;
}

function chirp(S) {
  // a startled songbird: two to four quick "chip" notes
  const out = S.buf(0.55);
  const m = S.int(2, 4);
  const f = S.rnd(4200, 5600);
  let t = 0.01;
  for (let k = 0; k < m; k++) {
    const d = S.rnd(0.025, 0.04);
    S.tone(out, t, d, (u) => f * (1.15 - 0.35 * u), (u) => ar(u, 0.1, 0.5), [0.1]);
    t += d + S.rnd(0.05, 0.09);
  }
  return out;
}

function caw(S) {
  // a crow: two or three hoarse caws
  const out = S.buf(1.5);
  const m = S.int(2, 3);
  const f = S.rnd(330, 430);
  let t = 0.02;
  for (let k = 0; k < m; k++) {
    const d = S.rnd(0.2, 0.28);
    S.voice(out, t, d, { f0: (u) => f * (1.05 - 0.12 * u), amp: (u) => ar(u, 0.06, 0.35), formants: (u) => [1150 + 150 * u, 1900, 2900], bw: [200, 260, 400], fg: [1, 0.7, 0.25], breath: 0.15, jitter: 0.04, trem: [55, 0.3], lp: 2800 });
    t += d + S.rnd(0.14, 0.22);
  }
  return out;
}

function owl(S) {
  // soft hoots in the dark
  const out = S.buf(3.2);
  const f = S.rnd(340, 410);
  const pat = S.pick([
    [[0, 0.38], [0.85, 0.2], [1.12, 0.24], [1.75, 0.46]],
    [[0, 0.3], [0.42, 0.42]],
    [[0, 0.4], [0.9, 0.3], [1.3, 0.3], [1.75, 0.5]],
  ]);
  for (const [t, d] of pat) {
    const fk = f * S.rnd(0.98, 1.02);
    S.tone(out, 0.03 + t, d, (u) => fk * (0.97 + 0.05 * Math.sin(Math.PI * Math.min(1, u * 1.6)) - 0.04 * u), (u) => ar(u, 0.25, 0.5), [0.18, 0.05]);
    S.burst(out, 0.03 + t, d, 0.05, { type: 'bp', f: fk, q: 5, shape: (u) => ar(u, 0.3, 0.5) });
  }
  return out;
}

function fox(S) {
  // a fox's yips, short and far off
  const out = S.buf(1.4);
  const m = S.int(2, 3);
  const f = S.rnd(620, 820);
  let t = 0.02;
  for (let k = 0; k < m; k++) {
    const d = S.rnd(0.1, 0.15);
    S.voice(out, t, d, { f0: (u) => f * (1 + 0.5 * Math.sin(Math.PI * Math.min(1, u * 1.3))), amp: (u) => ar(u, 0.08, 0.45), formants: (u) => [950, 1800 + 300 * u, 3000], bw: [150, 220, 350], fg: [1, 0.6, 0.3], breath: 0.12, jitter: 0.02, lp: 3000 });
    t += d + S.rnd(0.2, 0.32);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// farm and pond animals

const ROOSTER_F0 = pw([[0, 520], [0.07, 600], [0.1, 560], [0.14, 640], [0.2, 700], [0.28, 820], [0.36, 840], [0.75, 790], [0.88, 700], [1, 520]]);
const ROOSTER_A = pw([[0, 0], [0.02, 1], [0.065, 0.5], [0.08, 0.15], [0.1, 0.85], [0.14, 0.2], [0.17, 0.95], [0.26, 0.9], [0.29, 0.3], [0.31, 1], [0.8, 0.85], [0.95, 0.35], [1, 0]]);
function rooster(S) {
  const out = S.buf(2.1);
  const k = S.rnd(0.9, 1.1);
  const dur = 1.75 * S.rnd(0.92, 1.08);
  S.voice(out, 0.03, dur, {
    f0: (u) => ROOSTER_F0(u) * k * (u > 0.3 && u < 0.85 ? 1 + 0.015 * Math.sin(TAU * 5.5 * u * dur) : 1),
    amp: ROOSTER_A,
    formants: (u) => [900 - 200 * smooth(0.7, 1, u), 1550 - 500 * smooth(0.6, 1, u), 2800],
    bw: [160, 220, 380], fg: [1, 0.65, 0.35], breath: 0.1, jitter: 0.02, bright: 0.12, lp: 4200,
  });
  return out;
}

/** chicken voices: 'alarm' (scattered: bok-bok-ba-gawk, quick boks) or 'calm' (the run's murmur) */
function chicken(mood) {
  return (S, v) => {
    const out = S.buf(1.0);
    const f = S.rnd(280, 380);
    const bok = (t, d, a, fk = 1) => {
      S.voice(out, t, d, { f0: (u) => f * fk * (1.1 - 0.25 * u), amp: (u) => a * perc(u, 0.08, 1.6), formants: () => [750, 1700, 2700], bw: [140, 200, 320], fg: [1, 0.55, 0.25], breath: 0.15, jitter: 0.03 });
      S.burst(out, t, 0.008, a * 0.2, { type: 'bp', f: 1600, q: 1 });
    };
    const kind = mood === 'alarm' ? (v % 2 ? 3 : 2) : v % 3;
    if (kind <= 2) {
      const m = mood === 'calm' ? 1 + (v % 2) : 2 + (v % 2);
      let t = 0.01;
      for (let i = 0; i < m; i++) {
        bok(t, S.rnd(0.06, 0.09), S.rnd(0.7, 1), S.rnd(0.95, 1.08) * (mood === 'alarm' ? 1.1 : 1));
        t += S.rnd(0.1, 0.14) * (mood === 'alarm' ? 0.8 : 1);
      }
      if (mood === 'calm' && kind === 2) {
        // a contented little trill
        S.voice(out, t + 0.05, 0.36, { f0: (u) => f * 0.85 * (1 + 0.05 * u), amp: (u) => 0.6 * ar(u, 0.15, 0.4), formants: () => [650, 1500, 2600], bw: [140, 220, 320], fg: [1, 0.5, 0.2], breath: 0.2, jitter: 0.03, trem: [21, 0.8] });
      }
    } else {
      let t = 0.01;
      for (let i = 0; i < 3; i++) {
        bok(t, 0.06, 0.8, 1.12);
        t += 0.095;
      }
      S.voice(out, t + 0.03, 0.26, { f0: (u) => f * 1.45 * (1 + 0.15 * Math.sin(Math.PI * u)), amp: (u) => ar(u, 0.1, 0.4), formants: (u) => [850, 1600 + 300 * u, 2800], bw: [150, 220, 340], fg: [1, 0.6, 0.3], breath: 0.15, jitter: 0.03 });
    }
    return out;
  };
}

function baa(lamb) {
  return (S) => {
    const dur = lamb ? S.rnd(0.45, 0.65) : S.rnd(0.7, 1.05);
    const out = S.buf(dur + 0.1);
    const f = lamb ? S.rnd(400, 520) : S.rnd(180, 250);
    const tr = lamb ? S.rnd(9, 11.5) : S.rnd(7.5, 9.5);
    S.voice(out, 0.02, dur, {
      f0: (u) => f * (1 + 0.1 * Math.sin(Math.PI * Math.min(1, u * 1.5)) - 0.12 * smooth(0.6, 1, u)),
      amp: (u) => ar(u, 0.08, 0.35),
      formants: (u) => (lamb ? [850, 2100, 3100] : [600 + 80 * Math.sin(Math.PI * u), 1750, 2550]),
      bw: [120, 180, 300], fg: [1, 0.7, 0.3], breath: 0.12, jitter: 0.02, trem: [tr, 0.55], bright: 0.05, lp: lamb ? 4500 : 3600,
    });
    return out;
  };
}

function ribbit(S) {
  // spring chorus frog: two rattles, "rrr-ibbit"
  const out = S.buf(0.65);
  const f = S.rnd(0.9, 1.15);
  const parts = [[0.01, S.int(5, 8), 0.033], [0.3, S.int(3, 4), 0.026]];
  for (const [t0, m, gap] of parts) {
    for (let i = 0; i < m; i++) {
      const a = 0.6 + 0.4 * Math.sin((Math.PI * (i + 0.5)) / m);
      S.modes(out, t0 + i * gap, a, [[520 * f, 0.009, 1], [1250 * f, 0.006, 0.6], [2300 * f, 0.003, 0.3]], { click: 0.15, clickF: 1800 });
    }
  }
  return out;
}

function gunk(S) {
  // summer green frog: a loose banjo string, "gunk"
  const out = S.buf(0.55);
  const f = S.rnd(150, 210);
  S.pluck(out, 0.01, f, 0.45, 0.8, { bright: 0.35, decay: 0.993 });
  S.modes(out, 0.01, 0.4, [[f * 2.1, 0.04, 1], [f * 4.3, 0.02, 0.4]], { click: 0.1, clickF: 900 });
  return out;
}

function quack(S) {
  // a duck, a few soft fading quacks
  const out = S.buf(1.0);
  const m = S.int(2, 4);
  const f = S.rnd(250, 320);
  let t = 0.01;
  for (let i = 0; i < m; i++) {
    const d = S.rnd(0.12, 0.17) * (1 - i * 0.12);
    const a = 1 - i * 0.18;
    S.voice(out, t, d, { f0: (u) => f * (1.05 + 0.1 * Math.sin(Math.PI * u) - 0.15 * u), amp: (u) => a * ar(u, 0.06, 0.45), formants: (u) => [900, 1450 - 150 * u, 2500], bw: [90, 120, 240], fg: [1, 0.9, 0.35], breath: 0.08, jitter: 0.03, bright: 0.1 });
    t += d + S.rnd(0.06, 0.1);
  }
  return out;
}

function splash(S) {
  // a fish jumping: a bloop, the splash, droplets falling back
  const out = S.buf(0.7);
  S.part(out, 0.01, 0.08, 0.45, (b) => S.bubble(b, 0, S.rnd(420, 650), 0.06, 1, 1.0));
  S.part(out, 0.012, 0.24, 0.4, (b) => S.burst(b, 0, 0.22, 1, { type: 'bp', f: S.rnd(1600, 2600), q: 0.6, att: 0.04, k: 2.5 }));
  S.part(out, 0.01, 0.14, 0.3, (b) => S.burst(b, 0, 0.12, 1, { type: 'lp', f: 700, att: 0.05, k: 2 }));
  const m = S.int(4, 7);
  for (let i = 0; i < m; i++) S.part(out, S.rnd(0.08, 0.45), 0.03, S.rnd(0.06, 0.18), (b) => S.bubble(b, 0, S.logr(1300, 3800), S.rnd(0.01, 0.025), 1, 1.2));
  return out;
}

// ---------------------------------------------------------------------------------------------
// footsteps and the characters

/** a footstep on a surface; size 1 = the farmer's boots, ~0.45 = the cat's paws */
function step(surf, size) {
  return (S) => {
    const out = S.buf(0.36);
    const z = size;
    const big = z > 0.6;
    switch (surf) {
      case 'grass':
        S.part(out, 0.004, 0.16, 0.4, (b) => S.burst(b, 0, 0.11 * z + 0.03, 1, { type: 'bp', f: S.rnd(2200, 3200), q: 0.6, att: 0.1, k: 2.5 }));
        S.part(out, 0.004, 0.12, 0.28, (b) => S.grains(b, 0, 0.08 * z, Math.round(10 * z + 4), 1, 2500, 7000, { q: 1.4 }));
        if (big) S.part(out, 0, 0.07, 0.3, (b) => S.burst(b, 0, 0.05, 1, { type: 'lp', f: 220, att: 0.06, k: 3 }));
        break;
      case 'dirt':
        if (big) S.part(out, 0, 0.09, 0.45, (b) => S.burst(b, 0, 0.07, 1, { type: 'lp', f: S.rnd(380, 520), att: 0.04, k: 4 }));
        S.part(out, 0.006, 0.1, 0.25, (b) => S.grains(b, 0, 0.06 * z, Math.round(9 * z + 3), 1, 1800, 5000, { q: 1.5 }));
        S.part(out, 0.02, 0.08, 0.16, (b) => S.burst(b, 0, 0.06, 1, { type: 'bp', f: 1300, q: 0.9, att: 0.2, k: 2 }));
        break;
      case 'stone':
        S.part(out, 0.002, 0.12, big ? 0.45 : 0.3, (b) => S.modes(b, 0, 1, [[S.rnd(1700, 2200), 0.016, 0.6], [S.rnd(2900, 3500), 0.01, 0.35], [S.rnd(600, 750), 0.025, 0.45]], { click: 0.5, clickF: 4000 }));
        if (big) S.part(out, 0, 0.07, 0.35, (b) => S.burst(b, 0, 0.05, 1, { type: 'lp', f: 300, att: 0.05, k: 4 }));
        S.part(out, 0.01, 0.06, 0.12, (b) => S.grains(b, 0, 0.04, Math.round(5 * z + 2), 1, 2500, 6000));
        break;
      case 'wood': {
        const fk = S.rnd(0.9, 1.12) * (big ? 1 : 1.6);
        S.part(out, 0.003, 0.3, big ? 0.5 : 0.32, (b) => S.modes(b, 0, 1, [[190 * fk, 0.07, 1], [420 * fk, 0.045, 0.55], [880 * fk, 0.025, 0.35], [1750 * fk, 0.012, 0.2]], { click: 0.25, clickF: 2500 }));
        if (big) S.part(out, 0.04, 0.25, 0.2, (b) => S.modes(b, 0, 1, [[210 * fk, 0.05, 1], [460 * fk, 0.03, 0.4]], { click: 0.1 }));
        if (big && S.chance(0.3)) S.part(out, 0.05, 0.2, 0.08, (b) => S.creak(b, 0, 0.18, { rate: (u) => 40 + 60 * u, amp: (u) => ar(u, 0.3, 0.5), modes: [[700, 14, 1], [1500, 16, 0.6]] }));
        break;
      }
      case 'water': {
        S.part(out, 0.004, 0.26, 0.42, (b) => S.burst(b, 0, 0.2 * z + 0.04, 1, { type: 'bp', f: S.rnd(1100, 2400), q: 0.55, att: 0.08, k: 2 }));
        S.part(out, 0, 0.2, 0.3, (b) => S.burst(b, 0, 0.15 * z + 0.03, 1, { type: 'lp', f: 650, att: 0.1, k: 2 }));
        const m = Math.round(S.rnd(2, 5) * z) + 1;
        for (let i = 0; i < m; i++) S.part(out, S.rnd(0.01, 0.14), 0.06, S.rnd(0.08, 0.2), (b) => S.bubble(b, 0, S.logr(350, 1300), S.rnd(0.02, 0.05), 1, 0.8));
        for (let i = 0; i < m; i++) S.part(out, S.rnd(0.12, 0.3), 0.03, S.rnd(0.03, 0.08), (b) => S.bubble(b, 0, S.logr(1500, 3200), S.rnd(0.01, 0.02), 1, 1.2));
        break;
      }
      case 'sand':
        S.part(out, 0.004, 0.15, 0.32, (b) => S.burst(b, 0, 0.1 * z + 0.04, 1, { type: 'bp', f: S.rnd(3200, 4400), q: 0.5, att: 0.15, k: 2 }));
        S.part(out, 0.004, 0.12, 0.18, (b) => S.grains(b, 0, 0.09 * z, Math.round(22 * z + 4), 1, 2500, 8000, { q: 1 }));
        if (big) S.part(out, 0, 0.07, 0.25, (b) => S.burst(b, 0, 0.05, 1, { type: 'lp', f: 260, att: 0.06, k: 3 }));
        break;
      case 'snow': {
        S.part(out, 0, 0.13, big ? 0.35 : 0.18, (b) => S.burst(b, 0, 0.09 * z + 0.03, 1, { type: 'lp', f: 260, att: 0.08, k: 3 }));
        const span = 0.11 * z + 0.03;
        S.part(out, 0.008, span + 0.01, 0.42, (b) => S.grains(b, 0, span, Math.round(36 * z + 8), 1, 1200, 4800, { q: 1.6, shape: (u) => Math.sin(Math.PI * u) }));
        if (big) S.part(out, 0.02, 0.07, 0.03, (b) => S.tone(b, 0, 0.06, (u) => 1250 + 400 * u, (u) => ar(u, 0.3, 0.4) * (0.5 + 0.5 * Math.sin(u * 90))));
        break;
      }
      case 'mud':
        S.part(out, 0.004, 0.16, 0.42, (b) => S.burst(b, 0, 0.14, 1, { type: 'bp', f: 350, f1: 950, q: 2.2, att: 0.1, k: 2 }));
        S.part(out, 0, 0.08, 0.3, (b) => S.burst(b, 0, 0.06, 1, { type: 'lp', f: 300, att: 0.05, k: 3 }));
        S.part(out, 0.12, 0.06, 0.2, (b) => S.bubble(b, 0, S.rnd(240, 320), 0.05, 1, 0.9));
        break;
      default:
        S.part(out, 0.004, 0.1, 0.3, (b) => S.burst(b, 0, 0.08, 1, { type: 'bp', f: 2000, q: 0.6 }));
    }
    return out;
  };
}

function jump(S) {
  // the cat springs: a soft rush of air and a scuff
  const out = S.buf(0.3);
  S.part(out, 0, 0.2, 0.4, (b) => S.burst(b, 0, 0.18, 1, { type: 'bp', f: 700, f1: 1900, q: 0.8, att: 0.3, k: 2 }));
  S.part(out, 0, 0.04, 0.15, (b) => S.grains(b, 0, 0.03, 4, 1, 2000, 5000));
  return out;
}

function land(size) {
  return (S) => {
    const out = S.buf(0.35);
    S.part(out, 0, 0.1, 0.5, (b) => S.burst(b, 0, 0.09, 1, { type: 'lp', f: size > 0.6 ? 240 : 420, att: 0.03, k: 4 }));
    S.part(out, 0.005, 0.07, 0.18, (b) => S.grains(b, 0, 0.05, 6, 1, 1500, 4500));
    return out;
  };
}

const MEOW_F0 = pw([[0, 560], [0.3, 760], [0.6, 700], [1, 470]]);
const MEOW_F1 = pw([[0, 380], [0.35, 980], [0.7, 760], [1, 480]]);
const MEOW_F2 = pw([[0, 2300], [0.35, 1650], [0.7, 1150], [1, 850]]);
function meow(S, v) {
  const out = S.buf(1.0);
  const kind = v % 4; // 0, 1 meow; 2 a small mew; 3 a chirrup
  const k = S.rnd(0.9, 1.15);
  if (kind <= 1) {
    const dur = S.rnd(0.55, 0.85);
    S.voice(out, 0.01, dur, { f0: (u) => k * MEOW_F0(u), amp: (u) => ar(u, 0.12, 0.35), formants: (u) => [MEOW_F1(u), MEOW_F2(u), 3100 - 400 * u], bw: [110, 170, 260], fg: [1, 0.6, 0.25], breath: 0.1, jitter: 0.012 });
  } else if (kind === 2) {
    const dur = S.rnd(0.26, 0.38);
    S.voice(out, 0.01, dur, { f0: (u) => k * 1.35 * MEOW_F0(u * 0.8), amp: (u) => ar(u, 0.15, 0.4), formants: (u) => [500 + 300 * Math.sin(Math.PI * u), 2200 - 500 * u, 3300], bw: [120, 180, 280], fg: [1, 0.6, 0.25], breath: 0.1, jitter: 0.012 });
  } else {
    S.voice(out, 0.01, 0.3, { f0: (u) => k * (480 + 160 * u), amp: (u) => ar(u, 0.1, 0.35), formants: (u) => [600 + 200 * u, 1800, 3000], bw: [120, 180, 280], fg: [1, 0.55, 0.2], breath: 0.12, jitter: 0.015, trem: [28, 0.85] });
  }
  return out;
}

function purr(S) {
  // a contented purr: soft rumbling pulses over two breaths, the inhale a little lower and softer
  const dur = S.rnd(2.6, 3.4);
  const out = S.buf(dur + 0.1);
  let t = 0.02;
  while (t < dur) {
    const u = t / dur;
    const cyc = (u * 2) % 1;
    const exhale = cyc < 0.55;
    const a = (exhale ? 1 : 0.55) * Math.pow(Math.sin(Math.PI * (exhale ? cyc / 0.55 : (cyc - 0.55) / 0.45)), 0.6);
    S.burst(out, t, 0.024, a * 0.5, { type: 'lp', f: 650, att: 0.15, k: 2.5, color: 'pink' });
    t += (1 / (exhale ? 26 : 23)) * S.rnd(0.96, 1.04);
  }
  const body = new SVF(S.sr, 140, 2.5), l1 = new SVF(S.sr, 700, 0.6), l2 = new SVF(S.sr, 900, 0.6);
  for (let i = 0; i < out.length; i++) {
    body.tick(out[i]);
    out[i] = l2.tick(l1.tick(out[i] * 0.6 + body.bpn * 0.9));
  }
  return out;
}

function tock(S) {
  // a soft generic interaction: a wooden tock and a little rustle
  const out = S.buf(0.25);
  S.part(out, 0.002, 0.12, 0.45, (b) => S.modes(b, 0, 1, [[S.rnd(650, 800), 0.02, 1], [S.rnd(1400, 1700), 0.012, 0.5], [2900, 0.006, 0.25]], { click: 0.2 }));
  S.part(out, 0.005, 0.1, 0.12, (b) => S.burst(b, 0, 0.09, 1, { type: 'bp', f: 2200, q: 0.6, att: 0.2, k: 2 }));
  return out;
}

// ---------------------------------------------------------------------------------------------
// buildings and props

function latch(S, b, t, a = 1) {
  S.modes(b, t, a, [[S.rnd(3000, 3500), 0.006, 1], [S.rnd(4600, 5200), 0.004, 0.6], [1800, 0.01, 0.3]], { click: 0.4, clickF: 5000 });
  S.modes(b, t + 0.022, a * 0.6, [[S.rnd(2700, 3200), 0.006, 1], [4300, 0.004, 0.5]], { click: 0.3, clickF: 5000 });
}
function thud(S, b, t, f = 1) {
  S.burst(b, t, 0.12, 1, { type: 'lp', f: 320 * f, att: 0.02, k: 4 });
  S.modes(b, t, 0.8, [[115 * f, 0.07, 1], [240 * f, 0.045, 0.6], [520 * f, 0.02, 0.3]], { click: 0.2, clickF: 1500 });
}
const DOOR_OPEN = pw([[0, 28], [0.3, 85], [0.7, 60], [1, 35]]);
const DOOR_SHUT = pw([[0, 50], [0.5, 95], [1, 60]]);
function door(open, big) {
  return (S) => {
    const out = S.buf(big ? 1.9 : 1.5);
    const fk = (big ? 0.68 : 1) * S.rnd(0.92, 1.08);
    const modes = [[620 * fk, 14, 1], [1380 * fk, 16, 0.55], [2350 * fk, 18, 0.25]];
    if (open) {
      S.part(out, 0.02, 0.08, 0.3, (b) => latch(S, b, 0));
      const dur = (big ? 1.15 : 0.85) * S.rnd(0.9, 1.1);
      S.part(out, 0.09, dur + 0.02, 0.42, (b) => S.creak(b, 0, dur, { rate: (u) => DOOR_OPEN(u) * fk, amp: (u) => ar(u, 0.2, 0.35) * (0.7 + 0.3 * Math.sin(u * 17)), modes }));
    } else {
      const dur = (big ? 0.6 : 0.42) * S.rnd(0.9, 1.1);
      S.part(out, 0, dur + 0.02, 0.3, (b) => S.creak(b, 0, dur, { rate: (u) => DOOR_SHUT(u) * fk, amp: (u) => ar(u, 0.2, 0.3), modes }));
      S.part(out, dur + 0.01, 0.4, big ? 0.5 : 0.42, (b) => thud(S, b, 0, big ? 0.8 : 1));
      S.part(out, dur + 0.05, 0.08, 0.22, (b) => latch(S, b, 0));
    }
    return out;
  };
}

function hatch(open) {
  // the coop's sliding hatch: wood rubbing in its runners, then a clack
  return (S) => {
    const out = S.buf(0.9);
    const dur = S.rnd(0.45, 0.6);
    S.part(out, 0, dur, 0.32, (b) => S.burst(b, 0, dur, 1, { type: 'bp', f: open ? 950 : 800, f1: open ? 750 : 1000, q: 1.6, shape: (u) => ar(u, 0.2, 0.3) * (0.6 + 0.4 * Math.abs(Math.sin(u * 40))) }));
    S.part(out, dur, 0.15, 0.45, (b) => S.modes(b, 0, 1, [[S.rnd(550, 650), 0.03, 1], [1450, 0.018, 0.5], [2600, 0.008, 0.25]], { click: 0.3 }));
    return out;
  };
}

function nest(open) {
  return (S) => {
    const out = S.buf(0.8);
    if (open) {
      S.part(out, 0, 0.4, 0.3, (b) => S.creak(b, 0, 0.35, { rate: (u) => 60 + 120 * u, amp: (u) => ar(u, 0.2, 0.4), modes: [[900, 12, 1], [2100, 14, 0.5], [3300, 16, 0.25]] }));
      S.part(out, 0.15, 0.5, 0.2, (b) => S.grains(b, 0, 0.45, 26, 1, 2500, 7000, { q: 1 }));
    } else {
      S.part(out, 0, 0.15, 0.36, (b) => S.modes(b, 0, 1, [[S.rnd(480, 560), 0.025, 1], [1250, 0.015, 0.5]], { click: 0.25 }));
      S.part(out, 0.02, 0.3, 0.1, (b) => S.grains(b, 0, 0.25, 12, 1, 2500, 7000));
    }
    return out;
  };
}

/** a little swarm of bees: band-limited saws with wandering pitch and loudness, band-passed */
function swarm(S, sec, n, stereo, near = 1) {
  const sr = S.sr;
  const L = S.buf(sec), R = stereo ? S.buf(sec) : null;
  for (let b = 0; b < n; b++) {
    const f = S.rnd(185, 265);
    const p = S.rnd(-0.85, 0.85), th = ((p + 1) * Math.PI) / 4;
    const gl = stereo ? Math.cos(th) : 1, gr = Math.sin(th);
    const vib = new Drift(S.r, sr, S.rnd(1.5, 4)), am = new Drift(S.r, sr, S.rnd(0.8, 2.5));
    const amp = S.logr(0.2, 1) * (b < 2 ? near : 1);
    let ph = S.r();
    for (let i = 0; i < L.length; i++) {
      const dt = (f * (1 + 0.045 * vib.tick())) / sr;
      ph += dt;
      ph -= Math.floor(ph);
      const s = saw(ph, dt) * amp * (0.6 + 0.4 * am.tick());
      L[i] += s * gl;
      if (R) R[i] += s * gr;
    }
  }
  for (const c of stereo ? [L, R] : [L]) {
    const b1 = new SVF(sr, 480, 0.9), b2 = new SVF(sr, 1500, 1.4), lp = new SVF(sr, 3200, 0.6);
    for (let i = 0; i < c.length; i++) {
      const x = c[i];
      b1.tick(x);
      b2.tick(x);
      c[i] = lp.tick(b1.bpn + 0.35 * b2.bpn);
    }
  }
  return stereo ? [L, R] : L;
}

function hive(S) {
  // listening at the hive: the hum swells up and settles
  const out = swarm(S, 3.2, 10, false, 1.6);
  for (let i = 0; i < out.length; i++) {
    const u = i / out.length;
    out[i] *= Math.sin(Math.PI * Math.pow(u, 0.7)) ** 1.5;
  }
  return out;
}

function well(S) {
  // the crank's pawl clicking, the windlass creaking, a splash far below with the shaft's echo,
  // a pause, winding back up with drips falling, and the bucket knocking on the rim
  const out = S.buf(5.7);
  const clicks = (t0, t1, gap, a) => {
    for (let t = t0; t < t1; t += gap * S.rnd(0.92, 1.08)) {
      S.part(out, t, 0.05, a * S.rnd(0.8, 1), (b) => S.modes(b, 0, 1, [[S.rnd(2100, 2400), 0.006, 1], [S.rnd(3400, 3800), 0.004, 0.5], [S.rnd(600, 700), 0.012, 0.6]], { click: 0.3, clickF: 4000 }));
    }
  };
  clicks(0.1, 1.9, 0.17, 0.2);
  S.part(out, 0.05, 1.9, 0.12, (b) => S.creak(b, 0, 1.85, { rate: () => 24, amp: (u) => ar(u, 0.1, 0.1) * (0.6 + 0.4 * Math.sin(u * 30)), modes: [[480, 20, 1], [1050, 24, 0.5], [1900, 26, 0.2]] }));
  S.part(out, 0, 1.95, 0.05, (b) => S.burst(b, 0, 1.9, 1, { type: 'bp', f: 1800, q: 0.8, shape: (u) => ar(u, 0.1, 0.1) }));
  const sp = S.buf(1.2);
  S.part(sp, 0, 0.16, 0.5, (b) => S.bubble(b, 0, S.rnd(170, 230), 0.14, 1, 0.6));
  S.part(sp, 0, 0.36, 0.45, (b) => S.burst(b, 0, 0.35, 1, { type: 'lp', f: 900, att: 0.03, k: 2.5 }));
  S.part(sp, 0.005, 0.26, 0.2, (b) => S.burst(b, 0, 0.25, 1, { type: 'bp', f: 2200, q: 0.7, att: 0.05, k: 2.5 }));
  for (let i = 0; i < 5; i++) S.part(sp, S.rnd(0.05, 0.4), 0.05, S.rnd(0.08, 0.2), (b) => S.bubble(b, 0, S.logr(500, 1400), 0.04, 1, 0.8));
  comb(sp, S.sr, 0.041, 0.5, 2400);
  normalize([sp], 0.42);
  mixAt(out, sp, 1.95, S.sr);
  clicks(2.65, 5.0, 0.21, 0.18);
  S.part(out, 2.6, 2.5, 0.13, (b) => S.creak(b, 0, 2.45, { rate: () => 19, amp: (u) => ar(u, 0.08, 0.08) * (0.6 + 0.4 * Math.sin(u * 40)), modes: [[430, 20, 1], [980, 24, 0.5], [1800, 26, 0.2]] }));
  const dr = S.buf(3.0);
  for (let i = 0; i < 9; i++) S.part(dr, S.rnd(0.1, 2.6), 0.06, S.rnd(0.2, 0.5), (b) => S.bubble(b, 0, S.logr(1100, 2400), S.rnd(0.03, 0.05), 1, 0.9));
  comb(dr, S.sr, 0.041, 0.45, 3000);
  normalize([dr], 0.12);
  mixAt(out, dr, 2.7, S.sr);
  S.part(out, 5.2, 0.3, 0.36, (b) => S.modes(b, 0, 1, [[S.rnd(330, 380), 0.04, 1], [900, 0.025, 0.6], [2150, 0.012, 0.35]], { click: 0.25 }));
  return out;
}

const SWING_R = pw([[0, 15], [0.5, 42], [1, 18]]);
function swingCreak(S) {
  // rope on the oak branch: a slow creak at the top of each swing
  const out = S.buf(0.8);
  const dur = S.rnd(0.35, 0.55);
  const fk = S.rnd(0.9, 1.1);
  S.part(out, 0, dur, 0.5, (b) => S.creak(b, 0, dur, { rate: (u) => SWING_R(u) * fk, amp: (u) => ar(u, 0.3, 0.4), modes: [[300 * fk, 22, 1], [720 * fk, 26, 0.6], [1150 * fk, 28, 0.35], [2000 * fk, 30, 0.12]] }));
  if (S.chance(0.5)) S.part(out, dur * 0.6, 0.15, 0.12, (b) => S.modes(b, 0, 1, [[600, 0.02, 1], [1400, 0.01, 0.5]], { click: 0.2 }));
  return out;
}

const BENCH_R = pw([[0, 12], [0.5, 35], [1, 15]]);
function benchCreak(S) {
  const out = S.buf(0.6);
  const dur = S.rnd(0.3, 0.45);
  S.part(out, 0, dur, 0.5, (b) => S.creak(b, 0, dur, { rate: BENCH_R, amp: (u) => ar(u, 0.3, 0.4), modes: [[260, 22, 1], [640, 26, 0.5], [1500, 28, 0.18]] }));
  return out;
}

function crackle(S, out, t, a) {
  const m = S.int(1, 3);
  for (let i = 0; i < m; i++) S.burst(out, t + i * S.rnd(0.002, 0.008), S.rnd(0.001, 0.004), a * S.rnd(0.5, 1), { type: 'bp', f: S.logr(1000, 5000), q: S.rnd(1, 3), att: 0.1, k: 2 });
}

function fireLight(S) {
  // a match strike, the flare, the kindling catching with a soft whoomph, first crackles
  const out = S.buf(2.3);
  S.part(out, 0.02, 0.1, 0.3, (b) => S.burst(b, 0, 0.09, 1, { type: 'hp', f: 2500, q: 0.7, att: 0.1, k: 2 }));
  S.part(out, 0.08, 0.45, 0.16, (b) => S.burst(b, 0, 0.42, 1, { type: 'bp', f: 3200, q: 0.5, att: 0.06, k: 1.5 }));
  S.part(out, 0.42, 0.9, 0.5, (b) => S.burst(b, 0, 0.85, 1, { type: 'lp', f: 160, f1: 1300, q: 0.7, shape: (u) => Math.sin(Math.PI * Math.pow(u, 0.6)) ** 2, color: 'pink' }));
  S.part(out, 0.7, 1.45, 0.22, (b) => {
    for (let i = 0; i < 18; i++) crackle(S, b, S.rnd(0, 1.3), S.logr(0.2, 1));
  });
  return out;
}

function fireOut(S) {
  // water on the coals: a long sizzle and a puff of steam
  const out = S.buf(2.8);
  S.part(out, 0, 2.6, 0.38, (b) => {
    const am = new Drift(S.r, S.sr, 25);
    S.burst(b, 0, 2.5, 1, { type: 'hp', f: 3200, q: 0.6, shape: (u) => perc(u, 0.02, 1.6) * Math.max(0, 0.4 + am.tick()) });
  });
  S.part(out, 0.02, 0.8, 0.3, (b) => S.burst(b, 0, 0.75, 1, { type: 'bp', f: 1100, q: 0.6, att: 0.08, k: 2, color: 'pink' }));
  return out;
}

function pop(S) {
  // a log popping in the fire
  const out = S.buf(0.12);
  crackle(S, out, 0.001, 1);
  if (S.chance(0.35)) {
    S.burst(out, 0, 0.03, 0.5, { type: 'bp', f: S.logr(700, 1600), q: 1.5, att: 0.05, k: 3 });
    S.grains(out, 0.005, 0.06, 6, 0.5, 1500, 5000);
  }
  return out;
}

function whoosh(S) {
  // a windmill sail sweeping past
  const out = S.buf(1.2);
  const d = S.rnd(0.8, 1.05);
  S.burst(out, 0, d, 1, { type: 'bp', f: S.rnd(480, 600), f1: S.rnd(180, 240), q: 0.9, shape: (u) => Math.sin(Math.PI * Math.pow(u, 0.7)) ** 2, color: 'pink' });
  return out;
}

const MILL_R = pw([[0, 10], [0.5, 22], [1, 12]]);
function millCreak(S) {
  // the windshaft groaning in its bearing
  const out = S.buf(1.0);
  const dur = S.rnd(0.5, 0.8);
  S.creak(out, 0, dur, { rate: MILL_R, amp: (u) => ar(u, 0.3, 0.4), modes: [[180, 20, 1], [410, 24, 0.6], [900, 26, 0.25]] });
  return out;
}

function munch(S) {
  // a sheep tearing grass
  const out = S.buf(0.75);
  const m = S.int(2, 3);
  let t = 0.01;
  for (let i = 0; i < m; i++) {
    S.part(out, t, 0.08, S.rnd(0.3, 0.45), (b) => {
      S.grains(b, 0, 0.05, 18, 1, 1800, 6000, { q: 1.2 });
      S.burst(b, 0, 0.05, 0.6, { type: 'bp', f: 1200, q: 0.9, att: 0.1, k: 2 });
    });
    t += S.rnd(0.14, 0.24);
  }
  return out;
}

function flyby(S) {
  // a bee buzzing past (pitch drops as it goes; the pan sweep is baked in)
  const dur = S.rnd(1.0, 1.6);
  const L = S.buf(dur), R = S.buf(dur);
  const sr = S.sr;
  const dir = S.chance(0.5) ? 1 : -1;
  const f = S.rnd(200, 250);
  let ph = 0;
  const b1 = new SVF(sr, 520, 0.9), b2 = new SVF(sr, 1600, 1.4);
  const am = new Drift(S.r, sr, 6);
  for (let i = 0; i < L.length; i++) {
    const u = i / L.length;
    const dt = (f * (1 + 0.14 * (0.5 - u))) / sr;
    ph += dt;
    ph -= Math.floor(ph);
    const s = saw(ph, dt);
    b1.tick(s);
    b2.tick(s);
    const prox = Math.exp(-(((u - 0.5) / 0.22) ** 2));
    const y = (b1.bpn + 0.4 * b2.bpn) * prox * (0.8 + 0.2 * am.tick()) * ar(u, 0.05, 0.05);
    const th = ((dir * (u * 2 - 1) * 0.8 + 1) * Math.PI) / 4;
    L[i] = y * Math.cos(th);
    R[i] = y * Math.sin(th);
  }
  return [L, R];
}

// ---------------------------------------------------------------------------------------------
// interface

function fmBell(S, out, t0, f, dur, amp, ratio = 2, index = 2.2) {
  const [i0, i1, n] = S.span(out, t0, dur);
  const sr = S.sr;
  let pc = 0, pm = 0;
  for (let i = i0; i < i1; i++) {
    const j = i - i0;
    const tt = j / sr;
    const e = Math.exp(-tt * 3.2) * (j < 60 ? j / 60 : 1) * (1 - j / n);
    const I = index * Math.exp(-tt * 7);
    pm += (ratio * f) / sr;
    pc += f / sr;
    out[i] += amp * e * Math.sin(TAU * pc + I * Math.sin(TAU * pm));
  }
}

function chime(S, v) {
  // an Easter egg found: a soft rising arpeggio of glassy bells with a little shimmer
  const L = S.buf(2.8), R = S.buf(2.8);
  const tr = [0, 2, -3][v % 3];
  const notes = [76, 80, 83, 88].map((m) => 440 * Math.pow(2, (m + tr - 69) / 12));
  notes.forEach((f, k) => {
    const n = S.buf(2.3);
    fmBell(S, n, 0, f, 2.2, 1.0 - k * 0.12);
    addPanned(L, R, n, Math.floor((0.02 + k * 0.085) * S.sr), -0.35 + k * 0.23, 1);
  });
  for (let i = 0; i < 7; i++) {
    const n = S.buf(0.6);
    fmBell(S, n, 0, S.pick(notes) * 2, 0.5, 0.12, 2, 1.2);
    addPanned(L, R, n, Math.floor(S.rnd(0.25, 1.1) * S.sr), S.rnd(-0.8, 0.8));
  }
  return [L, R];
}

function click(S, v) {
  // a soft interface tick (pitch by kind of control)
  const out = S.buf(0.08);
  const fk = [1, 1.12, 0.9, 1.25, 0.8, 1.06][v % 6];
  S.modes(out, 0.001, 0.6, [[1500 * fk, 0.006, 1], [3100 * fk, 0.003, 0.35], [620 * fk, 0.009, 0.4]], { click: 0.15, clickF: 4000 });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Easter egg moments (in tune with the chime: E major pentatonic)

const PENTA = [0, 2, 4, 7, 9];
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

function glint(S) {
  // a little sparkle: three to five tiny glassy pings, high and quick
  const out = S.buf(0.9);
  const m = S.int(3, 5);
  let t = 0.005;
  for (let k = 0; k < m; k++) {
    fmBell(S, out, t, midi(88 + S.pick(PENTA) + 12 * S.int(0, 1)), 0.38, (1 - k * 0.15) * S.rnd(0.6, 1), 2, 0.8);
    t += S.rnd(0.04, 0.09);
  }
  return out;
}

function eggPop(S) {
  // a soft magical pop: a round bloop with a sparkle on top
  const out = S.buf(0.75);
  S.part(out, 0.004, 0.12, 0.5, (b) => S.bubble(b, 0, S.rnd(330, 430), 0.1, 1, 1.6));
  S.part(out, 0.002, 0.03, 0.1, (b) => S.burst(b, 0, 0.02, 1, { type: 'bp', f: 1800, q: 0.8, att: 0.1, k: 2 }));
  S.part(out, 0.06, 0.62, 0.2, (b) => {
    for (let k = 0; k < 3; k++) fmBell(S, b, k * 0.06, midi(88 + S.pick(PENTA)), 0.45, 1 - k * 0.2, 2, 0.6);
  });
  return out;
}

function rise(S) {
  // something lifting into the sky: a soft airy swell, bell notes stepping upwards
  const L = S.buf(2.3), R = S.buf(2.3);
  const sw = S.buf(2.3);
  S.burst(sw, 0, 1.9, 1, { type: 'bp', f: 600, f1: 2600, q: 1.2, shape: (u) => Math.sin(Math.PI * Math.pow(u, 0.8)) ** 2, color: 'pink' });
  normalize([sw], 0.25);
  addPanned(L, R, sw, 0, 0);
  [0, 2, 4, 7, 9, 12, 14, 16].forEach((st, k) => {
    const n = S.buf(0.9);
    fmBell(S, n, 0, midi(76 + st), 0.8, 0.5 + 0.06 * k, 2, 1.2);
    addPanned(L, R, n, Math.floor((0.05 + k * 0.17) * S.sr), -0.4 + k * 0.11, 0.6);
  });
  return [L, R];
}

function squeak(S) {
  // a mouse: two or three tiny squeaks, up then down
  const out = S.buf(0.6);
  const m = S.int(2, 3);
  const f = S.rnd(3200, 3900);
  let t = 0.01;
  for (let k = 0; k < m; k++) {
    const d = S.rnd(0.04, 0.07), fk = f * S.rnd(0.94, 1.08), a = S.rnd(0.6, 1);
    S.tone(out, t, d, (u) => fk * (1 + 0.22 * Math.sin(Math.PI * u)), (u) => a * ar(u, 0.2, 0.4), [0.05]);
    t += d + S.rnd(0.05, 0.12);
  }
  return out;
}

function dig(S) {
  // a spade going into soil: the blade's scrape, a soft thud, crumbly earth
  const out = S.buf(0.75);
  S.part(out, 0, 0.2, 0.35, (b) => S.burst(b, 0, 0.18, 1, { type: 'bp', f: 1400, f1: 650, q: 1.4, att: 0.08, k: 1.5 }));
  S.part(out, 0.12, 0.1, 0.4, (b) => S.burst(b, 0, 0.08, 1, { type: 'lp', f: 260, att: 0.03, k: 3 }));
  S.part(out, 0.14, 0.45, 0.25, (b) => S.grains(b, 0, 0.4, 34, 1, 1200, 4200, { q: 1.3, shape: (u) => 1 - u }));
  return out;
}

function scope(S) {
  // the brass telescope: its tube sliding out, a small click as it locks
  const out = S.buf(0.6);
  S.part(out, 0, 0.3, 0.18, (b) => S.burst(b, 0, 0.28, 1, { type: 'bp', f: 2600, f1: 3400, q: 2.5, shape: (u) => ar(u, 0.3, 0.3) }));
  S.part(out, 0.3, 0.25, 0.4, (b) => S.modes(b, 0, 1, [[S.rnd(2300, 2600), 0.03, 1], [S.rnd(3700, 4100), 0.02, 0.5], [5300, 0.012, 0.25]], { click: 0.2, clickF: 4500 }));
  return out;
}

// ---------------------------------------------------------------------------------------------
// weather

function thunder(near) {
  return (S) => {
    const dur = near ? S.rnd(7.5, 9.5) : S.rnd(6, 8);
    const sr = S.sr;
    const L = S.buf(dur), R = S.buf(dur);
    const rolls = [];
    let t = near ? 0.12 : 0;
    const m = S.int(4, 7);
    for (let k = 0; k < m; k++) {
      rolls.push([t, S.rnd(0.15, 0.5), S.rnd(0.9, 2.2), (k === 0 ? 1 : S.rnd(0.35, 0.85)) * Math.pow(0.85, k)]);
      t += S.rnd(0.35, 1.3);
    }
    const nzL = new Noise(S.r), nzR = new Noise(S.r);
    const a1 = new SVF(sr, 400, 0.6), a2 = new SVF(sr, 400, 0.6), b1 = new SVF(sr, 400, 0.6), b2 = new SVF(sr, 400, 0.6);
    for (let i = 0; i < L.length; i++) {
      const tt = i / sr;
      let a = 0;
      for (let k = 0; k < rolls.length; k++) {
        const [t0, at, dc, g] = rolls[k];
        if (tt < t0) continue;
        const x = tt - t0;
        a += g * (x < at ? Math.sin((x / at) * Math.PI * 0.5) ** 2 : Math.exp(-(x - at) / dc));
      }
      a *= 1 - smooth(dur * 0.7, dur, tt);
      if ((i & 63) === 0) {
        const fc = (near ? 1100 : 480) * Math.exp(-tt / (near ? 2.2 : 3)) + 110;
        a1.set(fc, 0.6);
        a2.set(fc, 0.6);
        b1.set(fc, 0.6);
        b2.set(fc, 0.6);
      }
      a1.tick(nzL.white());
      a2.tick(a1.lp);
      b1.tick(nzR.white());
      b2.tick(b1.lp);
      L[i] = a2.lp * a;
      R[i] = b2.lp * a;
    }
    dcBlock(L, sr, 18);
    dcBlock(R, sr, 18);
    normalize([L, R], 0.5);
    if (near) {
      const c = S.buf(0.8);
      S.burst(c, 0, 0.28, 1, { type: 'hp', f: 250, q: 0.6, att: 0.01, k: 3 });
      S.grains(c, 0.01, 0.45, 60, 0.6, 800, 4500, { q: 1.5, shape: (u) => 1 - u });
      normalize([c], 0.42);
      addPanned(L, R, c, 0, S.rnd(-0.4, 0.4));
    }
    return [L, R];
  };
}

function drop(S, v) {
  // a big raindrop near you: a puddle plip, a leaf tap or a tap on wood
  const out = S.buf(0.12);
  const k = v % 3;
  if (k === 0) S.bubble(out, 0.001, S.logr(1300, 3200), S.rnd(0.02, 0.04), 1, S.rnd(0.8, 1.6));
  else if (k === 1) S.burst(out, 0, S.rnd(0.008, 0.016), 1, { type: 'bp', f: S.logr(2200, 4800), q: 2, att: 0.05, k: 3 });
  else {
    S.burst(out, 0, 0.012, 0.8, { type: 'bp', f: S.logr(900, 1700), q: 3, att: 0.05, k: 3 });
    S.bubble(out, 0.004, S.logr(1600, 2600), 0.02, 0.4, 1.0);
  }
  return out;
}

function drip(S) {
  // water dripping from leaves after the rain (or in fog)
  const out = S.buf(0.2);
  S.bubble(out, 0.001, S.logr(850, 1900), S.rnd(0.04, 0.07), 1, S.rnd(0.6, 1.1));
  S.burst(out, 0, 0.01, 0.12, { type: 'bp', f: 3000, q: 1.5 });
  return out;
}

function snowThump(S) {
  // snow sliding off a branch
  const out = S.buf(0.8);
  S.part(out, 0, 0.4, 0.5, (b) => S.burst(b, 0, 0.36, 1, { type: 'lp', f: 300, att: 0.12, k: 2, color: 'pink' }));
  S.part(out, 0.03, 0.6, 0.1, (b) => S.burst(b, 0, 0.55, 1, { type: 'bp', f: 2600, q: 0.5, att: 0.15, k: 2 }));
  return out;
}

// ---------------------------------------------------------------------------------------------
// loops (stereo unless noted). They come out a little longer than asked; the Bank cross-fades the
// tail into the head so they repeat without a seam.

function noiseLoop(color) {
  return (S, v, sec) => {
    const L = S.buf(sec), R = S.buf(sec);
    const a = new Noise(S.r), b = new Noise(S.r);
    for (let i = 0; i < L.length; i++) {
      if (color === 'pink') {
        L[i] = a.pink();
        R[i] = b.pink();
      } else if (color === 'brown') {
        L[i] = a.brown();
        R[i] = b.brown();
      } else {
        L[i] = a.white();
        R[i] = b.white();
      }
    }
    if (color === 'brown') {
      dcBlock(L, S.sr, 16);
      dcBlock(R, S.sr, 16);
    }
    return [L, R];
  };
}

function babble(S, v, sec) {
  // a brook: a gurgle (noise through a wandering band-pass) and many bubbles, a few big ones
  const sr = S.sr;
  const out = S.layer(sec, 0.05, (L, R) => {
    for (const c of [L, R]) {
      const g = new SVF(sr, 700, 2.5);
      const w = new Drift(S.r, sr, 3), am = new Drift(S.r, sr, 1.5);
      const nz = new Noise(S.r);
      for (let i = 0; i < c.length; i++) {
        const wv = w.tick();
        if ((i & 31) === 0) g.set(700 * Math.pow(2, 1.2 * wv), 2.5);
        g.tick(nz.white());
        c[i] = g.bpn * (0.5 + 0.5 * am.tick());
      }
    }
  });
  const bub = S.layer(sec, 0.09, (L, R) => {
    for (const c of [L, R]) {
      const n = Math.floor(sec * 60);
      for (let k = 0; k < n; k++) {
        const big = S.r() < 0.12;
        S.bubble(c, S.rnd(0, sec - 0.07), big ? S.logr(250, 600) : S.logr(500, 2200), big ? S.rnd(0.03, 0.06) : S.rnd(0.008, 0.03), big ? S.rnd(0.6, 1) : S.logr(0.08, 0.6), S.rnd(0.3, 1.4));
      }
    }
  });
  return sum2(out, bub);
}

function lap(S, v, sec) {
  // small waves washing on the pond's shore, now and then a little plip
  return S.layer(sec, 0.1, (L, R) => {
    for (const c of [L, R]) {
      let t = S.rnd(0, 0.8);
      while (t < sec - 1.6) {
        const d = S.rnd(0.7, 1.5);
        S.burst(c, t, d, S.rnd(0.35, 1), { type: 'lp', f: S.rnd(300, 560), q: 0.7, shape: (u) => Math.sin(Math.PI * Math.pow(u, 0.55)) ** 2, color: 'pink' });
        S.burst(c, t + d * 0.35, d * 0.5, S.rnd(0.03, 0.08), { type: 'bp', f: S.rnd(1000, 1800), q: 0.9, shape: (u) => Math.sin(Math.PI * u) ** 2 });
        if (S.chance(0.6)) S.bubble(c, t + d * S.rnd(0.3, 0.7), S.logr(600, 1500), S.rnd(0.02, 0.04), S.rnd(0.02, 0.06), 0.8);
        t += S.rnd(0.8, 2.4);
      }
    }
  });
}

function beesLoop(S, v, sec) {
  return swarm(S, sec, 8, true);
}

function fireLoop(S, v, sec) {
  // a fire: the low flutter of the flames, crackles and pops, a faint hiss
  const sr = S.sr;
  const flut = S.layer(sec, 0.06, (L, R) => {
    for (const c of [L, R]) {
      const lp = new SVF(sr, 260, 0.7), nz = new Noise(S.r);
      const am = new Drift(S.r, sr, 7), am2 = new Drift(S.r, sr, 0.5);
      for (let i = 0; i < c.length; i++) c[i] = lp.tick(nz.white()) * (0.6 + 0.25 * am.tick() + 0.15 * am2.tick());
    }
  });
  const cr = S.layer(sec, 0.05, (L, R) => {
    for (const c of [L, R]) {
      let t = 0;
      for (;;) {
        t += -Math.log(1 - S.r()) / 6;
        if (t > sec - 0.02) break;
        crackle(S, c, t, S.logr(0.04, 1));
      }
    }
  });
  const hs = S.layer(sec, 0.008, (L, R) => {
    for (const c of [L, R]) {
      const nz = new Noise(S.r), hp = new SVF(sr, 3500, 0.6), am = new Drift(S.r, sr, 0.4);
      for (let i = 0; i < c.length; i++) {
        hp.tick(nz.white());
        c[i] = hp.hp * (0.5 + 0.5 * am.tick());
      }
    }
  });
  return sum2(sum2(flut, cr), hs);
}

function cricket(S, out, sec, gain) {
  // one field cricket: chirps of three or four pulses
  const f = S.rnd(4200, 4800);
  const period = S.rnd(0.55, 0.9);
  const pulses = S.int(3, 4);
  const pd = S.rnd(0.016, 0.022), gap = S.rnd(0.011, 0.016);
  let t = S.rnd(0, period);
  while (t < sec - 0.25) {
    const a = S.rnd(0.8, 1) * gain;
    for (let p = 0; p < pulses; p++) {
      const fk = f * (1 + S.rnd(-0.004, 0.004));
      S.tone(out, t + p * (pd + gap), pd, (u) => fk * (1.01 - 0.02 * u), (u) => a * Math.sin(Math.PI * u) ** 2, [0.05]);
    }
    t += period * S.rnd(0.96, 1.04);
  }
}

function cricketsLoop(S, v, sec) {
  // three crickets around you, one near and two farther off (stereo)
  const L = S.buf(sec), R = S.buf(sec);
  for (const [pan, gain] of [[-0.55, 1], [0.3, 0.75], [0.75, 0.55]]) {
    const m = S.buf(sec);
    cricket(S, m, sec, gain);
    addPanned(L, R, m, 0, pan);
  }
  return [L, R];
}

function katydidLoop(S, v, sec) {
  // two katydids answering each other with short rasps, one each side
  const L = S.buf(sec), R = S.buf(sec);
  for (const [off, amp, pan] of [[0, 1, 0.5], [S.rnd(0.4, 0.6), 0.6, -0.4]]) {
    const m = S.buf(sec);
    let t = off + S.rnd(0, 0.3);
    const f = S.rnd(5500, 7000);
    while (t < sec - 0.5) {
      const n = S.int(2, 3);
      for (let k = 0; k < n; k++) {
        const pulses = S.int(5, 8);
        for (let p = 0; p < pulses; p++) S.burst(m, t + k * 0.11 + p * 0.0085, 0.004, amp * S.rnd(0.6, 1), { type: 'bp', f, q: 4, att: 0.2, k: 2 });
      }
      t += S.rnd(1.0, 1.5);
    }
    addPanned(L, R, m, 0, pan);
  }
  return [L, R];
}

function trillLoop(S, v, sec) {
  // two tree crickets trilling in bouts with pauses (never one steady tone), pitch drifting a hair
  const L = S.buf(sec), R = S.buf(sec);
  for (const [pan, gain] of [[-0.35, 1], [0.5, 0.6]]) {
    const m = S.buf(sec);
    const f = S.rnd(2750, 3150), rate = S.rnd(42, 52);
    let t = S.rnd(0.2, 2.5);
    while (t < sec - 1.2) {
      const d = Math.min(S.rnd(1.6, 3.8), sec - 0.4 - t);
      const fk = f * S.rnd(0.985, 1.015), a = gain * S.rnd(0.65, 1);
      S.tone(m, t, d, (u) => fk * (1 + 0.006 * Math.sin(TAU * 0.6 * u * d)), (u) => {
        const p = Math.max(0, Math.sin(TAU * rate * u * d));
        return a * p * p * ar(u, 0.15, 0.3);
      });
      t += d + S.rnd(1.4, 4.2);
    }
    addPanned(L, R, m, 0, pan);
  }
  return [L, R];
}

function peepersLoop(S, v, sec) {
  // a spring pond chorus: little rising peeps from frogs near and far
  const L = S.buf(sec), R = S.buf(sec);
  for (let k = 0; k < 18; k++) {
    const amp = S.logr(0.1, 0.6) * (k < 2 ? 1.6 : 1), pan = S.rnd(-0.9, 0.9);
    const f = S.rnd(2500, 2950), per = S.rnd(0.75, 1.45), d = S.rnd(0.07, 0.11);
    const tmp = S.buf(d + 0.01);
    let t = S.rnd(0, per);
    while (t < sec - 0.2) {
      tmp.fill(0);
      S.tone(tmp, 0, d, (u) => f * (1 + 0.16 * u), (u) => Math.sin(Math.PI * u) ** 2, [0.06]);
      addPanned(L, R, tmp, Math.floor(t * S.sr), pan, amp);
      t += per * S.rnd(0.9, 1.1);
    }
  }
  return [L, R];
}

function rainLoop(heavy) {
  return (S, v, sec) => {
    const sr = S.sr;
    const bed = S.layer(sec, heavy ? 0.1 : 0.035, (L, R) => {
      for (const c of [L, R]) {
        const nz = new Noise(S.r), hp = new SVF(sr, heavy ? 500 : 900, 0.6), lp = new SVF(sr, heavy ? 9000 : 7000, 0.6);
        const am = new Drift(S.r, sr, 0.3);
        for (let i = 0; i < c.length; i++) {
          hp.tick(nz.pink());
          lp.tick(hp.hp);
          c[i] = lp.lp * (0.8 + 0.2 * am.tick());
        }
      }
    });
    const drops = S.layer(sec, heavy ? 0.1 : 0.06, (L, R) => {
      const rate = heavy ? 650 : 170;
      for (const c of [L, R]) {
        let t = 0;
        for (;;) {
          t += -Math.log(1 - S.r()) / rate;
          if (t > sec - 0.05) break;
          const r = S.r();
          if (r < 0.65) S.burst(c, t, S.rnd(0.003, 0.008), S.logr(0.03, 0.5), { type: 'bp', f: S.logr(1800, 6500), q: 1.6, att: 0.05, k: 3 });
          else if (r < 0.85) S.bubble(c, t, S.logr(1600, 4500), S.rnd(0.012, 0.03), S.logr(0.02, 0.3), 1.2);
          else S.burst(c, t, 0.01, S.logr(0.03, 0.3), { type: 'bp', f: S.logr(700, 1600), q: 2.5, att: 0.05, k: 3 });
        }
      }
    });
    return sum2(bed, drops);
  };
}

function roofLoop(S, v, sec) {
  // rain on a wooden roof and porch: hollow taps, a gutter trickling, drips from the eaves
  return S.layer(sec, 0.1, (L, R) => {
    let side = 0;
    for (const c of [L, R]) {
      let t = 0;
      for (;;) {
        t += -Math.log(1 - S.r()) / 260;
        if (t > sec - 0.05) break;
        S.burst(c, t, S.rnd(0.004, 0.012), S.logr(0.03, 0.6), { type: 'bp', f: S.logr(450, 1300), q: 3, att: 0.05, k: 3 });
      }
      t = 0;
      for (;;) {
        t += -Math.log(1 - S.r()) / 9;
        if (t > sec - 0.06) break;
        S.bubble(c, t, S.logr(600, 1300), S.rnd(0.02, 0.04), S.rnd(0.2, 0.5), 0.5);
      }
      if (side++ === 0) {
        for (t = S.rnd(0.1, 0.4); t < sec - 0.1; t += S.rnd(0.35, 0.8)) S.bubble(c, t, S.logr(1300, 2000), 0.05, 0.6, 0.9);
      }
    }
  });
}

function rustleLoop(S, v, sec) {
  // leaves in the wind: clusters of tiny crackles riding slow swells, over a soft airy bed
  const sr = S.sr;
  return S.layer(sec, 0.08, (L, R) => {
    for (const c of [L, R]) {
      const n = Math.ceil(sec * 100) + 2;
      const env = new Float32Array(n);
      const d = new Drift(S.r, 100, 0.5), d2 = new Drift(S.r, 100, 2.2);
      for (let i = 0; i < n; i++) env[i] = Math.pow(clamp(0.55 + 0.4 * d.tick() + 0.15 * d2.tick()), 2);
      let t = 0;
      for (;;) {
        t += -Math.log(1 - S.r()) / 1400;
        if (t > sec - 0.01) break;
        const e = env[Math.floor(t * 100)];
        if (S.r() > e) continue;
        S.burst(c, t, S.rnd(0.0015, 0.005), S.logr(0.06, 0.3), { type: 'bp', f: S.logr(1800, 6500), q: 1.1, att: 0.15, k: 2 });
      }
      const nz = new Noise(S.r), bp = new SVF(sr, 3200, 0.5);
      for (let i = 0; i < c.length; i++) {
        bp.tick(nz.white());
        c[i] += bp.bpn * 0.06 * env[Math.floor((i / sr) * 100)];
      }
    }
  });
}

function reverbIR(S) {
  // a soft outdoor space (mono, the mixer widens it): a few early reflections off the trees and
  // walls, then a short damped tail that darkens as it fades
  const sr = S.sr;
  const sec = 1.1;
  const out = S.buf(sec);
  const tau = 1.0 / 6.9;
  const lp = new OnePole(sr, 9000);
  const nz = S.noise;
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    if ((i & 63) === 0) lp.set(6500 * Math.exp(-t / 0.4) + 1300);
    const e = Math.exp(-t / tau) * smooth(0, 0.012, t) * (1 - smooth(sec * 0.8, sec, t));
    out[i] = lp.lp(nz.white()) * e;
  }
  for (let k = 0; k < 6; k++) {
    const t = S.rnd(0.011, 0.06);
    out[Math.floor(t * sr)] += S.rnd(0.1, 0.25) * (1 - t * 9);
  }
  let e = 0;
  for (let i = 0; i < out.length; i++) e += out[i] * out[i];
  const k = 1 / Math.sqrt(e);
  for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}

// ---------------------------------------------------------------------------------------------
// the registry: n variants, fn(S, v, sec), loop = seconds (seamless loop), half = render at half rate,
// rms = loop level (default 0.1), raw = keep as is (no normalising)

const surfaces = ['grass', 'dirt', 'stone', 'wood', 'water', 'sand', 'snow', 'mud'];
export const RECIPES = {
  'b.whistler': { n: 6, fn: whistler },
  'b.chickadee': { n: 4, fn: chickadee },
  'b.trill': { n: 5, fn: trill },
  'b.robin': { n: 6, fn: robin },
  'b.wren': { n: 4, fn: wren },
  'b.dove': { n: 3, fn: dove },
  'b.cuckoo': { n: 2, fn: cuckoo },
  'b.tsee': { n: 3, fn: tsee },
  'b.nuthatch': { n: 3, fn: nuthatch },
  chirp: { n: 5, fn: chirp },
  caw: { n: 4, fn: caw },
  owl: { n: 3, fn: owl },
  fox: { n: 3, fn: fox },
  rooster: { n: 3, fn: rooster },
  cluck: { n: 4, fn: chicken('alarm') },
  murmur: { n: 6, fn: chicken('calm') },
  sheep: { n: 4, fn: baa(false) },
  lamb: { n: 3, fn: baa(true) },
  ribbit: { n: 4, fn: ribbit },
  gunk: { n: 3, fn: gunk },
  quack: { n: 3, fn: quack },
  splash: { n: 4, fn: splash },
  jump: { n: 3, fn: jump },
  'land.cat': { n: 3, fn: land(0.45) },
  'land.farmer': { n: 3, fn: land(1) },
  meow: { n: 8, fn: meow },
  purr: { n: 2, fn: purr },
  tock: { n: 4, fn: tock },
  'door.open': { n: 3, fn: door(true, false) },
  'door.close': { n: 3, fn: door(false, false) },
  'mill.open': { n: 2, fn: door(true, true) },
  'mill.close': { n: 2, fn: door(false, true) },
  'hatch.open': { n: 2, fn: hatch(true) },
  'hatch.close': { n: 2, fn: hatch(false) },
  'nest.open': { n: 2, fn: nest(true) },
  'nest.close': { n: 2, fn: nest(false) },
  hive: { n: 2, fn: hive },
  well: { n: 2, fn: well },
  bench: { n: 3, fn: benchCreak },
  swing: { n: 4, fn: swingCreak },
  'fire.light': { n: 2, fn: fireLight },
  'fire.out': { n: 2, fn: fireOut },
  pop: { n: 8, fn: pop },
  whoosh: { n: 4, fn: whoosh },
  millcreak: { n: 3, fn: millCreak },
  munch: { n: 4, fn: munch },
  flyby: { n: 4, fn: flyby },
  chime: { n: 3, fn: chime },
  click: { n: 6, fn: click },
  glint: { n: 4, fn: glint },
  'egg.pop': { n: 3, fn: eggPop },
  rise: { n: 2, fn: rise },
  squeak: { n: 3, fn: squeak },
  dig: { n: 3, fn: dig },
  scope: { n: 2, fn: scope },
  'thunder.near': { n: 2, fn: thunder(true), half: true },
  'thunder.far': { n: 3, fn: thunder(false), half: true },
  drop: { n: 9, fn: drop },
  drip: { n: 6, fn: drip },
  snowthump: { n: 3, fn: snowThump },
  'L.white': { n: 1, fn: noiseLoop('white'), loop: 4.0, rms: 0.1 },
  'L.pink': { n: 1, fn: noiseLoop('pink'), loop: 5.3, rms: 0.1 },
  'L.brown': { n: 1, fn: noiseLoop('brown'), loop: 6.7, rms: 0.1 },
  'L.babbleA': { n: 1, fn: babble, loop: 6.1 },
  'L.babbleB': { n: 1, fn: babble, loop: 4.7 },
  'L.lap': { n: 1, fn: lap, loop: 8.3 },
  'L.bees': { n: 1, fn: beesLoop, loop: 5.3 },
  'L.fire': { n: 1, fn: fireLoop, loop: 6.5 },
  'L.crickets': { n: 1, fn: cricketsLoop, loop: 11.3 },
  'L.katydid': { n: 1, fn: katydidLoop, loop: 9.1 },
  'L.trill': { n: 1, fn: trillLoop, loop: 13.7 },
  'L.peepers': { n: 1, fn: peepersLoop, loop: 8.7 },
  'L.rainLight': { n: 1, fn: rainLoop(false), loop: 7.1 },
  'L.rainHeavy': { n: 1, fn: rainLoop(true), loop: 6.3 },
  'L.roof': { n: 1, fn: roofLoop, loop: 5.7 },
  'L.rustle': { n: 1, fn: rustleLoop, loop: 7.7 },
  IR: { n: 1, fn: reverbIR, raw: true },
};
for (const s of surfaces) {
  RECIPES[`step.${s}`] = { n: 6, fn: step(s, 1) };
  RECIPES[`paw.${s}`] = { n: 4, fn: step(s, 0.45) };
}

/** keys in the order the Bank warms them after the audio starts (beds first) */
export const WARM_ORDER = [
  'L.brown', 'L.pink', 'L.white', 'IR', 'L.rustle', 'L.babbleA', 'L.babbleB', 'L.lap', 'click', 'chime',
  'L.crickets', 'L.trill', 'L.katydid', 'L.peepers', 'L.bees', 'L.fire',
  'L.rainLight', 'L.rainHeavy', 'L.roof',
];

function hashKey(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** render variant v of a recipe: { chs: Float32Array[], sr } (pure; runs in the worker too) */
export function renderChannels(key, v, sr, seed = 1) {
  const R = RECIPES[key];
  const rate = R.half ? sr / 2 : sr;
  const S = new Synth(rate, hashKey(key) + v * 7919 + seed);
  const out = R.fn(S, v, R.loop ? R.loop + 0.3 : 0);
  let chs = Array.isArray(out) ? out : [out];
  if (R.loop) {
    chs = chs.map((c) => loopify(c, rate, 0.3));
    normalize(chs, 0.5, R.rms ?? 0.1);
    // spiky textures (crackles, drops, taps) would peak far above their rms: keep them under -1 dBFS
    const pk = peakOf(chs);
    if (pk > 0.9) normalize(chs, 0.9);
  } else if (!R.raw) {
    for (const c of chs) {
      dcBlock(c, rate, 20);
      fadeEdges(c, rate, 1, 6);
    }
    normalize(chs, 0.5);
  }
  return { chs, sr: rate };
}

// ---------------------------------------------------------------------------------------------

/**
 * Renders recipe variants into AudioBuffers. With a worker attached the rendering happens off the
 * main thread (warm() keeps three jobs in flight); without one, warm(ms) renders within a time budget.
 * get(key) returns a random ready variant (rendering one right away for a short one-shot when none
 * is ready yet); loop(key) returns the loop buffer, or null while it is still being made.
 */
export class Bank {
  constructor(sr) {
    this.sr = sr;
    this.items = new Map();
    this.queue = [];
    this.ms = 0; // total render time
    this.count = 0;
    this.seed = 1;
    this.worker = null;
    this.inflight = 0;
  }
  item(key) {
    let it = this.items.get(key);
    if (!it) {
      const R = RECIPES[key];
      if (!R) return null;
      it = { key, R, bufs: [], last: -1, queued: 0, pending: 0, nextV: 0 };
      this.items.set(key, it);
    }
    return it;
  }
  /** queue every variant of a key */
  want(key) {
    const it = this.item(key);
    if (!it) return;
    while (it.bufs.length + it.pending + it.queued < it.R.n) {
      this.queue.push(it);
      it.queued++;
    }
  }
  wrap(it, chs, sr, ms) {
    const buf = new AudioBuffer({ length: chs[0].length, numberOfChannels: chs.length, sampleRate: sr });
    chs.forEach((c, i) => buf.copyToChannel(c, i));
    if (it.bufs.length < it.R.n) it.bufs.push(buf);
    this.ms += ms;
    this.count++;
    return buf;
  }
  render(it) {
    const t0 = performance.now();
    const { chs, sr } = renderChannels(it.key, it.nextV++, this.sr, this.seed);
    return this.wrap(it, chs, sr, performance.now() - t0);
  }
  attachWorker(w) {
    this.worker = w;
    w.onmessage = (e) => {
      const d = e.data;
      this.inflight--;
      const it = this.items.get(d.key);
      if (!it) return;
      it.pending--;
      this.wrap(it, d.chs, d.sr, d.ms);
      this.warm(0); // keep the worker busy until the queue is empty
    };
    w.onerror = () => {
      // fall back to rendering here
      this.worker = null;
      for (const it of this.items.values()) it.pending = 0;
      this.inflight = 0;
    };
  }
  /** a random ready variant (never the same one twice in a row when there is a choice) */
  get(key, rnd, variant = -1) {
    const it = this.item(key);
    if (!it) return null;
    if (variant >= 0) {
      const v = variant % it.R.n;
      while (it.bufs.length <= v) this.render(it);
      return it.bufs[v];
    }
    if (!it.bufs.length) {
      if (it.R.loop) {
        this.want(key);
        return null;
      }
      this.render(it);
      this.want(key);
    }
    const n = it.bufs.length;
    let i = Math.floor(rnd() * n);
    if (n > 1 && i === it.last) i = (i + 1 + Math.floor(rnd() * (n - 1))) % n;
    it.last = i;
    return it.bufs[i];
  }
  loop(key) {
    const it = this.item(key);
    if (!it) return null;
    if (!it.bufs.length) {
      this.want(key);
      return null;
    }
    return it.bufs[0];
  }
  ready(key) {
    const it = this.items.get(key);
    return !!(it && it.bufs.length);
  }
  /** move queued renders along: post them to the worker, or render here for up to `ms` */
  warm(ms) {
    if (this.worker) {
      while (this.inflight < 3 && this.queue.length) {
        const it = this.queue.shift();
        it.queued--;
        if (it.bufs.length + it.pending >= it.R.n) continue;
        it.pending++;
        this.inflight++;
        this.worker.postMessage({ key: it.key, v: it.nextV++, sr: this.sr, seed: this.seed });
      }
      return this.queue.length;
    }
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < ms) {
      const it = this.queue.shift();
      it.queued--;
      if (it.bufs.length + it.pending < it.R.n) this.render(it);
    }
    return this.queue.length;
  }
  /** everything at once, here (offline renders) */
  warmAll() {
    for (const key of Object.keys(RECIPES)) {
      const it = this.item(key);
      while (it.bufs.length < it.R.n) this.render(it);
    }
    this.queue.length = 0;
    for (const it of this.items.values()) it.queued = 0;
  }
}
