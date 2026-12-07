import assert from 'node:assert/strict';
import test from 'node:test';
import { HandCamera } from '../src/hand-camera.js';

test('a failed gesture effect leaves the camera on and delivers the next frame', async t => {
  const video = { readyState: 2, currentTime: 1, async play() {} };
  let stopped = false;
  const track = { addEventListener() {}, stop() { stopped = true; } };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  let frame;
  const globals = {
    document: { createElement: () => video },
    navigator: { mediaDevices: { getUserMedia: async () => stream } },
    window: { Hands: class {
      setOptions() {}
      onResults(callback) { this.callback = callback; }
      async send() { this.callback({}); }
      async close() {}
    } },
    requestAnimationFrame: callback => { frame = callback; return 1; },
    cancelAnimationFrame() {},
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }
  const camera = new HandCamera();
  let frames = 0;
  const interactionErrors = [];
  const cameraErrors = [];
  await camera.start(() => {
    if (++frames === 1) throw new Error('Clap effect failed');
  }, error => cameraErrors.push(error), error => interactionErrors.push(error));
  frame(50);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(interactionErrors[0].message, 'Clap effect failed');
  assert(camera.active);
  assert(!stopped);
  video.currentTime++;
  frame(100);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(frames, 2);
  assert.deepEqual(cameraErrors, []);
  camera.stop();
  assert(stopped);
});
