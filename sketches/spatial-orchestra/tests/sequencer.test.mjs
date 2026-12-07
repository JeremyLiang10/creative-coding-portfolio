import assert from 'node:assert/strict';
import test from 'node:test';
import { Sequencer } from '../src/sequencer.js';

test('resuming playback replays a scheduled step that was still pending when paused', () => {
  const audio = { time: 10, running: true };
  const clock = new Sequencer(audio);
  clock.setMode('sequencer');
  clock.step = 5;
  audio.time = 10.02;
  clock.update([], null);
  assert.equal(clock.step, 6);
  const position = clock.checkpoint();
  assert.equal(position.step, 5);
  clock.setMode(null);
  audio.time = 12;
  assert.equal(clock.update([], null), null);
  clock.setMode('sequencer', position);
  assert.equal(clock.update([], null), 5 / 16);
  assert(clock.next > 12);
});
