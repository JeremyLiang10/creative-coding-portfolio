import * as T from '../vendor/three.module.min.js';
import { clamp, pitchFor, RADIUS, TAU } from './spatial.js';
import { waveStyles } from './sound-visuals.js';
import { createWaveStroke, updateWaveStroke } from './wave-stroke.js';
import { fusionRecipe } from './fusion-recipes.js';
import { isSampleInstrument } from './audio-engine.js';

const reach = 2.65;
const fullStrength = .65;
const maxPairs = 3;
const segments = 48;
const driveCurve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(14 * (i / 512 - 1)));

export function findInterferencePairs(objects, focused) {
  const candidates = [];
  for (let i = 0; i < objects.length; i++) {
    for (let j = i + 1; j < objects.length; j++) {
      const a = objects[i];
      const b = objects[j];
      if (a.type === b.type) continue;
      const distance = a.position.distanceTo(b.position);
      if (distance >= reach) continue;
      const recipe = fusionRecipe(a.type, b.type);
      if (!recipe) continue;
      const t = clamp((reach - distance) / (reach - fullStrength), 0, 1);
      candidates.push({ a, b, recipe, strength: t * t * (3 - 2 * t), distance });
    }
  }
  const priority = pair => pair.distance - (pair.a === focused || pair.b === focused ? 1.25 : 0);
  candidates.sort((a, b) => priority(a) - priority(b));
  const paired = new Set();
  const result = [];
  for (const pair of candidates) {
    if (paired.has(pair.a) || paired.has(pair.b)) continue;
    paired.add(pair.a);
    paired.add(pair.b);
    result.push(pair);
    if (result.length === maxPairs) break;
  }
  return result;
}

function createMixer(audio, a, b, recipe, blendLevel) {
  const context = audio.context;
  const product = context.createGain();
  product.channelCount = 1;
  product.channelCountMode = 'explicit';
  product.gain.value = 0;

  // The second instrument drives the gain of the first at audio rate (ring modulation).
  a.connect(product);
  b.connect(product.gain);
  const high = context.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 72;
  const low = context.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 1420;
  low.Q.value = .65;
  const shaper = context.createWaveShaper();
  shaper.curve = driveCurve;
  const volume = context.createGain();
  volume.gain.value = 0;
  const pan = context.createStereoPanner();
  product.connect(high).connect(low).connect(shaper).connect(volume).connect(pan).connect(audio.master);

  return {
    a, b,
    update(strength, x, brightness) {
      const now = audio.time;
      volume.gain.setTargetAtTime(.47 * blendLevel * strength ** 1.45, now, .055);
      pan.pan.setTargetAtTime(clamp(x / RADIUS, -.86, .86), now, .055);
      low.frequency.setTargetAtTime(recipe.filter * (.68 + brightness * .64), now, .08);
    },
    dispose() {
      a.disconnect(product);
      b.disconnect(product.gain);
      for (const node of [product, high, low, shaper, volume, pan]) node.disconnect();
    },
  };
}

function playFusion(audio, pair, source) {
  const { recipe, strength, a, b, voices } = pair;
  if (voices.size >= 4) return;
  const context = audio.context;
  const start = audio.time + .006;
  if (!pair.voiceOutput) {
    pair.voiceOutput = context.createGain();
    pair.voiceOutput.gain.value = pair.blendLevel * strength ** 1.2;
    pair.voiceOutput.connect(audio.master);
  }
  const oscillator = context.createOscillator();
  oscillator.type = recipe.wave;
  const root = pitchFor(source);
  const note = (root < 48 ? root + 12 : root) + recipe.pitch;
  oscillator.frequency.value = 440 * 2 ** ((note - 69) / 12);
  const filter = context.createBiquadFilter();
  filter.frequency.value = recipe.filter;
  const volume = context.createGain();
  const peak = recipe.wave === 'square' ? .064 : .105;
  volume.gain.setValueAtTime(.0001, start);
  volume.gain.exponentialRampToValueAtTime(peak, start + .012);
  volume.gain.exponentialRampToValueAtTime(.0001, start + recipe.tail);
  const pan = context.createStereoPanner();
  pan.pan.value = clamp((a.position.x + b.position.x) / (2 * RADIUS), -.86, .86);
  oscillator.connect(filter).connect(volume).connect(pan).connect(pair.voiceOutput);
  function dispose() {
    oscillator.onended = null;
    for (const node of [oscillator, filter, volume, pan]) node.disconnect();
    voices.delete(stop);
  }
  function stop() {
    oscillator.stop(audio.time);
    dispose();
  }
  voices.add(stop);
  oscillator.onended = dispose;
  oscillator.start(start);
  oscillator.stop(start + recipe.tail + .02);
}

function observeStrike(pair, object, index) {
  const previous = pair.strikes[index];
  pair.strikes[index] = object.visual.strikes;
  return previous !== pair.strikes[index];
}

export function createWaveInterference(stage, audio) {
  const pairs = new Map();
  const midpoint = new T.Vector3();
  const direction = new T.Vector3();
  const normal = new T.Vector3();
  const point = new T.Vector3();
  const axisRight = new T.Vector3();
  const axisUp = new T.Vector3();
  const view = new T.Vector3();

  function disposeMixer(pair) {
    pair.mixer?.dispose();
    pair.mixer = null;
  }

  function remove(key, pair) {
    disposeMixer(pair);
    for (const stop of pair.voices) stop();
    pair.voiceOutput?.disconnect();
    for (const line of pair.lines) {
      line.removeFromParent();
      line.geometry.dispose();
      line.material.dispose();
    }
    pairs.delete(key);
  }

  function draw(pair, now, reduceMotion, dt) {
    const { a, b, strength, lines, recipe } = pair;
    const aEnergy = a.soundEnergy ?? 0;
    const bEnergy = b.soundEnergy ?? 0;
    const overlap = Math.sqrt(aEnergy * bEnergy);
    const wave = reduceMotion ? 0 : now * .003;
    const distance = a.position.distanceTo(b.position);
    const aCycles = 1.4 + (pitchFor(a) % 12) * .095;
    const bCycles = 1.4 + (pitchFor(b) % 12) * .095;
    midpoint.copy(a.position).lerp(b.position, .5);
    direction.copy(b.position).sub(a.position);
    stage.camera.getWorldDirection(view);
    axisRight.set(1, 0, 0).applyQuaternion(stage.camera.quaternion);
    axisUp.set(0, 1, 0).applyQuaternion(stage.camera.quaternion);
    normal.crossVectors(view, direction).normalize();
    if (normal.lengthSq() < .01) normal.copy(axisUp);

    const amplitude = strength * (reduceMotion ? .22 : .40);
    for (let side = 0; side < 2; side++) {
      const line = lines[side];
      const positions = line.userData.points;
      const energy = side ? bEnergy : aEnergy;
      const style = waveStyles[(side ? b : a).type];
      line.visible = strength > .015 && energy > .025;
      line.material.opacity = style.opacity * Math.min(1, strength * (.35 + .85 * energy));
      if (!line.visible) continue;
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        point.copy(side ? b.position : a.position).lerp(midpoint, t);
        const cycles = side ? bCycles : aCycles;
        point.addScaledVector(normal, Math.sin((t * cycles - wave) * TAU) * Math.sin(t * Math.PI) * energy * amplitude);
        positions.setXYZ(i, point.x, point.y, point.z);
      }
      updateWaveStroke(line, view);
    }

    pair.ripple += dt;
    const age = clamp(pair.ripple / .68, 0, 1);
    const pulse = Math.max(aEnergy, bEnergy);
    const sideAngle = TAU / (recipe.sides || 1);
    for (let index = 2; index < lines.length; index++) {
      const line = lines[index];
      const positions = line.userData.points;
      const core = index === 2;
      const size = .37 + .28 * strength + (reduceMotion ? 0 : pulse * .25);
      const radius = size + (core ? 0 : reduceMotion ? .13 : age * .52);
      line.visible = strength > .025 && (core || age < 1);
      line.material.opacity = Math.min(.95, strength * (core ? .72 + pulse * .48 + overlap * .20 : (1 - age) * .79));
      if (!line.visible) continue;
      for (let i = 0; i <= segments; i++) {
        const angle = (i % segments) / segments * TAU;
        const polygon = recipe.sides ? Math.cos(sideAngle / 2) / Math.cos(angle % sideAngle - sideAngle / 2) : 1;
        const petal = 1 - recipe.dent * (.5 - .5 * Math.cos(angle * recipe.lobes));
        const r = radius * polygon * petal;
        const y = Math.sin(recipe.loop ? 2 * angle : angle) * recipe.aspect;
        point.copy(midpoint).addScaledVector(axisRight, Math.cos(angle) * r).addScaledVector(axisUp, y * r);
        positions.setXYZ(i, point.x, point.y, point.z);
      }
      updateWaveStroke(line, view);
    }
    if (!distance) lines[0].visible = lines[1].visible = false;
  }

  return {
    update(objects, focused, now, dt, reduceMotion, audible) {
      for (const pair of pairs.values()) pair.target = 0;
      for (const { a, b, recipe, strength } of findInterferencePairs(objects, focused)) {
        const key = `${a.id}:${b.id}`;
        let pair = pairs.get(key);
        if (!pair) {
          const aStyle = waveStyles[a.type];
          const bStyle = waveStyles[b.type];
          const blend = new T.Color(aStyle.color).lerp(new T.Color(bStyle.color), .5).lerp(new T.Color(0xfff8df), .30);
          const lines = [createWaveStroke(segments + 1, aStyle), createWaveStroke(segments + 1, bStyle),
            createWaveStroke(segments + 1, { color: blend, width: .068 }, true),
            createWaveStroke(segments + 1, { color: blend, width: .026 }, true)];
          // Keep the shared outline readable when its two source meshes overlap it.
          lines[2].material.depthTest = false;
          lines[2].renderOrder = 2;
          stage.scene.add(...lines);
          pair = { a, b, recipe, lines, strength: 0, mixer: null, ripple: Infinity, voiceOutput: null,
            strikes: [a.visual.strikes, b.visual.strikes], voices: new Set(),
            blendLevel: isSampleInstrument(a.type) || isSampleInstrument(b.type) ? .45 : 1 };
          pairs.set(key, pair);
        }
        pair.target = strength;
      }
      let focusedFusion = null;
      for (const [key, pair] of pairs) {
        const { a, b, target } = pair;
        pair.strength += (target - pair.strength) * (1 - Math.exp(-dt * 12));
        if (!target && pair.strength < .008) {
          remove(key, pair);
          continue;
        }
        const aSignal = a.audio?.level;
        const bSignal = b.audio?.level;
        if (pair.mixer && (pair.mixer.a !== aSignal || pair.mixer.b !== bSignal)) disposeMixer(pair);
        if (!pair.mixer && target && audible && audio.running && aSignal && bSignal) {
          pair.mixer = createMixer(audio, aSignal, bSignal, pair.recipe, pair.blendLevel);
        }
        pair.mixer?.update(pair.strength, (a.position.x + b.position.x) / 2,
          clamp((pitchFor(a) + pitchFor(b) - 84) / 60, 0, 1));
        pair.voiceOutput?.gain.setTargetAtTime(pair.blendLevel * pair.strength ** 1.2, audio.time, .055);
        const aPlayed = observeStrike(pair, a, 0);
        const bPlayed = observeStrike(pair, b, 1);
        if ((aPlayed || bPlayed) && target > .06) {
          pair.ripple = 0;
          if (audible && audio.running && pair.strength > .13) playFusion(audio, pair, aPlayed ? a : b);
        }
        draw(pair, now, reduceMotion, dt);
        if (target > .06 && (focused === a || focused === b)) focusedFusion = pair.recipe.name;
      }
      return focusedFusion;
    },
    forget(object) {
      for (const [key, pair] of pairs) {
        if (pair.a === object || pair.b === object) remove(key, pair);
      }
    },
    clear() {
      for (const [key, pair] of pairs) remove(key, pair);
    },
  };
}
