import assert from 'node:assert/strict';
import test from 'node:test';
import { Sequencer } from '../src/sequencer.js';
import { orbitStep, snapToStep, stepAngle, STEPS } from '../src/spatial.js';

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

test('placement near any beat line aligns with the sequencer without changing radius', () => {
  const radius = 3.75;
  for (let step = 0; step < STEPS; step++) {
    for (const delta of [-.05, .05]) {
      const angle = stepAngle(step) + delta;
      const target = snapToStep({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius });
      assert.equal(target.step, step);
      assert.equal(orbitStep({ position: target }), step);
      assert(Math.abs(Math.hypot(target.x, target.z) - radius) < 1e-9);
    }
  }
});

test('objects between beat lines, near the spindle, and beyond the snap distance stay free', () => {
  const at = (angle, radius) => ({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius });
  assert.equal(snapToStep(at(stepAngle(.5), 2.5)), null);
  assert.equal(snapToStep(at(0, .40)), null);
  assert.equal(snapToStep(at(.09, 5.25)), null);
});
