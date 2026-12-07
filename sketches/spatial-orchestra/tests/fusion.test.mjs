import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from '../vendor/three.module.min.js';
import { fusionRecipe } from '../src/fusion-recipes.js';
import { instruments } from '../src/sound-objects.js';
import { createWaveInterference } from '../src/wave-interference.js';

function instrument(type, id, x) {
  return { type, id, instrument: instruments[type], position: new T.Vector3(x, 2, 0), visual: { strikes: 0 } };
}

function stage() {
  const camera = new T.PerspectiveCamera();
  return { scene: new T.Scene(), camera };
}

test('all 15 pairs are order independent and render different silhouettes even while silent', () => {
  const types = Object.keys(instruments);
  const world = stage();
  const effects = createWaveInterference(world, { running: false });
  const shapes = new Set();
  const voices = new Set();
  for (const [i, aType] of types.entries()) {
    assert.equal(fusionRecipe(aType, aType), undefined);
    for (const bType of types.slice(i + 1)) {
      const a = instrument(aType, 1, -.25);
      const b = instrument(bType, 2, .25);
      const recipe = fusionRecipe(aType, bType);
      assert.equal(recipe, fusionRecipe(bType, aType));
      assert.equal(effects.update([a, b], a, 0, .06, true, false), recipe.name);
      const center = world.scene.children[2];
      assert(center.visible);
      shapes.add(center.userData.points.array.join(','));
      voices.add([recipe.wave, recipe.pitch, recipe.tail, recipe.filter].join(','));
      effects.clear();
      assert.equal(world.scene.children.length, 0);
    }
  }
  assert.equal(shapes.size, 15);
  assert.equal(voices.size, 15);
});

test('proximity alone is silent, a single note triggers fusion, and separation releases it', () => {
  const oscillators = [];
  const node = () => ({ connect: destination => destination, disconnect() {} });
  const gain = () => ({ ...node(), gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} } });
  const context = {
    createGain: gain,
    createBiquadFilter: () => ({ ...node(), frequency: {} }),
    createStereoPanner: () => ({ ...node(), pan: {} }),
    createOscillator() {
      const oscillator = { ...node(), frequency: {}, start() {}, stopTimes: [], stop(time) { this.stopTimes.push(time); } };
      oscillators.push(oscillator);
      return oscillator;
    },
  };
  const world = stage();
  const audio = { running: true, time: 1, context, master: node() };
  const effects = createWaveInterference(world, audio);
  const a = instrument('keys', 1, -.25);
  const b = instrument('drum', 2, .25);
  const update = (audible = true) => effects.update([a, b], a, 0, .06, true, audible);
  update();
  assert.equal(oscillators.length, 0);
  a.visual.strikes++;
  update(false);
  assert.equal(oscillators.length, 0);
  a.visual.strikes++;
  update();
  assert.equal(oscillators.length, 1);
  assert.equal(oscillators[0].type, fusionRecipe(a.type, b.type).wave);
  assert(world.scene.children[3].visible);
  b.position.x = 4;
  for (let i = 0; i < 12; i++) update();
  assert.equal(world.scene.children.length, 0);
  assert.equal(oscillators[0].stopTimes.at(-1), audio.time);
});
