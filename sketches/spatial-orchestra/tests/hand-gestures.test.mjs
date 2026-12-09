import assert from 'node:assert/strict';
import test from 'node:test';
import { HandGestures, LOST_AFTER } from '../src/hand-gestures.js';

function landmarks(palm, finger, ratio, depth = 0) {
  // 0.16 hand-height gives a stable palm measurement at aspect 1.
  const points = Array.from({ length: 21 }, () => ({ x: palm, y: .64 }));
  points[9].y -= .16;
  points[8] = { x: finger, y: .40, z: 0 };
  points[4] = { x: finger + ratio * .16, y: .40, z: depth };
  return points;
}

function tracker() {
  const gestures = new HandGestures();
  const labels = [{ label: 'Right' }];
  return (now, palm, tip, ratio, depth) => gestures.update(
    palm === undefined ? [] : [landmarks(palm, tip, ratio, depth)], labels, now, 1,
  )[0];
}

test('finger curl does not move aim before or during pinch', () => {
  const update = tracker();
  const aim = update(0, .50, .54, .8).tip.x;
  assert.equal(update(40, .50, .48, .49).tip.x, aim);
  assert(!update(80, .50, .40, .2).pinching);
  const pinch = update(120, .50, .40, .2);
  assert(pinch.pinching && !pinch.wasPinching);
  assert.equal(pinch.tip.x, aim);
  assert.equal(update(160, .50, .34, .2).tip.x, aim);
});

test('moving the closed hand drives the cursor through the palm', () => {
  const update = tracker();
  const aim = update(0, .5, .52, .8).tip.x;
  update(20, .5, .42, .2);
  update(40, .5, .42, .2);
  const moved = update(80, .40, .16, .2);
  assert(moved.pinching);
  assert(moved.tip.x > aim + .025 && moved.tip.x < aim + .07);
  const movedX = moved.tip.x;
  const steady = update(120, .40, .80, .2);
  assert(steady.tip.x > movedX && steady.tip.x < aim + .10);
});

test('release starts from the held cursor and suppresses a false swipe', () => {
  const update = tracker();
  update(0, .50, .52, .8);
  update(20, .50, .42, .2);
  update(40, .50, .42, .2);
  const held = update(80, .43, .4, .2).tip.x;
  const occluded = update(120, .43, .66, .65);
  assert(occluded.pinching);
  assert.equal(occluded.tip.x, held);
  const opened = update(160, .43, .66, .65);
  assert.equal(opened.tip.x, held);
  assert.equal(opened.swipe, null);
  const settling = update(200, .43, .66, .65);
  assert(settling.tip.x < held && settling.tip.x > .34);
  assert.equal(settling.swipe, null);
  for (let now = 240; now <= 320; now += 40) update(now, .43, .66, .65);
  assert(update(360, .34, .47, .65).swipe, 'a confirmed open-hand swipe works again');
});

test('a loose pinch confirms across two frames and ignores single-frame release spikes', () => {
  const update = tracker();
  update(0, .5, .52, .8);
  assert(!update(40, .5, .44, .35).pinching);
  assert(!update(80, .5, .52, .8).pinching);
  assert(!update(120, .5, .44, .35).pinching);
  assert(update(160, .5, .44, .35).pinching);
  assert(update(200, .5, .44, .70).pinching);
  const held = update(240, .5, .44, .38);
  assert(held.pinching && held.wasPinching);
  assert(update(280, .5, .44, .61).pinching);
  assert(!update(320, .5, .44, .61).pinching);
});

test('one false close reading and fingertips overlapping only on screen cannot start a pinch', () => {
  const update = tracker();
  update(0, .5, .52, .8);
  assert(!update(40, .5, .44, .15).pinching);
  assert(!update(80, .5, .52, .8).pinching);
  for (let now = 120; now <= 240; now += 40) {
    assert(!update(now, .5, .44, .15, .07).pinching);
  }
  assert(!update(280, .5, .44, .15, .01).pinching);
  assert(update(320, .5, .44, .15, .01).pinching);
});

test('reordering two detections does not give the held track to the other hand', () => {
  const gestures = new HandGestures();
  const [left, right] = gestures.update([landmarks(.40, .40, .8), landmarks(.58, .58, .8)], [], 0, 1);
  const frame = [landmarks(.47, .47, .8), landmarks(.39, .39, .2)];
  gestures.update(frame, [], 40, 1);
  gestures.update(frame, [], 80, 1);
  assert(left.pinching);
  assert(!right.pinching);
  assert.equal(left.wrist.x, 1 - .39);
  assert.equal(right.wrist.x, 1 - .47);
});

test('a near-pinch that stays open resumes pointing', () => {
  const update = tracker();
  const start = update(0, .50, .52, .8).tip.x;
  update(40, .50, .45, .5);
  assert.equal(update(120, .50, .42, .5).tip.x, start);
  const resumed = update(174, .50, .42, .5);
  assert(!resumed.pinching && resumed.tip.x > start);
});

test('a hand returning already pinched does not count as a new grab', () => {
  const update = tracker();
  const first = update(0, .50, .52, .8).id;
  update(40, .50, .44, .2);
  assert.equal(update(40 + LOST_AFTER + 1), undefined);
  const again = update(40 + LOST_AFTER + 2, .50, .44, .2);
  assert.notEqual(again.id, first);
  assert(again.pinching && again.wasPinching);
});

test('a partly closed hand must visibly open before it can start a pinch', () => {
  const update = tracker();
  assert(!update(0, .50, .52, .42).pinching);
  assert(!update(40, .50, .52, .20).pinching);
  assert(!update(80, .50, .52, .20).pinching);
  update(120, .50, .52, .80);
  assert(!update(160, .50, .52, .20).pinching);
  assert(update(200, .50, .52, .20).pinching);
});

test('small jitter stays inside the dead zone', () => {
  const update = tracker();
  const aim = update(0, .5, .52, .8).tip.x;
  for (let n = 1; n < 10; n++) assert.equal(update(n * 40, .5, .52 + (n % 2 ? .004 : -.004), .8).tip.x, aim);
});

test('two agreeing frames correct a bad first fingertip position without a swipe', () => {
  const update = tracker();
  const initial = update(0, .50, .64, .8).tip.x;
  assert.equal(update(40, .50, .49, .8).tip.x, initial);
  const corrected = update(80, .50, .50, .8);
  assert.equal(corrected.tip.x, .50);
  assert.equal(corrected.swipe, null);
});

test('an isolated fingertip jump does not move or trigger the cursor', () => {
  const update = tracker();
  const aim = update(0, .5, .52, .8).tip.x;
  const spike = update(40, .5, .39, .8);
  assert.equal(spike.tip.x, aim);
  assert.equal(spike.swipe, null);
  assert.equal(update(80, .5, .52, .8).tip.x, aim);
  assert.equal(update(120, .5, .36, .8).tip.x, aim);
  const confirmed = update(160, .5, .35, .8);
  assert(confirmed.tip.x > aim + .06);
});
