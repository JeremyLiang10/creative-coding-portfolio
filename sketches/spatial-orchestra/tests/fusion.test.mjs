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
      const note = effects.update([a, b], a, 0, .06, true, false);
      assert.equal(note.other, b.instrument.name);
      assert(note.effect.startsWith(recipe.name));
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

function fakeAudio() {
  const oscillators = [];
  const gains = [];
  const node = () => ({ connect: destination => destination, disconnect() {} });
  const gain = () => {
    const events = [];
    const gainNode = { ...node(), events, gain: {
      setValueAtTime(value, time) { events.push({ value, time }); },
      linearRampToValueAtTime(value, time) { events.push({ value, time }); },
      exponentialRampToValueAtTime(value, time) { events.push({ value, time }); },
      setTargetAtTime(value, time) { events.push({ value, time }); },
    } };
    gains.push(gainNode);
    return gainNode;
  };
  const context = {
    createGain: gain,
    createBiquadFilter: () => ({ ...node(), frequency: {} }),
    createStereoPanner: () => ({ ...node(), pan: {} }),
    createOscillator() {
      const oscillator = { ...node(), frequency: {}, start(time) { this.startTime = time; },
        stopTimes: [], stop(time) { this.stopTimes.push(time); } };
      oscillators.push(oscillator);
      return oscillator;
    },
  };
  const audio = { running: true, time: 1, context, master: node() };
  return { audio, oscillators, gains };
}

test('proximity alone is silent, a single note triggers fusion, and separation releases it', () => {
  const { audio, oscillators, gains } = fakeAudio();
  const world = stage();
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
  assert(oscillators[0].startTime > audio.time + .045);
  const [output, envelope] = gains;
  const peak = Math.max(...envelope.events.map(event => event.value));
  assert(output.gain.value * peak > .13);
  assert(envelope.events[2].value > peak * .4);
  assert(world.scene.children[3].visible);
  b.position.x = 4;
  for (let i = 0; i < 12; i++) update();
  assert.equal(world.scene.children.length, 0);
  assert.equal(oscillators[0].stopTimes.at(-1), audio.time);
});

test('previewing a single sound does not start a pair voice or wave', () => {
  const { audio, oscillators } = fakeAudio();
  const world = stage();
  const effects = createWaveInterference(world, audio);
  const a = instrument('keys', 1, -.25);
  const b = instrument('drum', 2, .25);
  effects.update([a, b], a, 0, .06, true, true);
  a.visual.strikes++;
  a.visual.strikeKind = 'preview';
  a.soundEnergy = 1;
  effects.update([a, b], a, 0, .06, true, true);
  assert.equal(oscillators.length, 0);
  assert(!world.scene.children[0].visible);
  assert(!world.scene.children[3].visible);
});

function sequencePair(stepA, stepB) {
  const { audio, oscillators } = fakeAudio();
  const world = stage();
  const effects = createWaveInterference(world, audio);
  const at = (type, id, step) => {
    const object = instrument(type, id, 0);
    const angle = step * Math.PI / 8;
    object.position.set(Math.cos(angle), 2, Math.sin(angle));
    return object;
  };
  const a = at('guzheng', 1, stepA);
  const b = at('guitar', 2, stepB);
  const update = (dragging = null) => effects.update([a, b], a, 0, .06, false, true,
    { timeline: true, sequencing: true, interval: .15, dragging });
  const strike = (object, tick) => {
    object.visual.strikes++;
    object.visual.sequenceTick = tick;
    return update();
  };
  update();
  return { a, b, update, strike, oscillators, world };
}

test('same step fuses once after both scheduled notes arrive', () => {
  const { a, b, strike, oscillators, world } = sequencePair(4, 4);
  assert.match(strike(a, 4).timing, /Same step/);
  assert.equal(oscillators.length, 0);
  strike(b, 4);
  assert.equal(oscillators.length, 1);
  assert(world.scene.children[3].visible);
  strike(a, 20);
  assert.equal(oscillators.length, 1);
});

test('neighboring steps send a wave and fuse only on the response, including across the loop boundary', () => {
  const { a, b, strike, oscillators, world } = sequencePair(0, 14);
  const description = strike(b, 14);
  assert.equal(description.timing, 'Guitar sends a wave. Guzheng answers 2 steps later.');
  assert.equal(description.effect, 'Double Loop creates two loops and a lingering, soft tone.');
  assert.equal(oscillators.length, 0);
  assert(world.scene.children[1].visible);
  strike(a, 16);
  assert.equal(oscillators.length, 1);
  assert(world.scene.children[0].visible);
});

test('distant steps and interrupted calls keep the individual notes separate', () => {
  const distant = sequencePair(0, 5);
  const description = distant.strike(distant.a, 0);
  assert.match(description.timing, /each plays on its own/);
  assert.equal(description.effect, null);
  distant.strike(distant.b, 5);
  assert.equal(distant.oscillators.length, 0);
  const nearby = sequencePair(0, 1);
  nearby.strike(nearby.a, 0);
  nearby.strike(nearby.b, 17);
  assert.equal(nearby.oscillators.length, 0, 'no reply to a note from a previous lap');
  nearby.strike(nearby.a, 32);
  nearby.update(nearby.b);
  nearby.strike(nearby.b, 33);
  assert.equal(nearby.oscillators.length, 0, 'dragging breaks an active call');
});
