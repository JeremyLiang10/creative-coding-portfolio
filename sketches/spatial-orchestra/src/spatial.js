import * as T from '../vendor/three.module.min.js';

export const TAU = Math.PI * 2;
export const VOLUME_KNOB_SWEEP = TAU * .75;
export const STEPS = 16;
export const GUIDE_INNER_RADIUS = .75;
export const RADIUS = 5.35;
export const MAX_OBJECTS = 24;
export const MIN_HEIGHT = .52;
export const MAX_HEIGHT = 4.4;
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const connectDistance = 3.35;
const scale = [48, 50, 52, 55, 57, 60, 62, 64];
const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export function orbitStep(object) {
  const { x, z } = object.position;
  return (Math.round(Math.atan2(z, x) / TAU * STEPS) + STEPS) % STEPS;
}

export function stepAngle(step) {
  return step / STEPS * TAU;
}

export function snapToStep(position) {
  const { x, z } = position;
  const radius = Math.hypot(x, z);
  if (radius < GUIDE_INNER_RADIUS) return null;
  const step = orbitStep({ position });
  const angle = stepAngle(step);
  const snapX = Math.cos(angle) * radius;
  const snapZ = Math.sin(angle) * radius;
  // Keep a free-placement gap between adjacent guides, even near the center.
  const reach = Math.min(.27, radius * .12);
  if (Math.hypot(snapX - x, snapZ - z) > reach) return null;
  return { step, x: snapX, z: snapZ };
}

export function pitchFor(object) {
  const height = (object.position.y - MIN_HEIGHT) / (MAX_HEIGHT - MIN_HEIGHT);
  return scale[clamp(Math.round(height * (scale.length - 1)), 0, scale.length - 1)]
    + object.instrument.octave * 12;
}

export function noteName(midi) {
  return names[midi % 12] + (Math.floor(midi / 12) - 1);
}

export function createRelationships(scene) {
  const capacity = MAX_OBJECTS * (MAX_OBJECTS - 1);
  const coordinates = new Float32Array(capacity * 3);
  const colors = new Float32Array(capacity * 3);
  const geometry = new T.BufferGeometry();
  const positions = new T.BufferAttribute(coordinates, 3).setUsage(T.DynamicDrawUsage);
  const tint = new T.BufferAttribute(colors, 3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('color', tint);
  const lines = new T.LineSegments(geometry, new T.LineBasicMaterial({
    vertexColors: true, blending: T.AdditiveBlending, transparent: true, opacity: .82, depthWrite: false,
  }));
  lines.frustumCulled = false;
  scene.add(lines);

  return function updateRelationships(objects, dt) {
    let count = 0;
    for (const object of objects) {
      object.proximity = 0;
      object.motion *= Math.exp(-dt * 5);
    }
    for (let i = 0; i < objects.length; i++) {
      const a = objects[i];
      for (let j = i + 1; j < objects.length; j++) {
        const b = objects[j];
        const strength = Math.max(0, 1 - a.position.distanceTo(b.position) / connectDistance);
        if (!strength) continue;
        a.proximity = Math.max(a.proximity, strength);
        b.proximity = Math.max(b.proximity, strength);
        for (const object of [a, b]) {
          object.position.toArray(coordinates, count * 3);
          const { r, g, b } = object.color;
          const light = strength * .8;
          colors.set([r * light, g * light, b * light], count * 3);
          count++;
        }
      }
    }
    geometry.setDrawRange(0, count);
    positions.needsUpdate = tint.needsUpdate = true;
  };
}
