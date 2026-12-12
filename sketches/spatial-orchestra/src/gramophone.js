import * as T from '../vendor/three.module.min.js';
import { TAU, VOLUME_KNOB_SWEEP } from './spatial.js';

const recordRadius = 5.71;

function roundedRect(width, depth, radius) {
  const x = width / 2;
  const z = depth / 2;
  const shape = new T.Shape();
  shape.moveTo(-x + radius, -z);
  shape.lineTo(x - radius, -z);
  shape.quadraticCurveTo(x, -z, x, -z + radius);
  shape.lineTo(x, z - radius);
  shape.quadraticCurveTo(x, z, x - radius, z);
  shape.lineTo(-x + radius, z);
  shape.quadraticCurveTo(-x, z, -x, z - radius);
  shape.lineTo(-x, -z + radius);
  shape.quadraticCurveTo(-x, -z, -x + radius, -z);
  return shape;
}

function canvasTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'));
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function recordTexture() {
  return canvasTexture(1024, 1024, ctx => {
    ctx.translate(512, 512);
    const gloss = ctx.createConicGradient(.38, 0, 0);
    for (const [at, color] of [[0, '#101218'], [.18, '#303640'], [.3, '#20252d'], [.49, '#101218'], [.7, '#282d36'], [.81, '#1a1e26'], [1, '#101218']]) {
      gloss.addColorStop(at, color);
    }
    ctx.fillStyle = gloss;
    ctx.fillRect(-512, -512, 1024, 1024);
    const circle = radius => {
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
    };
    for (let r = 148; r < 507; r += 2.7) {
      ctx.strokeStyle = r % 8 < 3 ? '#00000064' : '#a6b4c838';
      ctx.lineWidth = .8;
      circle(r);
      ctx.stroke();
    }
    for (const r of [181, 269, 372, 479, 505]) {
      ctx.strokeStyle = '#a6b4c84a';
      ctx.lineWidth = 1.5;
      circle(r);
      ctx.stroke();
    }
    // Canvas angle zero maps to step one. The brightest end marks the current beat.
    const highlightSweep = .72;
    const highlight = ctx.createConicGradient(-highlightSweep, 0, 0);
    highlight.addColorStop(0, '#8198b128');
    highlight.addColorStop(highlightSweep / TAU, '#f2f8ff');
    highlight.addColorStop(1, '#f2f8ff');
    ctx.strokeStyle = highlight;
    ctx.lineCap = 'round';
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.arc(0, 0, 480, -highlightSweep, 0);
    ctx.stroke();
    ctx.fillStyle = '#a56739';
    circle(164);
    ctx.fill();
    ctx.lineWidth = 1.3;
    for (const r of [157, 160, 45]) {
      ctx.strokeStyle = '#76412362';
      circle(r);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.strokeStyle = '#f4d7a0';
    ctx.lineWidth = 9;
    ctx.arc(0, 0, 125, .18, .83);
    ctx.stroke();
  });
}

function woodTexture() {
  const texture = canvasTexture(1024, 768, ctx => {
    const shade = ctx.createLinearGradient(0, 0, 0, 768);
    for (const [at, color] of [[0, '#50352a'], [.19, '#785742'], [.42, '#604031'], [.65, '#84634d'], [1, '#52372b']]) {
      shade.addColorStop(at, color);
    }
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 1024, 768);
    let seed = 32571;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 700; i++) {
      const y = random() * 820 - 25;
      const start = random() * 1150 - 130;
      const length = 75 + random() * 1050;
      const bend = Math.sin(y * .022) * 13 + Math.cos(y * .006) * 26;
      ctx.beginPath();
      ctx.moveTo(start, y);
      ctx.bezierCurveTo(start + length * .27, y + bend, start + length * .68, y - bend * .52, start + length, y + length * .034);
      ctx.lineWidth = .45 + random() ** 3 * 4;
      ctx.strokeStyle = random() < .62 ? '#29160f59' : '#c39c7638';
      ctx.stroke();
    }
  });
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(1 / 14.15, 1 / 12.45);
  texture.offset.set(.5, .5);
  return texture;
}

export function createGramophone(scene) {
  const base = new T.Group();
  base.name = 'Walnut turntable';
  scene.add(base);
  const material = (color, roughness, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });
  const woodMap = woodTexture();
  const walnut = new T.MeshStandardMaterial({ color: 0xe1c0a5, map: woodMap, roughness: .61 });
  const darkWood = material(0x35241e, .6);
  const rubber = material(0x242021, .72);
  const brass = material(0xbb8040, .31, .38);
  const brassLight = material(0xf1ce88, .27, .35);
  const goldShadow = material(0x8e5d32, .35, .32);
  const ivory = material(0xe4d3ad, .43);
  const vinyl = material(0x15181e, .34);

  function mesh(geometry, surface, x, y, z, parent = base) {
    const part = new T.Mesh(geometry, surface);
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  }

  function slab(width, depth, radius, height, bottom, bevel, surface) {
    const geometry = new T.ExtrudeGeometry(roundedRect(width, depth, radius), {
      depth: height, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel * .55,
      bevelSegments: 3, curveSegments: 14,
    });
    geometry.rotateX(-Math.PI / 2);
    return mesh(geometry, surface, .92, bottom, 0);
  }

  const cylinder = (radius, height, surface, x, y, z, parent, sides = 64) =>
    mesh(new T.CylinderGeometry(radius, radius, height, sides), surface, x, y, z, parent);

  // Build the gold shell behind the inset wood cap, leaving the polished rim exposed.
  slab(14.01, 12.31, .80, .16, -.87, .07, darkWood);
  slab(14.16, 12.46, .84, .42, -.70, .065, brass);
  slab(14.17, 12.47, .84, .044, -.30, .039, brassLight);
  slab(13.82, 12.12, .77, .060, -.263, .058, darkWood);
  slab(13.70, 12.00, .72, .14, -.314, .065, [walnut, darkWood]);
  for (const x of [-5.36, 7.20]) {
    for (const z of [-5.40, 5.40]) cylinder(.31, .18, rubber, x, -.96, z, base, 24);
  }

  const record = new T.Group();
  record.name = 'Black vinyl record';
  base.add(record);
  cylinder(5.79, .125, rubber, 0, -.134, 0, base, 144);
  cylinder(5.75, .061, brass, 0, -.085, 0, base, 144);
  cylinder(recordRadius, .060, vinyl, 0, -.041, 0, record, 144);
  const face = mesh(new T.CircleGeometry(recordRadius, 144), new T.MeshStandardMaterial({
    map: recordTexture(), roughness: .35, metalness: .035,
  }), 0, -.009, 0, record);
  face.rotation.x = -Math.PI / 2;
  cylinder(.084, .136, brass, 0, .064, 0);
  mesh(new T.SphereGeometry(.085, 24, 12), brassLight, 0, .132, 0).scale.y = .4;

  // The tonearm, stylus and counterweight stay clear of the instrument layer.
  const pivotX = 6.62;
  const pivotZ = -2.25;
  cylinder(.76, .055, rubber, pivotX, -.122, pivotZ);
  const pivotBase = cylinder(.72, .12, brass, pivotX, -.055, pivotZ);
  cylinder(.48, .19, goldShadow, pivotX, .082, pivotZ);
  cylinder(.36, .22, brass, pivotX, .245, pivotZ);
  const pivotCap = cylinder(.35, .06, brassLight, pivotX, .38, pivotZ);
  const arm = new T.Group();
  arm.name = 'Hinged tonearm';
  arm.position.set(pivotX, .28, pivotZ);
  base.add(arm);
  const path = new T.CatmullRomCurve3([
    new T.Vector3(7.13, .27, -3.46), new T.Vector3(pivotX, .30, pivotZ),
    new T.Vector3(5.86, .29, -.48), new T.Vector3(4.67, .23, 1.67),
    new T.Vector3(3.86, .17, 2.51), new T.Vector3(3.12, .13, 2.85),
  ]);
  const tube = mesh(new T.TubeGeometry(path, 52, .066, 12), brassLight, 0, 0, 0);
  const counterweight = cylinder(.235, .47, brass, 7.12, .271, -3.45);
  counterweight.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(.38, 0, -.92).normalize());
  const weightCap = cylinder(.225, .035, brassLight, 7.21, .271, -3.67);
  weightCap.quaternion.copy(counterweight.quaternion);
  const cartridge = mesh(new T.BoxGeometry(.60, .093, .29), ivory, 2.92, .117, 2.94);
  cartridge.rotation.y = .43;
  const cartridgeBase = mesh(new T.BoxGeometry(.38, .040, .245), darkWood, 2.84, .057, 2.976);
  cartridgeBase.rotation.y = .43;
  const stylus = cylinder(.025, .062, brassLight, 2.75, .032, 2.99, base, 12);
  const screws = [2.85, 3.025].map(z => cylinder(.046, .014, goldShadow, 2.85, .169, z, base, 20));
  const movingParts = [tube, counterweight, weightCap, cartridge, cartridgeBase, stylus, ...screws];
  for (const part of movingParts) arm.attach(part);
  const tonearmTargets = [pivotBase, pivotCap, ...movingParts];
  for (const part of tonearmTargets) part.userData.deckControl = 'tonearm';
  const liftAxis = new T.Vector3(pivotZ - 2.94, 0, 2.92 - pivotX).normalize();
  const raisedAngle = .12;
  let armAngle = raisedAngle;
  arm.setRotationFromAxisAngle(liftAxis, armAngle);

  // The rotating cap and its pointer share an axis. The base stays fixed.
  cylinder(.48, .072, rubber, 6.55, -.112, 3.76);
  const volumeControl = new T.Group();
  volumeControl.position.set(6.55, .012, 3.76);
  base.add(volumeControl);
  const knob = mesh(new T.CylinderGeometry(.42, .46, .18, 48), [darkWood, walnut, rubber], 0, 0, 0, volumeControl);
  knob.name = 'Volume knob';
  knob.userData.deckControl = 'volume';
  const knobMap = woodMap.clone();
  knobMap.repeat.set(.26, .26);
  knobMap.offset.set(.37, .40);
  knob.material[1] = new T.MeshStandardMaterial({ map: knobMap, color: 0xc8a281, roughness: .58 });
  mesh(new T.BoxGeometry(.17, .008, .024), brassLight, .23, .094, 0, volumeControl);
  cylinder(.034, .08, brassLight, 6.88, -.112, 2.96, base, 16);

  return {
    deckControls: [knob, ...tonearmTargets],
    setVolume(value) {
      volumeControl.rotation.y = -(Math.PI * .75 + value * VOLUME_KNOB_SWEEP);
    },
    setRecordPhase(phase) {
      record.rotation.y = -phase * TAU;
    },
    moveTonearm(dt, playing, reduceMotion) {
      const target = playing ? 0 : raisedAngle;
      if (armAngle === target) return;
      armAngle = reduceMotion || Math.abs(target - armAngle) < .001
        ? target
        : T.MathUtils.lerp(armAngle, target, 1 - Math.exp(-dt * 28));
      arm.setRotationFromAxisAngle(liftAxis, armAngle);
    },
  };
}
