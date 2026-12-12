import * as T from '../vendor/three.module.min.js';
import { clamp, pitchFor, TAU } from './spatial.js';
import { createWaveStroke, updateWaveStroke } from './wave-stroke.js';

const decay = { keys: .55, drum: .23, chord: .96, bass: .36, guitar: 1.30, guzheng: 1.4 };
const segments = 72;
export const waveStyles = {
  keys: { color: 0x67c9ff, width: .038, opacity: .82, trail: .40, rings: 2, radius: .46, travel: .96 },
  drum: { color: 0xff8946, width: .076, opacity: 1, trail: .82, rings: 2, radius: .40, travel: 1.2, sides: 4, angle: Math.PI / 4, floor: true },
  bass: { color: 0x56efb4, width: .108, opacity: 1, trail: .57, rings: 3, radius: .50, travel: 1.45, floor: true },
  chord: { color: 0xd1a0ff, width: .054, opacity: .68, trail: .63, rings: 3, radius: .50, travel: .84, sides: 4, angle: Math.PI / 2 },
  guitar: { color: 0xff789b, width: .031, opacity: .94, trail: .47, rings: 2, wave: true },
  guzheng: { color: 0xd4fb68, width: .022, opacity: 1, trail: .78, rings: 3, wave: true, plucked: true },
};

function makeStroke(style, index) {
  const count = style.sides ?? segments;
  const stroke = createWaveStroke(count + 1, { ...style, width: style.width * (index ? .68 : 1) }, !style.wave);
  if (!style.wave) {
    const angleOffset = (style.angle ?? 0) + (index % 2 && style.sides && !style.floor ? Math.PI / 4 : 0);
    const { points } = stroke.userData;
    for (let i = 0; i <= count; i++) {
      const angle = (i % count) / count * TAU + angleOffset;
      points.setXYZ(i, Math.cos(angle), Math.sin(angle), 0);
    }
    updateWaveStroke(stroke);
  }
  return stroke;
}

export function createSoundVisual(type, parent) {
  const style = waveStyles[type];
  const pulses = Array.from({ length: 2 }, () => {
    const group = new T.Group();
    group.visible = false;
    parent.add(group);
    const lines = Array.from({ length: style.rings }, (_, i) => {
      const line = makeStroke(style, i);
      group.add(line);
      return line;
    });
    return { group, lines, age: Infinity };
  });
  return { style, pulses, next: 0, strikes: 0 };
}

export function strikeObject(object, strength, kind, timing, sequenceTick = null) {
  const effect = object.visual;
  effect.strikes++;
  effect.strikeKind = kind;
  effect.sequenceTick = sequenceTick;
  const pulse = effect.pulses[effect.next];
  effect.next = (effect.next + 1) % effect.pulses.length;
  pulse.strength = clamp(strength * object.size ** .35, .15, 1);
  pulse.attack = timing?.attack ?? .012;
  pulse.duration = timing?.duration ?? decay[object.type];
  pulse.age = 0;
  pulse.cycles = 2.1 + (pitchFor(object) - object.instrument.octave * 12 - 48) * .21;
  pulse.plucked = kind === 'pluck' || object.type === 'guitar' || effect.style.plucked;
}

export function clearSoundVisual(object) {
  object.visual.sequenceTick = null;
  for (const pulse of object.visual.pulses) {
    pulse.age = Infinity;
    pulse.group.visible = false;
  }
}

function updateWave(line, pulse, phase, progress, index, style, reduceMotion) {
  const positions = line.userData.points;
  const shift = reduceMotion ? 0 : pulse.age * (pulse.plucked ? 9 : 4.5);
  const amplitude = (.055 + phase * .17) * pulse.strength;
  const width = style.plucked ? 2.15 + progress * .38 : 1.95 + progress * .25;
  const offset = style.plucked ? (.14 + progress * .22) * (index - 1) : (index ? -.085 : .085);
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = (t * pulse.cycles - shift) * TAU + index * 1.25;
    const y = Math.sin(angle) * Math.sin(t * Math.PI) ** 1.2 * amplitude;
    positions.setXYZ(i, (t - .5) * width, y + offset, 0);
  }
  updateWaveStroke(line);
}

export function animateSoundVisual(object, camera, dt, reduceMotion) {
  const { style, pulses } = object.visual;
  let energy = 0;
  for (const pulse of pulses) {
    const { group, lines, age, duration, attack, strength } = pulse;
    if (age >= duration + .20 || age === Infinity) {
      group.visible = false;
      continue;
    }
    const progress = age / (duration + .20);
    const phase = clamp(age / Math.max(.012, attack), .24, 1) * (1 - progress);
    const accent = phase * strength;
    energy = Math.max(energy, accent);
    group.visible = true;
    group.position.copy(object.animated.position);
    if (style.floor) {
      group.position.set(0, -object.position.y + .048, 0);
      group.rotation.set(-Math.PI / 2, 0, 0);
    } else {
      group.quaternion.copy(camera.quaternion);
    }
    for (const [i, line] of lines.entries()) {
      const delay = i * (style.wave ? .026 : .07);
      const travel = clamp((age - delay) / (duration + .20 - delay), 0, 1);
      line.visible = age >= delay;
      const expand = reduceMotion ? .22 : 1 - (1 - travel) ** 1.6;
      const size = style.wave ? object.size : (style.radius + expand * style.travel) * object.size;
      line.scale.setScalar(size);
      const peak = Math.min(1, (.78 + strength * .36) * (1 - travel) ** 1.3);
      line.material.opacity = style.opacity * peak * (i ? style.trail ** i : 1);
      if (style.wave && line.visible) updateWave(line, pulse, phase, expand, i, style, reduceMotion);
    }
    pulse.age += dt;
  }
  return energy;
}
