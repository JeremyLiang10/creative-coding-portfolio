import { clamp } from './spatial.js';

const bones = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [17, 0],
];

export function wireframePoints(track, anchor, width, height, aspect) {
  // Use uniform proportions even on a wide display. The index stays on the actual aim point.
  const palmPixels = Math.hypot((track.points[9].x - track.points[0].x) * aspect,
    track.points[9].y - track.points[0].y);
  const size = clamp(Math.min(width, height) * .078, 27, 59);
  const scale = clamp(size / Math.max(.03, palmPixels), 145, Math.min(width, height) * 1.92);
  const origin = track.points[8];
  return track.points.map(point => ({
    x: anchor.x + (point.x - origin.x) * aspect * scale,
    y: anchor.y + (point.y - origin.y) * scale,
  }));
}

export function createHandWireframe(canvas) {
  const ctx = canvas.getContext('2d');
  let enabled = false;
  let width = 0;
  let height = 0;
  let dpi = 0;
  return {
    get enabled() { return enabled; },
    setEnabled(value) {
      enabled = value;
      canvas.hidden = !enabled;
      if (!enabled) ctx.clearRect(0, 0, width, height);
    },
    draw(hands, aspect = 1, rect) {
      if (!enabled) return;
      if (!hands.length) {
        ctx.clearRect(0, 0, width, height);
        return;
      }
      const ratio = Math.min(window.devicePixelRatio || 1, 1.75);
      if (width !== rect.width || height !== rect.height || dpi !== ratio) {
        width = rect.width;
        height = rect.height;
        dpi = ratio;
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const { track, position, primary, phase, confidence } of hands) {
        const points = wireframePoints(track, position, width, height, aspect);
        const pinched = track.pinching;
        ctx.globalAlpha = confidence * (primary ? .92 : .66);
        ctx.strokeStyle = primary ? (pinched ? '#eafff8' : '#95eddb') : '#9dc8ff';
        ctx.lineWidth = pinched ? 1.8 : 1.25;
        ctx.beginPath();
        for (const [a, b] of bones) {
          ctx.moveTo(points[a].x, points[a].y);
          ctx.lineTo(points[b].x, points[b].y);
        }
        ctx.stroke();

        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        for (const { x, y } of points) {
          ctx.moveTo(x + 1.75, y);
          ctx.arc(x, y, 1.75, 0, Math.PI * 2);
        }
        ctx.fill();

        if (primary) {
          ctx.beginPath();
          ctx.arc(position.x, position.y, phase === 'held' ? 8 : 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    },
  };
}
