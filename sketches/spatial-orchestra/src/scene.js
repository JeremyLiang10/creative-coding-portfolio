import * as T from '../vendor/three.module.min.js';
import { GUIDE_INNER_RADIUS, STEPS, TAU, clamp, stepAngle } from './spatial.js';
import { createGramophone } from './gramophone.js';

// The original stage, guide rings, camera controls and rotating beam.
export function createStage(stage) {
  const RMIN = 1.15,
    RMAX = 5.25,
    RINGS = 8;
  const scene = new T.Scene();
  scene.background = new T.Color(0x080e14);
  scene.fog = new T.FogExp2(0x080e14, 0.024);
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  stage.appendChild(renderer.domElement);
  const camera = new T.PerspectiveCamera(
    44,
    innerWidth / innerHeight,
    0.1,
    120,
  );
  let az = 0.38,
    el = 0.61,
    dist = 22.5,
    targetAz = az,
    targetEl = el,
    targetDist = dist;
  const target = new T.Vector3(.38, -1.10, 0);
  const targetCenter = target.clone();
  const updateCamera = () => {
    az += (targetAz - az) * 0.12;
    el += (targetEl - el) * 0.12;
    dist += (targetDist - dist) * 0.12;
    target.lerp(targetCenter, .12);
    const radius = dist * Math.max(1, 0.98 / camera.aspect);
    camera.position
      .setFromSphericalCoords(radius, Math.PI / 2 - el, az)
      .add(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  };
  updateCamera();
  scene.add(new T.HemisphereLight(0xd5f3ff, 0x283441, 2.1));
  const light = new T.DirectionalLight(0xcbe5ff, 3);
  light.position.set(-4, 10, 5);
  scene.add(light);
  const rim = new T.DirectionalLight(0x82b9ff, 1.5);
  rim.position.set(6, 3, -7);
  scene.add(rim);
  const gramophone = createGramophone(scene);
  const grid = new T.Group();
  scene.add(grid);
  const line = (pts, color, opacity = 1) => {
    const g = new T.BufferGeometry().setFromPoints(pts);
    return new T.Line(
      g,
      new T.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      }),
    );
  };
  function circle(r, y, color, opacity) {
    const p = [];
    for (let i = 0; i <= 160; i++) {
      let a = (i / 160) * TAU;
      p.push(new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    return line(p, color, opacity);
  }
  for (let i = 0; i < RINGS; i++) {
    let r = RMIN + (i * (RMAX - RMIN)) / (RINGS - 1);
    grid.add(circle(r, 0.015, 0x527183, i % 2 ? 0.24 : 0.38));
  }
  grid.add(circle(5.65, 0.02, 0xa3bac7, 0.44));
  grid.add(circle(0.72, 0.02, 0x7ba1b1, 0.45));
  const beatColors = [0x2459a0, 0x854698, 0x157a72, 0xa24f33];
  const stepGuides = Array.from({ length: STEPS }, (_, step) => {
    const group = new T.Group();
    group.name = `Beat guide ${step + 1}`;
    group.rotation.y = -stepAngle(step);
    const downbeat = step % 4 === 0;
    const color = beatColors[Math.floor(step / 4)];
    const guide = line([
      new T.Vector3(GUIDE_INNER_RADIUS, .023, 0),
      new T.Vector3(5.65, .023, 0),
    ], color, downbeat ? .47 : .26);
    const tick = new T.Mesh(
      new T.BoxGeometry(downbeat ? .44 : .27, .01, downbeat ? .13 : .10),
      new T.MeshBasicMaterial({ color, toneMapped: false }),
    );
    tick.position.set(5.43, .031, 0);
    const end = 5.65;
    const highlight = new T.Mesh(
      new T.BoxGeometry(end - GUIDE_INNER_RADIUS, .01, .075),
      new T.MeshBasicMaterial({ color, opacity: .8, transparent: true, toneMapped: false, depthWrite: false }),
    );
    highlight.position.set((end + GUIDE_INNER_RADIUS) / 2, .04, 0);
    highlight.name = 'Snap preview';
    highlight.visible = false;
    group.add(guide, tick, highlight);
    grid.add(group);
    return highlight;
  });
  let highlightedStep = null;
  // Soft glow texture used on the center and instrument halos.
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 128;
  glowCanvas.height = 128;
  const ctx = glowCanvas.getContext('2d'),
    grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,.8)');
  grad.addColorStop(0.2, 'rgba(255,255,255,.42)');
  grad.addColorStop(0.5, 'rgba(255,255,255,.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new T.CanvasTexture(glowCanvas);
  function glow(color, size) {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: tex,
        color,
        transparent: true,
        opacity: 0.6,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    );
    s.scale.set(size, size, 1);
    return s;
  }
  const coreGlow = glow(0xf0c597, 1.5);
  coreGlow.material.opacity = .2;
  coreGlow.position.set(0, .20, 0);
  scene.add(coreGlow);
  const stars = [];
  let seed = 37;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 1400; i++) {
    let a = rand() * TAU,
      r = 8 + rand() * 29;
    stars.push(Math.cos(a) * r, (rand() - 0.5) * 20, Math.sin(a) * r);
  }
  const sg = new T.BufferGeometry();
  sg.setAttribute('position', new T.Float32BufferAttribute(stars, 3));
  scene.add(
    new T.Points(
      sg,
      new T.PointsMaterial({
        color: 0x92aeba,
        size: 0.035,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    ),
  );
  const sweep = new T.Group();
  scene.add(sweep);
  sweep.add(
    line(
      [new T.Vector3(0.5, 0.09, 0), new T.Vector3(5.65, 0.09, 0)],
      0xc4f0e9,
      0.95,
    ),
  );
  const beam = new T.Mesh(
    new T.CircleGeometry(5.62, 48, -0.12, 0.12),
    new T.MeshBasicMaterial({
      color: 0x8ce6d9,
      transparent: true,
      opacity: 0.075,
      side: T.DoubleSide,
      depthWrite: false,
    }),
  );
  beam.rotation.x = Math.PI / 2;
  beam.position.y = 0.045;
  sweep.add(beam);
  const sweepTip = new T.Mesh(
    new T.SphereGeometry(0.075, 12, 12),
    new T.MeshBasicMaterial({ color: 0xc5fff1 }),
  );
  sweepTip.position.set(5.65, 0.08, 0);
  sweep.add(sweepTip);

  const clapGeometry = new T.RingGeometry(.967, 1, 90).rotateX(-Math.PI / 2);
  const clapRings = [0xffdd99, 0xff985f].map(color => {
    const ring = new T.Mesh(clapGeometry, new T.MeshBasicMaterial({
      color, transparent: true, depthWrite: false, toneMapped: false,
    }));
    ring.position.y = .16;
    ring.visible = false;
    scene.add(ring);
    return ring;
  });
  let clapAge = Infinity;
  let clapStrength = 0;

  let view = 'orbit';
  let viewLocked = false;
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  }
  window.addEventListener('resize', resize);
  return {
    scene,
    camera,
    canvas: renderer.domElement,
    circle,
    glow,
    line,
    orbit(dx, dy) {
      targetAz -= dx * 0.007;
      targetEl = clamp(targetEl + dy * 0.007, 0.22, 1.565);
    },
    zoom(delta) {
      targetDist = clamp(targetDist + delta * 0.012, 9, 28);
    },
    toggleView(next) {
      view = view === next ? 'orbit' : next;
      const framing = {
        orbit: { elevation: .61, azimuth: .38, distance: 22.5, center: [.38, -1.10, 0] },
        top: { elevation: 1.565, azimuth: 0, distance: 21.8, center: [.38, -1.10, 0] },
        first: { elevation: .30, azimuth: -.11, distance: 17.9, center: [.27, 1.05, -.1] },
      }[view];
      targetEl = framing.elevation;
      targetAz = framing.azimuth;
      targetDist = framing.distance;
      targetCenter.set(...framing.center);
      return view;
    },
    lockView(locked) { viewLocked = locked; },
    clap(strength) {
      clapAge = 0;
      clapStrength = strength;
    },
    setGuides(visible) {
      grid.visible = visible;
    },
    highlightStep(step) {
      if (highlightedStep === step) return;
      if (highlightedStep !== null) stepGuides[highlightedStep].visible = false;
      if (step !== null) stepGuides[step].visible = true;
      highlightedStep = step;
    },
    render(dt, phase, spinning, reduceMotion = false) {
      sweep.visible = phase !== null;
      if (sweep.visible) sweep.rotation.y = -phase * TAU;
      if (spinning) gramophone.spin(dt);
      coreGlow.material.opacity =
        0.20 + (sweep.visible ? 0.10 * Math.sin(phase * TAU * 4) : 0);
      clapAge += dt;
      for (const [i, ring] of clapRings.entries()) {
        const progress = (clapAge - i * .09) / .85;
        ring.visible = progress >= 0 && progress < 1;
        if (!ring.visible) continue;
        ring.scale.setScalar(reduceMotion ? 1.7 + i * .6 : .5 + (1 - (1 - progress) ** 1.45) * 4.9);
        ring.material.opacity = (1 - progress) ** 1.4 * clapStrength * (i ? .68 : 1);
      }
      if (!viewLocked) updateCamera();
      renderer.render(scene, camera);
    },
  };
}
