const fingers = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];

export function editPose(points, aspect, palmLength) {
  if (palmLength < .035) return null;
  const dx = (points[4].x - points[2].x) * aspect;
  const dy = points[4].y - points[2].y;
  if (Math.abs(dy) < Math.max(palmLength * .40, Math.abs(dx) * 1.15)) return null;
  const distance = (a, b) => Math.hypot((points[a].x - points[b].x) * aspect, points[a].y - points[b].y);
  if (distance(2, 4) < .86 * (distance(2, 3) + distance(3, 4))) return null;
  const folded = fingers.every(([base, joint, tip]) =>
    distance(base, tip) < palmLength * .44 ||
    distance(base, tip) < .82 * (distance(base, joint) + distance(joint, tip)));
  if (!folded) return null;
  return dy < 0 ? 'add' : 'remove';
}

export function createEditGesture(apply, maxGap) {
  let candidate = null;
  let releasedAt = null;
  let result = null;

  function interrupt() {
    candidate = null;
    releasedAt = null;
  }

  return {
    interrupt,
    update(hands, blocked, selected, now) {
      const hand = hands.find(track => track.editPose);
      if (!hand || blocked) {
        candidate = null;
        if (!hands.length || hand || blocked) releasedAt = null;
        else {
          releasedAt ??= now;
          if (now - releasedAt >= 220) result = null;
        }
        return null;
      }
      releasedAt = null;
      const kind = hand.editPose;
      const target = kind === 'remove' ? selected : null;
      if (result) return { hand, message: result };
      if (kind === 'remove' && !target) {
        candidate = null;
        return { hand, message: 'Select an instrument before deleting.' };
      }
      if (candidate?.id !== hand.id || candidate.kind !== kind || candidate.target !== target || now - candidate.last > maxGap) {
        candidate = { id: hand.id, kind, target, start: now, last: now };
      }
      candidate.last = now;
      const hold = kind === 'add' ? 650 : 850;
      if (now - candidate.start >= hold) result = apply(kind, target) ?? 'Relax your fingers to reset the gesture.';
      return { hand, message: result ?? (kind === 'add' ? 'Hold thumbs up to add an instrument…' : `Hold thumbs down to delete ${target.instrument.name}…`) };
    },
  };
}
