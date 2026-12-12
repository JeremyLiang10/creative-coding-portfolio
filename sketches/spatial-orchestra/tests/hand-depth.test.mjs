import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from '../vendor/three.module.min.js';
import { createGripDepth } from '../src/hand-depth.js';
import { LOST_AFTER } from '../src/hand-gestures.js';
import { bindHandInput, screenPoint } from '../src/hand-input.js';
import { createScenePicker } from '../src/scene-picker.js';
import { MAX_HEIGHT, RADIUS } from '../src/spatial.js';

test('mirrored aim matches the camera background when its width or height is cropped', () => {
  const point = { x: .6, y: .55 };
  const camera = 16 / 9;
  const wide = screenPoint(point, { left: 10, top: 20, width: 1600, height: 600 }, camera);
  assert.equal(Math.round(wide.x), 970);
  assert.equal(Math.round(wide.y), 365);
  const tall = screenPoint(point, { left: 10, top: 20, width: 600, height: 900 }, camera);
  assert.equal(Math.round(tall.x), 470);
  assert.equal(Math.round(tall.y), 515);
});

test('pinch depth ignores jitter and one faulty palm measurement', () => {
  const depth = createGripDepth(.15);
  for (const span of [.148, .153, .09, .151, .15, .149]) {
    assert.equal(depth.update(span, 40, false), 0);
  }
});

test('resizing preserves depth and rebases the next movement', () => {
  const depth = createGripDepth(.16);
  depth.update(.12, 40, false);
  const pulled = depth.update(.12, 40, false);
  assert(pulled < 0);
  assert.equal(depth.update(.10, 40, true), pulled);
  assert.equal(depth.update(.19, 40, true), pulled);
  assert.equal(depth.update(.18, 40, false), pulled);
  assert.equal(depth.update(.18, 40, false), pulled);
  depth.update(.10, 40, false);
  assert(depth.update(.10, 40, false) < pulled);
});

function landmarks(span, ratio, fingerX = .5) {
  const points = Array.from({ length: 21 }, () => ({ x: .5, y: .5 }));
  points[0].y += .4 * span;
  points[9].y -= .6 * span;
  for (const index of [5, 13, 17]) points[index].y += .2 * span / 3;
  points[5].x -= .42 * span;
  points[17].x += .42 * span;
  points[8].x = fingerX;
  points[4].x = fingerX + ratio * span;
  return points;
}

function handScene(t, pickTarget, pickTonearm) {
  const camera = new T.PerspectiveCamera(43, 1);
  const object = { position: new T.Vector3(0, 2, 0), instrument: { name: 'Sphere' }, size: 1, rotation: 0 };
  camera.position.set(0, 9, 17);
  camera.lookAt(object.position);
  camera.updateMatrixWorld();
  const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 800 }) };
  globalThis.document = { elementFromPoint: () => canvas };
  t.after(() => { delete globalThis.document; });
  let locked = false;
  const orbits = [], zooms = [], toggles = [], claps = [], edits = [], placed = [], tonearm = [];
  let selected = null;
  let objectPresent = true;
  const stage = { camera, canvas, lockView: value => { locked = value; },
    orbit: (x, y) => orbits.push({ x, y }), zoom: delta => zooms.push(delta) };
  const picker = { ...createScenePicker(camera, []), pick: x => pickTarget ? pickTarget(x, object) : object };
  if (pickTonearm) picker.pickDeckControl = (x, y) => pickTonearm(x, y) ? 'tonearm' : null;
  const actions = {
    mouseBusy: () => false, tool: () => 'arrange', select(value) { selected = value; }, drag() {}, changed() {}, hover() {},
    hasObject: () => objectPresent,
    place: object => placed.push(object),
    selection: () => selected,
    edit(kind, target) { edits.push({ kind, target }); return 'Edited'; },
    togglePlayback() { toggles.push(true); return 'Playback toggled'; },
    setTonearm(playing) { tonearm.push(playing); return playing ? 'Tonearm down' : 'Tonearm up'; },
    clap: strength => claps.push(strength),
    play: () => assert.fail('Arrange should not trigger a note'),
  };
  let cursor;
  let detections = [];
  const control = bindHandInput(stage, actions, picker, {
    cursor: (position, phase, marker) => { cursor = { position, phase, marker }; },
    detections: hands => { detections = hands.map(hand => hand.id); },
    state() {},
  });
  let now = 0;
  function sendFrame(multiHandLandmarks, interval = 40) {
    control.read({ multiHandLandmarks }, now, 1);
    now += interval;
  }
  function send(span, pinching, fingerX, ratio = pinching ? .2 : .8, { interval = 40, lift = 0 } = {}) {
    const points = landmarks(span, ratio, fingerX);
    for (const point of points) point.y -= lift;
    sendFrame([points], interval);
  }
  return { object, control, send, sendFrame, orbits, zooms, toggles, claps, edits, placed, tonearm,
    removeObject: () => { objectPresent = false; },
    get cursor() { return cursor; }, get detections() { return detections; }, get locked() { return locked; }, get now() { return now; } };
}

function handAt(x, pinching, lift = 0) {
  return landmarks(.16, pinching ? .20 : .80).map(point => ({ x: point.x + x - .5, y: point.y - lift }));
}

test('moving the hand away pulls the object closer and moving it nearer sends the object deeper', t => {
  const scene = handScene(t);
  const { object, control, send } = scene;

  send(.16, false);
  send(.16, true);
  assert.equal(control.held, null);
  send(.16, true);
  assert.equal(control.held, object);
  assert(scene.locked);
  assert.equal(object.position.z, 0);

  for (let i = 0; i < 12; i++) send(.115, true);
  assert(object.position.z > 3);
  assert(Math.abs(object.position.y - 2) < 1e-10);
  for (let i = 0; i < 20; i++) send(.19, true);
  assert(object.position.z < -1.5);
  assert(Math.abs(object.position.y - 2) < 1e-10);

  const placed = object.position.clone();
  send(.19, false);
  assert.equal(control.held, object);
  send(.19, false);
  assert.equal(control.held, null);
  assert.deepEqual(scene.placed, [object]);
  assert.equal(scene.locked, false);
  send(.10, false);
  assert(object.position.equals(placed));

  send(.10, true);
  send(.10, true);
  assert.equal(control.held, object);
  control.frame(scene.now + LOST_AFTER + 1);
  assert.equal(control.held, null);
  assert.deepEqual(scene.placed, [object], 'tracking loss does not place a second time');
  assert.equal(scene.locked, false);
});

test('small push and pull movements still work at a slow camera cadence', t => {
  const { object, control, send } = handScene(t);
  const slow = { interval: 155 };
  send(.16, false, .5, .8, slow);
  send(.16, true, .5, .2, slow);
  send(.16, true, .5, .2, slow);
  for (let i = 0; i < 6; i++) send(.1536, true, .5, .2, slow);
  assert.equal(control.held, object);
  assert(object.position.z > .25);
  for (let i = 0; i < 6; i++) send(.1664, true, .5, .2, slow);
  assert(object.position.z < -.25);
});

test('a dropped hand frame and one false open reading do not flash or drop a held object', t => {
  const scene = handScene(t);
  const { control, object, send, sendFrame } = scene;
  send(.16, false);
  send(.16, true);
  send(.16, true);
  const tracked = scene.detections;
  const before = object.position.clone();
  sendFrame([]);
  assert.deepEqual(scene.detections, tracked);
  assert.equal(scene.cursor.phase, 'held');
  send(.16, false, .68);
  assert.equal(control.held, object);
  assert.equal(scene.cursor.phase, 'held');
  assert(object.position.equals(before));
  send(.16, true);
  assert.equal(control.held, object);
  control.frame(scene.now + LOST_AFTER + 1);
  assert.equal(control.held, null);
  assert.deepEqual(scene.detections, []);
});

test('hitting the height ceiling does not block moving closer or farther', t => {
  const { object, send } = handScene(t);
  send(.16, false);
  send(.16, true);
  send(.16, true);
  const high = { lift: .22 };
  for (let i = 0; i < 10; i++) send(.16, true, .5, .2, high);
  assert.equal(object.position.y, MAX_HEIGHT);
  const originalDepth = object.position.z;
  for (let i = 0; i < 10; i++) send(.148, true, .5, .2, high);
  assert(object.position.z > originalDepth + .8);
  for (let i = 0; i < 10; i++) send(.172, true, .5, .2, high);
  assert(object.position.z < originalDepth - .8);
  assert.equal(object.position.y, MAX_HEIGHT);
  assert(Math.hypot(object.position.x, object.position.z) <= RADIUS);
});

test('a slowly curling index keeps its original target and the preview marker stays on aim', t => {
  const neighbor = { position: new T.Vector3(2, 2, 0), instrument: { name: 'Cube' } };
  const scene = handScene(t, (x, object) => Math.abs(x - 400) < 10 ? object : x > 470 ? neighbor : null);
  const { object, control, send } = scene;
  send(.16, false);
  assert.equal(scene.cursor.phase, 'aim');
  for (const [i, ratio] of [.72, .64, .57, .51, .45, .37].entries()) {
    send(.16, false, .46 - i * .02, ratio);
    assert.equal(scene.cursor.position.x, 400);
    assert.equal(scene.cursor.phase, 'aim');
  }
  send(.16, true, .33);
  send(.16, true, .33);
  assert.equal(control.held, object);
  assert.equal(scene.cursor.marker.x, .5);
  assert.equal(scene.cursor.position.x, 400);
  assert.deepEqual(object.position.toArray(), [0, 2, 0]);
});

test('opening the hand cancels the previous aim before pointing at another object', t => {
  const neighbor = { position: new T.Vector3(2, 2, 0), instrument: { name: 'Cube' } };
  const scene = handScene(t, (x, object) => Math.abs(x - 400) < 10 ? object : x > 470 ? neighbor : null);
  const { control, send } = scene;
  send(.16, false);
  send(.16, false, .44, .65);
  assert.equal(scene.cursor.position.x, 400);
  for (let i = 0; i < 8; i++) send(.16, false, .36);
  assert(scene.cursor.position.x > 470);
  send(.16, true, .31);
  send(.16, true, .31);
  assert.equal(control.held, neighbor);
});

test('a brief ray miss before curling does not lose the highlighted instrument', t => {
  let visible = true;
  const scene = handScene(t, (x, object) => visible && Math.abs(x - 400) < 2 ? object : null);
  const { object, control, send } = scene;
  send(.16, false);
  visible = false;
  send(.16, false, .47);
  assert.equal(scene.cursor.phase, 'aim');
  assert.equal(scene.cursor.position.x, 400);
  send(.16, false, .44, .65);
  send(.16, false, .42, .35);
  assert.equal(control.held, null);
  send(.16, false, .41, .35);
  assert.equal(control.held, object);
  assert.deepEqual(object.position.toArray(), [0, 2, 0]);
});

test('expired and deleted aims cannot start a grab', async t => {
  for (const cause of ['expired', 'deleted']) {
    await t.test(cause, t => {
      let visible = true;
      const scene = handScene(t, (x, object) => visible ? object : null);
      const { control, send } = scene;
      send(.16, false);
      visible = false;
      if (cause === 'deleted') scene.removeObject();
      else for (let i = 0; i < 5; i++) send(.16, false);
      send(.16, true);
      send(.16, true);
      assert.equal(control.held, null);
      assert.equal(scene.cursor.phase, 'point');
    });
  }
});

test('the second tracked hand can grab and both hands can move, scale and turn the instrument', t => {
  const scene = handScene(t, (x, object) => Math.abs(x - 400) < 18 ? object : null);
  const { object, control, sendFrame, orbits } = scene;
  sendFrame([handAt(.30, false), handAt(.50, false)]);
  sendFrame([handAt(.30, false), handAt(.50, true)]);
  sendFrame([handAt(.30, false), handAt(.50, true)]);
  assert.equal(control.held, object);
  sendFrame([handAt(.30, true), handAt(.50, true)]);
  sendFrame([handAt(.30, true), handAt(.50, true)]);
  for (let i = 0; i < 6; i++) sendFrame([handAt(.25, true), handAt(.55, true)]);
  assert(object.size > 1.4);
  assert(object.position.distanceTo(new T.Vector3(0, 2, 0)) < .001);
  for (let i = 0; i < 6; i++) sendFrame([handAt(.22, true, .09), handAt(.52, true, -.09)]);
  assert(Math.abs(object.rotation) > .4);
  assert(Math.abs(object.position.x) > .2);
  const placed = object.position.clone();
  sendFrame([handAt(.22, false, .09), handAt(.52, true, -.09)]);
  sendFrame([handAt(.22, false, .09), handAt(.52, true, -.09)]);
  assert(object.position.distanceTo(placed) < .001);
  assert.equal(control.held, object);
  assert.equal(orbits.length, 0);
});

test('two empty pinches orbit and zoom until either hand is opened', t => {
  const scene = handScene(t, () => null);
  const { control, sendFrame, orbits, zooms } = scene;
  sendFrame([handAt(.36, false), handAt(.64, false)]);
  sendFrame([handAt(.36, true), handAt(.64, false)]);
  sendFrame([handAt(.36, true), handAt(.64, false)]);
  assert.equal(scene.cursor.phase, 'point');
  sendFrame([handAt(.36, true), handAt(.64, true)]);
  sendFrame([handAt(.36, true), handAt(.64, true)]);
  assert.equal(scene.cursor.phase, 'orbit');
  assert.equal(orbits.length, 0);
  for (let i = 0; i < 5; i++) sendFrame([handAt(.24, true, .04), handAt(.65, true, .04)]);
  assert(orbits.some(delta => delta.x > 0 && delta.y < 0));
  assert(zooms.some(delta => delta < 0));
  assert.equal(control.held, null);
  sendFrame([handAt(.24, true), handAt(.65, false)]);
  const moves = orbits.length, zoomCount = zooms.length;
  sendFrame([handAt(.32, true, -.06), handAt(.72, false, -.06)]);
  assert.equal(orbits.length, moves);
  assert.equal(zooms.length, zoomCount);
});

test('one false pinch frame only highlights the instrument', t => {
  const { control, send } = handScene(t);
  send(.16, false);
  send(.16, true);
  assert.equal(control.held, null);
  send(.16, false);
  assert.equal(control.held, null);
});

test('an earlier empty pinch or a hand entering already closed cannot start orbit with the other hand', async t => {
  for (const alreadyClosed of [false, true]) {
    await t.test(alreadyClosed ? 'closed on entry' : 'first pinch too old', t => {
      const scene = handScene(t, () => null);
      const { sendFrame, orbits } = scene;
      sendFrame([handAt(.36, alreadyClosed), handAt(.64, false)]);
      for (let i = 0; i < (alreadyClosed ? 2 : 10); i++) sendFrame([handAt(.36, true), handAt(.64, false)]);
      for (let i = 0; i < 3; i++) sendFrame([handAt(.36, true), handAt(.64, true)]);
      assert.notEqual(scene.cursor.phase, 'orbit');
      assert.equal(orbits.length, 0);
    });
  }
});

test('placing an object cannot promote its prior grip or the assisting hand into an orbit', t => {
  let visible = true;
  const scene = handScene(t, (x, object) => visible && Math.abs(x - 400) < 18 ? object : null);
  const { control, object, sendFrame, orbits } = scene;
  const send = (owner, second) => sendFrame([handAt(.50, owner), handAt(.75, second)]);
  send(false, false);
  send(true, false);
  send(true, false);
  assert.equal(control.held, object);
  send(true, true);
  send(true, true);
  visible = false;
  send(false, true);
  send(false, true);
  send(true, true);
  send(true, true);
  assert.equal(control.held, null);
  assert.notEqual(scene.cursor.phase, 'orbit');
  assert.equal(orbits.length, 0);
  send(false, false);
  send(false, false);
  send(true, true);
  send(true, true);
  assert.equal(scene.cursor.phase, 'orbit');
});

test('losing one hand freezes the view and a returning closed hand cannot restart it', t => {
  const scene = handScene(t, () => null);
  const { control, sendFrame, orbits } = scene;
  sendFrame([handAt(.36, false), handAt(.64, false)]);
  sendFrame([handAt(.36, true), handAt(.64, true)]);
  sendFrame([handAt(.36, true), handAt(.64, true)]);
  assert.equal(scene.cursor.phase, 'orbit');
  for (let i = 0; i < 7; i++) {
    sendFrame([handAt(.30, true)]);
    control.frame(scene.now);
  }
  assert.equal(orbits.length, 0);
  sendFrame([handAt(.30, true), handAt(.64, true)]);
  assert.equal(scene.cursor.phase, 'point');
  assert.equal(orbits.length, 0);
});

function vSign() {
  return [
    [.5,.73], [.42,.64], [.39,.59], [.36,.56], [.34,.55],
    [.45,.53], [.43,.45], [.41,.38], [.39,.31],
    [.50,.51], [.52,.42], [.54,.35], [.56,.27],
    [.55,.53], [.56,.46], [.57,.50], [.56,.56],
    [.59,.56], [.60,.49], [.61,.53], [.60,.58],
  ].map(([x, y]) => ({ x, y }));
}

test('holding and releasing the V pose toggles once per hold', t => {
  const scene = handScene(t, () => null);
  for (let i = 0; i < 13; i++) scene.sendFrame([vSign()]);
  assert.equal(scene.cursor.phase, 'transport');
  assert.equal(scene.toggles.length, 0);
  for (let i = 0; i < 25; i++) scene.sendFrame([vSign()]);
  assert.equal(scene.toggles.length, 1);
  for (let i = 0; i < 9; i++) scene.sendFrame([]);
  for (let i = 0; i < 16; i++) scene.sendFrame([vSign()]);
  assert.equal(scene.toggles.length, 1, 'a missing hand is not an observed release');
  for (let i = 0; i < 8; i++) scene.send(.16, false);
  for (let i = 0; i < 16; i++) scene.sendFrame([vSign()]);
  assert.equal(scene.toggles.length, 2);
});

test('a pinch with the other hand blocks the playback gesture', t => {
  const scene = handScene(t, () => null);
  for (let i = 0; i < 25; i++) scene.sendFrame([vSign(), handAt(.75, true)]);
  assert.equal(scene.toggles.length, 0);
});

test('aiming at the tonearm and lifting or lowering a confirmed pinch changes playback once', t => {
  const scene = handScene(t, () => null, (x, y) => Math.abs(x - 400) < 12 && Math.abs(y - 400) < 16);
  const send = (pinching, lift = 0) => scene.send(.16, pinching, .5, pinching ? .2 : .8, { lift });
  send(false);
  assert.equal(scene.cursor.phase, 'transport');
  send(true);
  send(true);
  assert.deepEqual(scene.tonearm, []);
  assert.equal(scene.control.held, null);
  for (let i = 0; i < 5; i++) send(true, .1);
  for (let i = 0; i < 5; i++) send(true, -.1);
  assert.deepEqual(scene.tonearm, [false], 'reversing during a single grip must not toggle playback');
  for (let i = 0; i < 8; i++) send(false);
  send(true);
  send(true);
  for (let i = 0; i < 5; i++) send(true, -.1);
  assert.deepEqual(scene.tonearm, [false, true]);
  assert.deepEqual(scene.toggles, []);
});

test('the tonearm ignores sideways motion, missed aim, and an interrupted grip', t => {
  const scene = handScene(t, () => null, (x, y) => Math.abs(x - 400) < 12 && Math.abs(y - 400) < 16);
  scene.sendFrame([handAt(.65, false)]);
  scene.sendFrame([handAt(.65, true)]);
  scene.sendFrame([handAt(.65, true)]);
  for (let i = 0; i < 5; i++) scene.sendFrame([handAt(.65, true, .1)]);
  assert.deepEqual(scene.tonearm, []);
  for (let i = 0; i < 8; i++) scene.sendFrame([handAt(.5, false)]);
  scene.sendFrame([handAt(.5, true)]);
  scene.sendFrame([handAt(.5, true)]);
  for (let i = 0; i < 5; i++) scene.sendFrame([handAt(.59, true)]);
  assert.deepEqual(scene.tonearm, []);
  for (let i = 0; i < 8; i++) scene.sendFrame([]);
  for (let i = 0; i < 5; i++) scene.sendFrame([handAt(.59, true, .1)]);
  assert.deepEqual(scene.tonearm, []);
});

test('quickly bringing two palms together adds exactly one clap beat', t => {
  const { sendFrame, claps, orbits } = handScene(t, () => null);
  const palms = (first, second) => [handAt(first, false), handAt(second, false)];
  sendFrame(palms(.30, .70));
  sendFrame(palms(.37, .63));
  sendFrame(palms(.44, .56));
  assert.equal(claps.length, 1);
  for (let i = 0; i < 18; i++) sendFrame(palms(.44, .56));
  assert.equal(claps.length, 1);
  sendFrame(palms(.30, .70));
  sendFrame(palms(.37, .63));
  sendFrame(palms(.44, .56));
  assert.equal(claps.length, 2);
  assert.equal(orbits.length, 0);
});

test('clap ignores slow contact, one moving palm, and interrupted tracking', t => {
  const { sendFrame, claps } = handScene(t, () => null);
  const palms = (first, second) => [handAt(first, false), handAt(second, false)];
  sendFrame(palms(.30, .70));
  for (let i = 1; i <= 16; i++) {
    const move = i * .009;
    sendFrame(palms(.30 + move, .70 - move));
  }
  sendFrame(palms(.30, .70));
  sendFrame(palms(.40, .70));
  sendFrame(palms(.51, .70));
  sendFrame(palms(.30, .70));
  sendFrame([handAt(.37, false)]);
  sendFrame(palms(.44, .56));
  assert.equal(claps.length, 0);
});

test('clap still registers if a fast near-contact briefly hides one palm', t => {
  const { sendFrame, claps } = handScene(t, () => null);
  sendFrame([handAt(.30, false), handAt(.70, false)]);
  sendFrame([handAt(.378, false), handAt(.622, false)]);
  assert.equal(claps.length, 0);
  sendFrame([handAt(.445, false)]);
  assert.equal(claps.length, 1);
  sendFrame([handAt(.46, false)]);
  assert.equal(claps.length, 1);
});

test('a momentary pinch prediction at contact does not discard an ongoing clap', t => {
  const { sendFrame, claps, orbits } = handScene(t, () => null);
  sendFrame([handAt(.31, false), handAt(.69, false)]);
  sendFrame([handAt(.37, false), handAt(.63, false)]);
  sendFrame([handAt(.44, true), handAt(.56, true)]);
  assert.equal(claps.length, 1);
  assert.equal(orbits.length, 0);
});

function thumbSign(down = false) {
  const points = [
    [.40,.56], [.43,.52], [.48,.48], [.477,.43], [.472,.37],
    [.52,.49], [.55,.47], [.56,.50], [.53,.51],
    [.54,.53], [.57,.53], [.57,.56], [.54,.55],
    [.53,.57], [.56,.58], [.55,.60], [.53,.59],
    [.50,.61], [.53,.62], [.52,.64], [.50,.63],
  ];
  return points.map(([x, y]) => ({ x, y: down ? 1.10 - y : y }));
}

test('thumbs up adds once per hold and thumbs down requires a selected instrument', t => {
  const { sendFrame, edits, send, object } = handScene(t);
  for (let i = 0; i < 25; i++) sendFrame([thumbSign(true)]);
  assert.equal(edits.length, 0);
  for (let i = 0; i < 16; i++) sendFrame([thumbSign()]);
  assert.equal(edits.length, 0);
  for (let i = 0; i < 15; i++) sendFrame([thumbSign()]);
  assert.deepEqual(edits, [{ kind: 'add', target: null }]);
  for (let i = 0; i < 9; i++) send(.16, false);
  send(.16, true);
  send(.16, true);
  send(.16, false);
  for (let i = 0; i < 29; i++) sendFrame([thumbSign(true)]);
  assert.deepEqual(edits, [{ kind: 'add', target: null }, { kind: 'remove', target: object }]);
});

test('thumbs up is blocked while the other hand pinches', t => {
  const { sendFrame, edits } = handScene(t, () => null);
  for (let i = 0; i < 23; i++) sendFrame([thumbSign(), handAt(.82, true)]);
  assert.equal(edits.length, 0);
});
