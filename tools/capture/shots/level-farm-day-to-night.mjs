// Level video A: a day-to-night time-lapse over the farm. The late afternoon turns golden, the fire pit kindles, the
// windows, the porch and garden lamps, the coop and dock lanterns come on as the light goes, the farmer takes his
// lantern out at dusk, and night settles with fireflies. The cat naps on the porch step throughout. The camera drifts
// slowly left and up the screen, settling on the cottage. No HUD, no text.
// Run: node tools/capture.mjs level-farm-day-to-night
export default {
  kind: 'video',
  size: 'wide', // 1920 x 1080
  px: 3, // art 640 x 360
  fps: 30,
  duration: 18,
  warmup: 3,
  start: {
    hour: 16.8,
    season: 'summer',
    weather: 'clear',
    camera: { x: -13.94, z: 0.9, ppu: 17, az: 45 }, // the cottage up the middle, the garden lamp and the fire either side
  },
  timeline: [
    // the clock: a smooth curve through the evening (a monotone cubic through these keys, seconds -> hour), a little
    // slower where the lamps come on, easing to a near stop once night has settled
    {
      at: 0,
      dur: 18,
      ease: 'linear',
      call: (api, t) => {
        const K = [[0, 16.8], [3, 17.4], [8, 18.9], [13, 20.0], [16, 20.6], [18, 20.75]];
        const n = K.length;
        const d = [];
        for (let i = 0; i < n - 1; i++) d.push((K[i + 1][1] - K[i][1]) / (K[i + 1][0] - K[i][0]));
        const m = [d[0]];
        for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
        m.push(d[n - 2]);
        let i = 0;
        while (i < n - 2 && t > K[i + 1][0]) i++;
        const h = K[i + 1][0] - K[i][0];
        const s = Math.min(1, Math.max(0, (t - K[i][0]) / h));
        const s2 = s * s;
        const s3 = s2 * s;
        const hour = (2 * s3 - 3 * s2 + 1) * K[i][1] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * K[i + 1][1] + (s3 - s2) * h * m[i + 1];
        api.env.setHour(hour);
      },
    },
    // the drift: 3.2 m left and 2.4 m up the screen (on the ground) over the whole shot
    { at: 0, dur: 18, camera: { pan: [-3.2, 2.4] }, ease: 'inOutSine' },
  ],
};
