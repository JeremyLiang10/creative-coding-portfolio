import * as T from '../vendor/three.module.min.js';
import { AIM_LOCK_RATIO, HandGestures, LOST_AFTER } from './hand-gestures.js';
import { createGripDepth } from './hand-depth.js';
import { createPlaybackGesture } from './playback-gesture.js';
import { createClapGesture } from './clap-gesture.js';
import { createEditGesture } from './edit-gesture.js';
import { clamp, MAX_HEIGHT, MIN_HEIGHT, RADIUS, TAU } from './spatial.js';
import { moveObject } from './sound-objects.js';

const cursorInset = 2;
const previewGrace = 115;
const aimGrace = 180;
const aimDrift = 26;
const closeWindow = 500;
const closePalmTravel = .10;
const minSeparation = .07;
const viewPinchWindow = 260;
const aimOffsets = [
  [7, 0], [-7, 0], [0, 7], [0, -7], [5, 5], [-5, 5], [5, -5], [-5, -5],
  [12, 0], [-12, 0], [0, 12], [0, -12], [8, 8], [-8, 8], [8, -8], [-8, -8],
];

export function screenPoint(point, rect, aspect) {
  // Landmarks are already mirrored. Match the centered video crop from object-fit: cover.
  const videoHeight = Math.max(rect.height, rect.width / aspect);
  const videoWidth = videoHeight * aspect;
  const x = rect.width / 2 + (point.x - .5) * videoWidth;
  const y = rect.height / 2 + (point.y - .5) * videoHeight;
  return {
    x: rect.left + clamp(x, cursorInset, rect.width - cursorInset),
    y: rect.top + clamp(y, cursorInset, rect.height - cursorInset),
  };
}

function handPair(a, b, aspect) {
  const dx = (b.palm.x - a.palm.x) * aspect;
  const dy = b.palm.y - a.palm.y;
  return {
    center: { x: (a.palm.x + b.palm.x) / 2, y: (a.palm.y + b.palm.y) / 2 },
    separation: Math.hypot(dx, dy),
    angle: Math.atan2(dy, dx),
  };
}

export function bindHandInput(stage, actions, picker, feedback) {
  const { camera, canvas } = stage;
  const gestures = new HandGestures();
  const playback = createPlaybackGesture(() => actions.togglePlayback?.(), LOST_AFTER);
  const clap = createClapGesture();
  const edit = createEditGesture((kind, target) => actions.edit?.(kind, target), LOST_AFTER);
  const plane = new T.Plane();
  const point = new T.Vector3();
  const offset = new T.Vector3();
  const normal = new T.Vector3();
  const forward = new T.Vector3();
  const impulse = new T.Vector3();
  const pluckTimes = new WeakMap();
  const aims = new Map();
  const emptyPinches = new Map();
  let lastHandled = -Infinity;
  let mouseUntil = -Infinity;
  let active = false;
  let primaryId = null;
  let grip = null;
  let scaleStart = null;
  let viewGrip = null;
  let tonearmAim = null;
  let tonearmHold = null;
  let wireframeFrame = null;
  let clapFeedbackUntil = -Infinity;

  function release(place = false) {
    if (!grip) return;
    if (place) actions.place(grip.object);
    grip = null;
    scaleStart = null;
    stage.lockView(false);
    actions.drag(null);
  }

  function clear() {
    playback.interrupt();
    edit.interrupt();
    clap.reset();
    clapFeedbackUntil = -Infinity;
    release();
    if (active) actions.hover(null);
    tonearmAim = null;
    tonearmHold = null;
    active = false;
    primaryId = null;
    aims.clear();
    emptyPinches.clear();
    viewGrip = null;
    feedback.cursor(null);
    wireframeFrame = null;
    feedback.hands?.([]);
  }

  function pointOverCanvas(x, y) {
    return document.elementFromPoint(x, y) === canvas;
  }

  function targetAt(position, rect, assisted) {
    const { x, y } = position;
    if (!pointOverCanvas(x, y)) return null;
    const direct = picker.pick(x, y, rect);
    if (direct || !assisted) return direct;
    // Assist a small near-miss only after the center ray misses, so foreground objects still win.
    for (const [dx, dy] of aimOffsets) {
      if (!pointOverCanvas(x + dx, y + dy)) continue;
      const target = picker.pick(x + dx, y + dy, rect);
      if (target) return target;
    }
    return null;
  }

  function pointsAtTonearm({ x, y }, rect) {
    if (!pointOverCanvas(x, y)) return false;
    const control = picker.pickDeckControl(x, y, rect);
    if (control) return control === 'tonearm';
    if (picker.pick(x, y, rect)) return false;
    // A small tolerance helps with the narrow arm after the finger cursor eases out of a pinch.
    return aimOffsets.some(([dx, dy]) => pointOverCanvas(x + dx, y + dy) &&
      picker.pickDeckControl(x + dx, y + dy, rect) === 'tonearm');
  }

  function updateTonearm(hands, fresh, rect, now, aspect) {
    if (grip || viewGrip) {
      tonearmAim = null;
      tonearmHold = null;
      return null;
    }
    if (tonearmHold) {
      const hold = tonearmHold;
      const hand = hands.find(track => track.id === hold.id);
      if (!hand?.pinching || now - hold.lastAt > LOST_AFTER) {
        tonearmHold = null;
        return null;
      }
      const position = screenPoint(hand.tip, rect, aspect);
      if (hand.seenAt === now) {
        hold.lastAt = now;
        const dy = hand.palm.y - hold.palm.y;
        const dx = (hand.palm.x - hold.palm.x) * aspect;
        if (!hold.message && !hand.pendingPinch && Math.abs(dy) >= hold.distance && Math.abs(dy) > Math.abs(dx)) {
          hold.message = actions.setTonearm(dy > 0);
        }
      }
      return { hand, position, message: hold.message ?? 'Tonearm held · Move up to pause or down to play' };
    }

    const aim = tonearmAim;
    const aimedHand = fresh.find(hand => hand.id === aim?.id);
    if (aim && aimedHand && now - aim.at <= aimGrace &&
        !aimedHand.wasPinching && aimedHand.pinching &&
        !hands.some(hand => hand !== aimedHand && hand.pinching) &&
        Math.hypot((aimedHand.palm.x - aim.palm.x) * aspect, aimedHand.palm.y - aim.palm.y) <= .05) {
      gestures.anchorPinch(aimedHand, aim.tip);
      tonearmAim = null;
      tonearmHold = { id: aimedHand.id, palm: aimedHand.palm, lastAt: now,
        distance: Math.max(.02, (aimedHand.palmSpan ?? .08) * .35), message: null };
      return { hand: aimedHand, position: aim.position, message: 'Tonearm held · Move up to pause or down to play' };
    }

    if (hands.some(hand => hand.pinching || hand.playbackPose || hand.editPose)) {
      tonearmAim = null;
      return null;
    }
    for (const hand of fresh) {
      if (hand.pendingPinch) continue;
      const position = screenPoint(hand.tip, rect, aspect);
      if (!pointsAtTonearm(position, rect)) continue;
      tonearmAim = { id: hand.id, tip: hand.tip, palm: hand.palm, position, at: now };
      return { hand, position, message: 'Tonearm · Pinch, then move up or down' };
    }
    if (aim && (!aimedHand || now - aim.at > aimGrace || aimedHand.pinchRatio >= AIM_LOCK_RATIO)) tonearmAim = null;
    return null;
  }

  function resolveAim(hand, rect, tool, now, aspect) {
    const startedPinch = hand.pinching && !hand.wasPinching;
    if (grip?.id === hand.id && hand.pinching) {
      return { hand, aimPoint: hand.tip, position: screenPoint(hand.tip, rect, aspect), target: grip.object, startedPinch };
    }
    let { previous, closing } = aims.get(hand.id) ?? {};
    const palmTravel = aim => Math.hypot((hand.palm.x - aim.palm.x) * aspect, hand.palm.y - aim.palm.y);
    const usable = aim => aim && actions.hasObject(aim.object) && pointOverCanvas(aim.position.x, aim.position.y);
    const pointer = screenPoint(hand.tip, rect, aspect);
    const onCanvas = pointOverCanvas(pointer.x, pointer.y);
    if (!usable(previous) || now - previous.at > aimGrace || palmTravel(previous) > .045) previous = null;
    if (tool !== 'pluck' && onCanvas && !closing && previous && (hand.startedClosing || startedPinch)) {
      closing = { ...previous, startedAt: now };
    }
    if (closing && (tool === 'pluck' || !onCanvas || !usable(closing) || hand.pinchRatio >= AIM_LOCK_RATIO ||
        now - closing.startedAt > closeWindow || palmTravel(closing) > closePalmTravel)) {
      closing = null;
    }
    const hit = closing?.object ?? targetAt(pointer, rect, true);
    const nearbyAim = tool !== 'pluck' && onCanvas && !hand.pinching && !hit && previous &&
      Math.hypot(pointer.x - previous.position.x, pointer.y - previous.position.y) <= aimDrift ? previous : null;
    const aim = closing ?? nearbyAim;
    const aimPoint = aim?.tip ?? hand.tip;
    const position = aim?.position ?? pointer;
    const target = aim?.object ?? hit;
    if (closing && target && startedPinch) gestures.anchorPinch(hand, aimPoint);
    previous = !hand.pinching && !closing && hit
      ? { object: hit, tip: hand.tip, position: pointer, palm: hand.palm, at: now }
      : nearbyAim;
    aims.set(hand.id, { previous, closing: hand.pinching ? null : closing });
    return { hand, aimPoint, position, target, startedPinch, empty: !target };
  }

  function grab({ hand, target: object, position }, rect, now) {
    camera.getWorldDirection(normal);
    plane.setFromNormalAndCoplanarPoint(normal, object.position);
    if (!picker.cast(position.x, position.y, rect).intersectPlane(plane, point)) return;
    offset.copy(object.position).sub(point);
    // Depth follows the floor to preserve the object's pitch.
    forward.set(normal.x, 0, normal.z).normalize();
    emptyPinches.clear();
    grip = { id: hand.id, object, position, shiftX: 0, shiftY: 0, startedAt: now, lastAt: now,
      depth: createGripDepth(hand.palmSpan), travel: 0 };
    stage.lockView(true);
    actions.select(object);
    actions.drag(object);
  }

  function moveGrip(position, rect, now, palmSpan, scaling) {
    if (!picker.cast(position.x, position.y, rect).intersectPlane(plane, point)) return;
    const object = grip.object;
    const elapsed = now - grip.lastAt;
    const travel = grip.depth.update(palmSpan, elapsed, scaling);
    point.add(offset);
    // Bound height and depth independently so hitting the height ceiling cannot block a push or pull.
    point.y = clamp(point.y, MIN_HEIGHT, MAX_HEIGHT);
    const scale = RADIUS / Math.max(RADIUS, Math.hypot(point.x, point.z));
    point.x *= scale;
    point.z *= scale;
    const along = point.dot(forward);
    const halfChord = Math.sqrt(Math.max(0, RADIUS ** 2 - point.x ** 2 - point.z ** 2 + along ** 2));
    grip.travel = clamp(travel, -along - halfChord, -along + halfChord);
    point.addScaledVector(forward, grip.travel);
    moveObject(object, point.x, point.y, point.z, elapsed / 1000);
    grip.lastAt = now;
    grip.position = position;
  }

  function gripPosition(primary, other, position, rect, aspect) {
    if (!other) {
      if (scaleStart) {
        grip.shiftX = grip.position.x - position.x;
        grip.shiftY = grip.position.y - position.y;
        scaleStart = null;
      }
      return { x: position.x + grip.shiftX, y: position.y + grip.shiftY };
    }
    const { center, separation, angle } = handPair(primary, other, aspect);
    const midpoint = screenPoint(center, rect, aspect);
    if (scaleStart?.id !== other.id) {
      scaleStart = { id: other.id, separation: Math.max(minSeparation, separation), size: grip.object.size,
        angle: separation >= minSeparation ? angle : null, shiftX: grip.position.x - midpoint.x, shiftY: grip.position.y - midpoint.y };
    }
    grip.object.size = clamp(scaleStart.size * Math.max(minSeparation, separation) / scaleStart.separation, .65, 1.8);
    if (separation >= minSeparation && scaleStart.angle !== null) {
      const delta = T.MathUtils.euclideanModulo(angle - scaleStart.angle + Math.PI, TAU) - Math.PI;
      const rotation = grip.object.rotation + clamp(delta, -.25, .25);
      grip.object.rotation = T.MathUtils.euclideanModulo(rotation + Math.PI, TAU) - Math.PI;
    }
    scaleStart.angle = separation >= minSeparation ? angle : null;
    return { x: midpoint.x + scaleStart.shiftX, y: midpoint.y + scaleStart.shiftY };
  }

  function moveView(pair, rect, aspect) {
    const position = screenPoint(pair.center, rect, aspect);
    const separation = Math.max(minSeparation, pair.separation);
    if (viewGrip.interrupted) {
      viewGrip.position = position;
      viewGrip.separation = separation;
      viewGrip.interrupted = false;
      return position;
    }
    const dx = position.x - viewGrip.position.x;
    const dy = position.y - viewGrip.position.y;
    if (Math.hypot(dx, dy) > 2) {
      stage.orbit(clamp(dx * .75, -35, 35), clamp(dy * .75, -35, 35));
      viewGrip.position = position;
    }
    const spread = Math.log(separation / viewGrip.separation);
    if (Math.abs(spread) > .018) {
      stage.zoom(clamp(-spread * 710, -65, 65));
      viewGrip.separation = separation;
    }
    return position;
  }

  function startView(resolved, rect, now, aspect) {
    for (const [id, at] of emptyPinches) {
      if (now - at > viewPinchWindow || !resolved.some(entry => entry.hand.id === id)) emptyPinches.delete(id);
    }
    for (const entry of resolved) {
      const { hand, position, empty, startedPinch } = entry;
      if (!hand.pinching || hand.pendingPinch || !empty || !pointOverCanvas(position.x, position.y)) {
        emptyPinches.delete(hand.id);
      } else if (startedPinch) {
        emptyPinches.set(hand.id, now);
      }
    }
    if (resolved.length !== 2 || resolved.some(entry => !emptyPinches.has(entry.hand.id))) return;
    const pair = handPair(resolved[0].hand, resolved[1].hand, aspect);
    if (pair.separation < minSeparation) return;
    viewGrip = { ids: resolved.map(entry => entry.hand.id), position: screenPoint(pair.center, rect, aspect), separation: pair.separation };
    emptyPinches.clear();
  }

  function showWireframes(hands, resolved, rect, aspect, phase) {
    if (!feedback.showHands?.()) return;
    const mapped = hands.map(track => {
      const position = resolved.find(aim => aim.hand === track)?.position ?? screenPoint(track.tip, rect, aspect);
      return { track, position: { x: position.x - rect.left, y: position.y - rect.top }, primary: track.id === primaryId, phase };
    });
    wireframeFrame = { hands: mapped, rect, aspect };
  }

  function pluck(stroke, rect, now, aspect) {
    const from = screenPoint(stroke.from, rect, aspect);
    const to = screenPoint(stroke.to, rect, aspect);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length < 14) return;
    const samples = Math.min(60, Math.ceil(length / 6));
    for (let i = 1; i <= samples; i++) {
      const fraction = i / samples;
      const hit = targetAt({ x: from.x + dx * fraction, y: from.y + dy * fraction }, rect, false);
      if (!hit || now - (pluckTimes.get(hit) ?? -Infinity) < 320) continue;
      pluckTimes.set(hit, now);
      const strength = clamp(.30 + (stroke.speed - 1.45) * .26, .30, 1);
      impulse.set(dx, -dy, 0).normalize().applyQuaternion(camera.quaternion);
      hit.springVelocity.addScaledVector(impulse, 2 + 7 * strength).clampLength(0, 10);
      actions.play(hit, strength, 'pluck');
    }
  }

  return {
    get held() { return grip?.object ?? null; },
    reset() {
      clear();
      gestures.clear();
      lastHandled = -Infinity;
    },
    useMouse(force) {
      if ((grip || viewGrip || tonearmHold) && !force) return false;
      mouseUntil = performance.now() + 700;
      if (active) feedback.state('Mouse active · Move your hand to resume.');
      clear();
      return true;
    },
    frame(now) {
      if (!active) return;
      const track = gestures.tracks.find(hand => hand.id === primaryId);
      if (!track || now - track.seenAt > LOST_AFTER) {
        clear();
        feedback.detections?.([]);
        feedback.state('Show an open hand to the camera.');
        return;
      }
      if (viewGrip && !viewGrip.ids.every(id => gestures.tracks.some(hand => hand.id === id && now - hand.seenAt <= LOST_AFTER))) {
        viewGrip = null;
        feedback.cursor(null);
        feedback.state('Pinch with both hands in empty space to move the view.');
      }
      if (wireframeFrame) {
        const { hands, rect, aspect } = wireframeFrame;
        const visible = hands
          .filter(hand => now - hand.track.seenAt <= LOST_AFTER)
          .map(hand => ({ ...hand, confidence: clamp((LOST_AFTER - (now - hand.track.seenAt)) / 95, 0, 1) }));
        feedback.hands(visible, aspect, rect);
      }
    },
    read(results, now, aspect) {
      const hands = gestures.update(results.multiHandLandmarks ?? [], results.multiHandedness ?? [], now, aspect);
      const fresh = hands.filter(hand => hand.seenAt === now);
      feedback.detections?.(hands.filter(hand => now - hand.seenAt <= previewGrace));
      if (now < mouseUntil || actions.mouseBusy()) return;
      if (now <= lastHandled) return;
      lastHandled = now;
      const tool = actions.tool();
      if (tool === 'arrange' && !grip && !viewGrip && !tonearmHold) {
        const beat = clap.update(fresh, now, aspect);
        if (beat) {
          actions.clap?.(beat);
          clapFeedbackUntil = now + 950;
          aims.clear();
          emptyPinches.clear();
          actions.hover(null);
          feedback.state('Clap · Beat added');
          return;
        }
      } else {
        clap.reset();
      }
      if (!hands.length) {
        clear();
        feedback.state('Show an open hand to the camera.');
        return;
      }
      if (!fresh.length) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) return;
      if (tool !== 'arrange' && hands.some(hand => hand.id === primaryId && hand.seenAt !== now)) return;
      for (const id of aims.keys()) {
        if (!hands.some(hand => hand.id === id)) aims.delete(id);
      }
      if (grip) {
        const owner = hands.find(hand => hand.id === grip.id);
        if (owner?.pinching && owner.seenAt !== now) return;
        if (!owner?.pinching) release(owner?.seenAt === now);
      }
      const tonearm = updateTonearm(hands, fresh, rect, now, aspect);
      if (tonearm) {
        const { hand, position, message } = tonearm;
        playback.interrupt();
        edit.interrupt();
        aims.clear();
        emptyPinches.clear();
        active = true;
        primaryId = hand.id;
        actions.hover(null);
        feedback.cursor(position, 'transport', hand.tip, hand.id);
        showWireframes(hands, [], rect, aspect, 'transport');
        feedback.state(message);
        return;
      }
      const busyGesture = Boolean(grip || viewGrip || hands.some(hand => hand.pinching));
      const changingObjects = edit.update(fresh, busyGesture || tool !== 'arrange' || hands.some(hand => hand.playbackPose), actions.selection?.(), now);
      const transport = playback.update(fresh, busyGesture || Boolean(changingObjects), now);
      const holdingPose = changingObjects ?? transport;
      if (holdingPose) {
        const hand = holdingPose.hand;
        active = true;
        primaryId = hand.id;
        aims.clear();
        emptyPinches.clear();
        actions.hover(null);
        feedback.cursor(screenPoint(hand.tip, rect, aspect), 'transport', hand.tip, hand.id);
        showWireframes(hands, [], rect, aspect, 'transport');
        feedback.state(holdingPose.message);
        return;
      }
      const resolved = fresh.map(hand => resolveAim(hand, rect, tool, now, aspect));
      let current = resolved.find(entry => entry.hand.id === (grip?.id ?? primaryId)) ?? resolved[0];
      active = true;
      primaryId = current.hand.id;

      if (viewGrip) {
        const pair = viewGrip.ids.map(id => hands.find(hand => hand.id === id));
        if (tool !== 'arrange' || !pair.every(hand => hand?.pinching)) viewGrip = null;
        else if (pair.some(hand => hand.seenAt !== now || hand.pendingPinch)) {
          viewGrip.interrupted = true;
          return;
        }
      } else if (!grip && tool === 'arrange') {
        startView(resolved, rect, now, aspect);
      } else {
        emptyPinches.clear();
      }
      if (viewGrip) {
        const pair = handPair(fresh[0], fresh[1], aspect);
        actions.hover(null);
        feedback.cursor(moveView(pair, rect, aspect), 'orbit', pair.center);
        showWireframes(hands, resolved, rect, aspect, 'orbit');
        feedback.state('View · Move both hands to orbit · Spread to zoom');
        return;
      }

      if (!grip && tool === 'arrange') {
        const wantsGrab = entry => entry.startedPinch && entry.target;
        const choice = wantsGrab(current) ? current : resolved.find(wantsGrab);
        if (choice) {
          grab(choice, rect, now);
        }
        current = choice ?? (current.target ? current : resolved.find(entry => entry.target)) ?? current;
        primaryId = current.hand.id;
      }
      const { hand: primary, target, aimPoint, position, startedPinch } = current;
      if (tool === 'touch' && target && startedPinch) actions.play(target, .86, 'touch');
      if (grip) {
        const second = hands.find(hand => hand !== primary && hand.pinching && hand.pinchedAt >= grip.startedAt &&
          now - hand.seenAt <= LOST_AFTER);
        if (!primary.pendingPinch && (!second || (second.seenAt === now && !second.pendingPinch))) {
          moveGrip(gripPosition(primary, second, position, rect, aspect), rect, now, primary.palmSpan, Boolean(second));
        }
        actions.changed();
      }
      if (tool === 'pluck' && primary.swipe) pluck(primary.swipe, rect, now, aspect);
      actions.hover(target);
      const phase = grip ? 'held' : target ? 'aim' : 'point';
      feedback.cursor(position, phase, aimPoint, primary.id);
      showWireframes(hands, resolved, rect, aspect, phase);
      if (grip) {
        const depthHint = grip.travel < -.18 ? 'Closer' : grip.travel > .18 ? 'Farther' : 'Move your hand toward or away from the camera';
        feedback.state(scaleStart ? 'Two-hand hold · Spread to resize · Twist to turn' : `Holding ${target.instrument.name} · ${depthHint}`);
      } else {
        feedback.state(now < clapFeedbackUntil ? 'Clap · Beat added' : target ? `Aiming at ${target.instrument.name}` : tool === 'arrange' ?
          (fresh.length === 2 ? 'Clap for a beat · Pinch over empty space to orbit.' : 'Point at an instrument or the tonearm.') : 'Point at an instrument or the tonearm.');
      }
    },
  };
}
