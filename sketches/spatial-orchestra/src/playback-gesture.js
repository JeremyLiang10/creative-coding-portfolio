const holdMs = 550;
const releaseMs = 220;

export function isPlaybackPose(points, aspect, palmLength) {
  if (palmLength < .035) return false;
  const distance = (a, b) => Math.hypot((points[a].x - points[b].x) * aspect, points[a].y - points[b].y);
  const extended = (base, joint, tip) => distance(base, tip) > .83 * (distance(base, joint) + distance(joint, tip))
    && distance(0, tip) > distance(0, joint) + .22 * palmLength;
  const folded = (joint, tip) => distance(0, tip) < distance(0, joint) + .08 * palmLength;
  return extended(5, 6, 8) && extended(9, 10, 12) && folded(14, 16) && folded(18, 20)
    && distance(8, 12) > .27 * palmLength;
}

export function createPlaybackGesture(onToggle, maxGap) {
  let candidate = null;
  let neutralAt = null;
  let lastAt = -Infinity;
  let message = null;
  return {
    update(hands, blocked, now) {
      const hand = !blocked && hands.find(track => track.playbackPose);
      if (!hand) {
        candidate = null;
        if (!hands.length || hands.some(track => track.playbackPose)) neutralAt = null;
        else if (neutralAt === null) neutralAt = now;
        else if (now - neutralAt >= releaseMs) message = null;
        return null;
      }
      neutralAt = null;
      if (candidate?.id !== hand.id || now - lastAt > maxGap) candidate = { id: hand.id, at: now };
      lastAt = now;
      if (!message && now - candidate.at >= holdMs) message = onToggle() ?? 'Relax your fingers to reset the gesture.';
      return { hand, message: message ?? 'Hold the V sign to toggle playback…' };
    },
    interrupt() {
      candidate = null;
      neutralAt = null;
    },
  };
}
