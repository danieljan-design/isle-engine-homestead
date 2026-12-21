import { renderChannels } from './sound-voices.js';

// Renders sound recipes off the main thread for the sound Bank (scenes/homestead/sound-voices.js).
// In: { key, v, sr, seed }. Out: { key, v, chs: Float32Array[], sr, ms } (buffers transferred).
self.onmessage = (e) => {
  const { key, v, sr, seed } = e.data;
  const t0 = performance.now();
  const { chs, sr: rate } = renderChannels(key, v, sr, seed);
  self.postMessage({ key, v, chs, sr: rate, ms: performance.now() - t0 }, chs.map((c) => c.buffer));
};
