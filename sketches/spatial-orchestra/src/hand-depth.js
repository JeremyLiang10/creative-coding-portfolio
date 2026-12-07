import { clamp, RADIUS } from './spatial.js';

const deadZone = .025;
const sensitivity = 22;
const smoothingMs = 82;

export function createGripDepth(initialSpan) {
  let anchor = initialSpan;
  let previous = initialSpan;
  let older = initialSpan;
  let base = 0;
  let depth = 0;
  let paused = false;

  return {
    update(span, elapsed, scaling) {
      if (scaling || paused || !anchor) {
        // Only rebase for scaling or the first valid span. A slow camera frame can still belong to the same grip.
        anchor = previous = older = span;
        base = depth;
        paused = scaling;
        return depth;
      }
      if (!span) return depth;

      // The median of three camera samples rejects a single bad landmark frame.
      const stable = clamp(span, Math.min(older, previous), Math.max(older, previous));
      older = previous;
      previous = span;
      // A smaller palm image pulls the object toward the viewer.
      const relative = Math.log(stable / anchor);
      const travel = Math.sign(relative) * Math.max(0, Math.abs(relative) - deadZone) * sensitivity;
      const target = clamp(base + travel, -2 * RADIUS, 2 * RADIUS);
      depth += (target - depth) * (1 - Math.exp(-Math.min(elapsed, 85) / smoothingMs));
      return depth;
    },
  };
}
