import { clamp } from './spatial.js';

export function createClapGesture() {
  let approach = null;
  let near = null;
  let lastClap = -Infinity;

  function reset() {
    approach = null;
    near = null;
  }

  function trigger(now, speed) {
    reset();
    if (now - lastClap < 500) return 0;
    lastClap = now;
    return clamp(.62 + (speed - .48) * .22, .62, 1);
  }

  return {
    reset,
    update(hands, now, aspect) {
      if (hands.some(hand => hand.playbackPose || hand.editPose)) {
        reset();
        return 0;
      }
      if (hands.length !== 2 || hands.some(hand => !hand.palmSpan)) {
        // Hands can occlude one another just before contact. Only infer a clap from a tracked, fast near-pass.
        if (near && now - near.at <= 165 && hands.every(hand => near.ids.includes(hand.id))) {
          return trigger(now, near.speed);
        }
        reset();
        return 0;
      }
      const [left, right] = hands;
      const leftPalm = left.clapPoint ?? left.palm;
      const rightPalm = right.clapPoint ?? right.palm;
      const a = { x: leftPalm.x * aspect, y: leftPalm.y };
      const b = { x: rightPalm.x * aspect, y: rightPalm.y };
      const separation = Math.hypot(b.x - a.x, b.y - a.y);
      const palm = (left.palmSpan + right.palmSpan) / 2;
      if (approach && (now - approach.lastAt > 175 || approach.ids[0] !== left.id || approach.ids[1] !== right.id)) reset();

      const pinching = left.pinching || right.pinching;
      if (separation >= Math.max(palm, approach?.palm ?? 0) * 1.85) {
        near = null;
        approach = pinching ? null : { a, b, separation, palm, ids: [left.id, right.id], at: now, lastAt: now, lastDistance: separation };
        return 0;
      }
      if (!approach) return 0;
      const start = approach;
      if (now - start.at > 500) {
        reset();
        return 0;
      }
      const closing = start.lastDistance - separation;
      start.lastAt = now;
      start.lastDistance = separation;

      // Both palms must move inward. Merely moving one hand toward a still hand does not clap.
      const dx = (start.b.x - start.a.x) / start.separation;
      const dy = (start.b.y - start.a.y) / start.separation;
      const inwardA = (a.x - start.a.x) * dx + (a.y - start.a.y) * dy;
      const inwardB = (start.b.x - b.x) * dx + (start.b.y - b.y) * dy;
      const speed = 1000 * (inwardA + inwardB) / Math.max(30, now - start.at);
      const movingTogether = Math.min(inwardA, inwardB) >= start.palm * .16 && speed >= .48;
      if (movingTogether && separation <= start.palm * 1.46) return trigger(now, speed);
      // Keep the fallback only while the latest measured frame is still closing quickly.
      near = movingTogether && closing >= start.palm * .16 && separation <= start.palm * 1.72
        ? { at: now, speed, ids: start.ids } : null;
      if (pinching && !near) reset();
      return 0;
    },
  };
}
