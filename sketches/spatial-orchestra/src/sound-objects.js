import * as T from '../vendor/three.module.min.js';
import { MIN_HEIGHT, TAU } from './spatial.js';
import { createInstrumentModel } from './instrument-models.js';
import { animateSoundVisual, createSoundVisual } from './sound-visuals.js';

export const instruments = {
  keys: { name: 'Sphere', sound: 'Melody', description: 'A bright synth note for the melody.', color: 0x74b9ff, octave: 1, filter: 2600, level: .86, steps: [0, 3, 8, 12] },
  bass: { name: 'Triangle', sound: 'Bass', description: 'A low synth note for the bass line.', color: 0x76e1c3, octave: -1, filter: 630, level: 1, steps: [0, 6, 8, 14] },
  chord: { name: 'Crystal', sound: 'Harmony', description: 'A sustained chord that adds harmony.', color: 0xc8a5ff, octave: 0, filter: 1450, level: .72, steps: [0, 8] },
  drum: { name: 'Cube', sound: 'Percussion', description: 'A short drum hit that marks the rhythm.', color: 0xffb970, octave: -1, filter: 5100, level: .93, steps: [0, 4, 8, 12] },
  guitar: { name: 'Guitar', sound: 'Acoustic strings', description: 'An acoustic guitar string that rings after a pluck.', color: 0xf8a58d, octave: 0, filter: 5700, level: .94, steps: [2, 10] },
  guzheng: { name: 'Guzheng', sound: 'Plucked strings', description: 'A bright plucked string from a Chinese zither.', color: 0xe9cb88, octave: 0, filter: 6250, level: .89, steps: [1, 5, 11] },
};

// Saturated tints retain contrast through the laser's translucent edges.
const guideColors = {
  keys: 0x258fee,
  bass: 0x04ad85,
  chord: 0x9955f2,
  drum: 0xeb661e,
  guitar: 0xed4c79,
  guzheng: 0xb18714,
};
const guideHeight = .034;
const ringRadius = .50;
const ringFeather = .085;

function laserGuide(color, surfaceColor, ring = false) {
  const geometry = ring
    ? new T.RingGeometry(ringRadius - ringFeather, ringRadius + ringFeather, 64).rotateX(-Math.PI / 2)
    : new T.CylinderGeometry(.068, .068, 1, 16, 1, true);
  const material = new T.ShaderMaterial({
    defines: ring ? { GROUND_RING: 1 } : {},
    uniforms: {
      tint: { value: new T.Color(color) },
      coreTint: { value: new T.Color(color).lerp(surfaceColor, .4) },
      intensity: { value: .84 },
      ringRadius: { value: ringRadius },
      ringFeather: { value: ringFeather },
    },
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec3 localPoint, viewPoint, viewNormal;
      varying vec3 beamAxis;
      void main() {
        localPoint = position;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        viewPoint = view.xyz;
        viewNormal = normalMatrix * normal;
        beamAxis = normalize(modelViewMatrix[1].xyz);
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: `
      uniform vec3 tint, coreTint;
      uniform float intensity, ringRadius, ringFeather;
      varying vec3 localPoint, viewPoint, viewNormal;
      varying vec3 beamAxis;
      void main() {
        #ifdef GROUND_RING
          float across = abs(length(localPoint.xz) - ringRadius) / ringFeather;
          float along = 1.0;
        #else
          vec3 crossView = -viewPoint + beamAxis * dot(viewPoint, beamAxis);
          float facing = clamp(dot(normalize(viewNormal), crossView) / max(length(crossView), 0.001), 0.0, 1.0);
          float across = sqrt(max(0.0, 1.0 - facing * facing));
          float along = mix(1.0, 0.58, smoothstep(0.08, 0.5, localPoint.y));
        #endif
        float core = exp(-17.0 * across * across);
        float feather = 1.0 - smoothstep(0.0, 1.0, across);
        float alpha = intensity * along * (0.62 * core + 0.22 * feather);
        gl_FragColor = vec4(mix(tint, coreTint, core * 0.55), alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  return new T.Mesh(geometry, material);
}

export function createSoundObject(stage, id, type, x, y, z) {
  const instrument = { ...instruments[type] };
  const color = new T.Color(instrument.color);
  const group = new T.Group();
  const animated = new T.Group();
  group.add(animated);
  const { mesh, edges } = createInstrumentModel(stage, type, color);

  const outline = new T.Mesh(mesh.geometry, new T.MeshBasicMaterial({
    color: 0xd9fff4, side: T.BackSide, transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
  }));
  outline.visible = false;
  mesh.add(outline);
  const halo = stage.glow(color, 2);
  animated.add(mesh, halo);

  const ring = laserGuide(guideColors[type], color, true);
  const stem = laserGuide(guideColors[type], color);
  group.add(ring, stem);
  const visual = createSoundVisual(type, group);
  const object = {
    id, type, instrument, color, group, animated, mesh, ring, stem, halo, visual, edges, outline,
    position: group.position.set(x, y, z),
    size: 1, rotation: type === 'bass' ? .25 : .4,
    motion: 0, proximity: 0, focusLevel: 0, contactTime: 0,
    spring: new T.Vector3(), springVelocity: new T.Vector3(), audio: null,
  };
  mesh.userData.soundObject = object;
  stage.scene.add(group);
  return object;
}

export function moveObject(object, x, y, z, dt) {
  const displacement = Math.hypot(x - object.position.x, y - object.position.y, z - object.position.z);
  object.motion = Math.max(object.motion, Math.min(1, displacement / Math.max(.016, dt) / 13));
  object.position.set(x, Math.max(MIN_HEIGHT, y), z);
}

const edgeHighlight = new T.Color(0x8dfff1);
const edgeDefault = new T.Color(0xf1fbff);

export function animateObject(object, dt, now, camera, selected, hovered, reduceMotion, held = false) {
  const { animated, mesh, ring, stem, halo, edges, outline, spring, springVelocity, size, position } = object;
  // Substeps keep the damped spring stable when the frame rate drops.
  for (let remaining = dt; remaining > 0;) {
    const step = Math.min(remaining, 1 / 120);
    springVelocity.addScaledVector(spring, -160 * step).multiplyScalar(Math.exp(-9 * step));
    spring.addScaledVector(springVelocity, step);
    remaining -= step;
  }

  animated.position.copy(spring).multiplyScalar(reduceMotion ? .25 : 1);
  animated.position.y += reduceMotion ? 0 : .05 * Math.sin(now * .0017 + object.id * 1.9);
  const energy = object.soundEnergy = animateSoundVisual(object, camera, dt, reduceMotion);
  animated.scale.setScalar(size * (1 + energy * (reduceMotion ? 0 : .14)));
  mesh.rotation.set(.18, object.rotation + (reduceMotion ? 0 : .15 * Math.sin(now * .00067 + object.id)), 0);
  object.contactTime = Math.max(0, object.contactTime - dt);
  const touching = hovered || object.contactTime > 0;
  let target = touching ? .64 : 0;
  if (selected) target = .84;
  if (held) target = 1;
  object.focusLevel += (target - object.focusLevel) * (reduceMotion ? 1 : 1 - Math.exp(-dt * 24));
  const level = object.focusLevel;
  outline.visible = level > .015;
  outline.scale.setScalar(1 + level * .105);
  outline.material.opacity = level * .95;
  outline.material.color.copy(object.color).lerp(edgeHighlight, Math.min(1, level * 1.3));
  if (held) outline.material.color.lerp(edgeDefault, .38);
  edges.material.color.copy(edgeDefault).lerp(edgeHighlight, Math.min(1, level * 1.3));
  edges.material.opacity = (object.type === 'keys' ? .03 : .23) + level * .26 + energy * .24;
  mesh.material.emissiveIntensity = .18 + energy * 1.9;
  halo.material.opacity = .19 + energy * .56;
  const floor = guideHeight - position.y;
  ring.position.y = floor;
  ring.scale.setScalar(size);
  const length = Math.max(.14, position.y - guideHeight - .31 * size);
  stem.position.y = floor + length / 2;
  stem.scale.y = length;
  ring.material.uniforms.intensity.value = stem.material.uniforms.intensity.value = .84 + .16 * level;

}

export function disposeObject(object) {
  object.group.removeFromParent();
  object.group.traverse(node => {
    if (node !== object.outline) node.geometry?.dispose();
    node.material?.dispose();
  });
}

export const originalArrangement = [
  ['keys', 3.5, 1, 2.25], ['keys', 4.66, 5, 1.8], ['keys', 2.91, 11, 2.9],
  ['bass', 1.15, 0, .85], ['bass', 2.32, 8, 1.15],
  ['chord', 3.5, 4, 2.9], ['chord', 4.08, 12, 1.75],
  ['drum', 1.73, 0, 1.65], ['drum', 4.66, 6, .9], ['drum', 3.5, 10, 1.05],
].map(([type, radius, step, y]) => [type, Math.cos(step / 16 * TAU) * radius, y, Math.sin(step / 16 * TAU) * radius]);
