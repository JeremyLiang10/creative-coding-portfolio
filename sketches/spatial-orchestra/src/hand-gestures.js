import { isPlaybackPose } from './playback-gesture.js';
import { editPose } from './edit-gesture.js';

const GRAB_ON = .36;
const GRAB_OFF = .52;
const NEW_HAND_COST = .23;
const AIM_PAUSE_RATIO = .55;
const AIM_PAUSE_MS = 110;
const RELEASE_BLEND_MS = 155;
export const LOST_AFTER = 210;
export const AIM_LOCK_RATIO = .74;
const SWIPE_COOLDOWN = 320;
const INDEX_TIP = 8;
const THUMB_TIP = 4;
const PALM_POINTS = [0, 5, 9, 13, 17];

function palmCenter(points) {
  const center = { x: 0, y: 0 };
  for (const index of PALM_POINTS) {
    center.x += points[index].x;
    center.y += points[index].y;
  }
  center.x /= PALM_POINTS.length;
  center.y /= PALM_POINTS.length;
  return center;
}

const interpolate = (a, b, amount) => ({
  x: a.x + (b.x - a.x) * amount,
  y: a.y + (b.y - a.y) * amount,
});

function smoothCursor(previous, target, dt, aspect, deadZone) {
  const gap = distance(previous, target, aspect);
  if (gap <= deadZone) return previous;
  // Small changes need strong damping. Bigger hand movements remain responsive.
  const response = Math.min(1, (gap - deadZone) / .09);
  const timeConstant = 112 - response * 81;
  const blend = 1 - Math.exp(-Math.min(dt, 55) / timeConstant);
  return interpolate(previous, target, blend * (1 - deadZone / gap));
}

function updateCursor(track, palm, ratio, dt, now, wasPinching, previousTip, aspect) {
  if (track.pinching) {
    if (track.pendingPinch) return previousTip;
    // Keep the last visible aim fixed while the fingers close, then follow the palm.
    if (!track.gripAnchor) track.gripAnchor = { cursor: previousTip, palm };
    const anchor = track.gripAnchor;
    const target = { x: anchor.cursor.x + palm.x - anchor.palm.x, y: anchor.cursor.y + palm.y - anchor.palm.y };
    return smoothCursor(previousTip, target, dt, aspect, .004);
  }

  if (wasPinching) {
    track.gripAnchor = null;
    track.aimPauseAt = null;
    track.releasedAt = now;
    return previousTip;
  }

  // A short pause also covers frames where the index has curled but hasn't
  // reached the pinch threshold. A near-pinch held open resumes tracking.
  if (ratio >= AIM_PAUSE_RATIO) track.aimPauseAt = null;
  else if (track.aimPauseAt === null && track.pinchRatio - ratio >= .035) track.aimPauseAt = now;
  if (track.aimPauseAt !== null && now - track.aimPauseAt <= AIM_PAUSE_MS) return previousTip;

  if (now - track.releasedAt < RELEASE_BLEND_MS) {
    return interpolate(previousTip, track.finger, 1 - Math.exp(-Math.min(dt, 55) / 100));
  }
  return smoothCursor(previousTip, track.rawTip, dt, aspect, .006);
}
const distance = (a, b, aspect = 1) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

function updatePinch(track, ratio, newTrack) {
  const wasPinching = track.pinching;
  if (ratio >= GRAB_OFF) track.pinchReady = true;
  if (newTrack) return ratio < GRAB_ON;
  const crossing = wasPinching ? ratio >= GRAB_OFF : track.pinchReady && ratio < GRAB_ON;
  const confirmed = crossing && track.pendingPinch;
  // A single bad estimate must not start or release a gesture.
  track.pendingPinch = crossing && !confirmed;
  return confirmed ? !wasPinching : wasPinching;
}

function matchHands(detections, tracks, aspect) {
  const choices = detections.map(({ wrist, label }) => [
    { track: null, cost: NEW_HAND_COST },
    ...tracks.map(track => ({
      track,
      cost: distance(wrist, track.wrist, aspect) + (label && track.label && track.label !== label ? .065 : 0),
    })).filter(choice => choice.cost < NEW_HAND_COST),
  ]);
  if (!choices.length) return [];
  let best = [];
  let cost = Infinity;
  // Match both wrists together so the first reported hand cannot steal the other hand's track.
  for (const first of choices[0]) {
    for (const second of choices[1] ?? [{ track: null, cost: 0 }]) {
      if ((first.track && first.track === second.track) || first.cost + second.cost >= cost) continue;
      best = [first.track, second.track];
      cost = first.cost + second.cost;
    }
  }
  return best;
}

export class HandGestures {
  tracks = [];
  serial = 0;

  clear() { this.tracks = []; }

  anchorPinch(track, tip) {
    track.gripAnchor = { cursor: tip, palm: track.palm };
    track.tip = tip;
  }

  update(landmarks, handedness, now, aspect) {
    const unused = new Set(this.tracks);
    for (const track of this.tracks) track.swipe = null;

    const detections = landmarks.slice(0, 2).map((raw, index) => {
      const points = raw.map(({ x, y }) => ({ x: 1 - x, y }));
      return { raw, points, wrist: points[0], label: handedness[index]?.label };
    });
    const matches = matchHands(detections, this.tracks.filter(track => now - track.seenAt <= LOST_AFTER), aspect);
    const next = detections.map(({ raw, points, wrist, label }, index) => {
      let track = matches[index];
      if (!track) {
        track = {
          id: ++this.serial, label, points, wrist, tip: points[INDEX_TIP], rawTip: points[INDEX_TIP],
          seenAt: now, pinching: false, wasPinching: true, lastSwipe: -Infinity, swipe: null,
          palm: palmCenter(points), finger: points[INDEX_TIP], pendingTip: null,
          pinchRatio: 0, gripAnchor: null, aimPauseAt: null, releasedAt: -Infinity,
          samples: 0, pinchReady: false, pinchedAt: -Infinity,
        };
      }
      const newTrack = !unused.delete(track);
      const dt = Math.max(1, now - track.seenAt);
      const blend = 1 - Math.exp(-Math.min(dt, 55) / 36);
      let rawTip = points[INDEX_TIP];
      const previousTip = track.tip;
      const previousRawTip = track.rawTip;
      const wasPinching = track.pinching;
      track.wasPinching = newTrack || wasPinching;
      // Palm dimensions stay more stable than the fingers when the user pinches.
      const palmLength = distance(wrist, points[9], aspect);
      const palmWidth = distance(points[5], points[17], aspect);
      const palmSpan = Math.hypot(palmLength, palmWidth) / Math.SQRT2;
      track.palmSpan = palmSpan >= .018 ? palmSpan : null;
      const depth = raw[INDEX_TIP].z - raw[THUMB_TIP].z;
      const gap = Math.hypot(distance(rawTip, points[THUMB_TIP], aspect), Number.isFinite(depth) ? depth * aspect : 0);
      const ratio = gap / Math.max(.025, palmLength, palmWidth);
      track.pinching = updatePinch(track, ratio, newTrack);
      if (!track.pinching) track.pinchedAt = -Infinity;
      else if (!track.wasPinching) track.pinchedAt = now;
      const wasPlaybackPose = track.playbackPose;
      const wasEditPose = track.editPose;
      track.playbackPose = !track.pinching && isPlaybackPose(points, aspect, palmLength);
      track.editPose = !track.pinching && !track.playbackPose ? editPose(points, aspect, palmLength) : null;
      const narrowing = track.pinchRatio >= AIM_LOCK_RATIO || track.pinchRatio - ratio >= .025;
      track.startedClosing = !newTrack && !wasPinching && narrowing && ratio < AIM_LOCK_RATIO;

      track.clapPoint = palmCenter(points);
      const palmShift = distance(track.clapPoint, track.palm, aspect);
      const tipShift = distance(rawTip, previousRawTip, aspect);
      const settling = ++track.samples <= 3;
      let correctedFirstTip = false;
      if (!newTrack && !wasPinching && !track.pinching && ratio >= AIM_PAUSE_RATIO &&
          tipShift > .075 && palmShift < tipShift * .38) {
        if (!track.pendingTip || distance(rawTip, track.pendingTip, aspect) > .042) {
          track.pendingTip = rawTip;
          rawTip = previousRawTip;
          points[INDEX_TIP] = rawTip;
        } else {
          correctedFirstTip = settling;
          track.pendingTip = null;
        }
      } else {
        track.pendingTip = null;
      }

      track.points = points.map((point, i) => interpolate(track.points[i], point, blend));
      track.palm = palmCenter(track.points);
      track.finger = track.points[INDEX_TIP];
      track.rawTip = rawTip;
      // If the next two samples agree, drop the first bad fingertip reading.
      track.tip = correctedFirstTip ? rawTip : updateCursor(track, track.palm, ratio, dt, now, wasPinching, previousTip, aspect);
      track.pinchRatio = ratio;
      track.seenAt = now;
      track.wrist = wrist;
      track.label = label ?? track.label;
      const speed = distance(rawTip, previousRawTip, aspect) * 1000 / dt;
      const closing = track.aimPauseAt !== null && now - track.aimPauseAt <= AIM_PAUSE_MS;
      if (!settling && !wasPinching && !track.pinching && !wasPlaybackPose && !track.playbackPose && !wasEditPose && !track.editPose && !closing && now - track.releasedAt >= RELEASE_BLEND_MS &&
          dt <= 100 && speed >= 1.45 && now - track.lastSwipe >= SWIPE_COOLDOWN) {
        track.lastSwipe = now;
        track.swipe = { from: previousTip, to: rawTip, speed };
      }
      return track;
    });

    for (const track of unused) {
      track.wasPinching = track.pinching;
      track.pendingPinch = false;
      if (now - track.seenAt <= LOST_AFTER) next.push(track);
    }
    this.tracks = next.sort((a, b) => a.id - b.id);
    return this.tracks;
  }
}
