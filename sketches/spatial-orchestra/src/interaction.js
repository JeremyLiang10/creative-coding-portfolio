import * as T from '../vendor/three.module.min.js';
import { clamp, MAX_HEIGHT, MIN_HEIGHT, RADIUS, TAU, VOLUME_KNOB_SWEEP } from './spatial.js';
import { moveObject } from './sound-objects.js';

export function bindInteraction(stage, actions, picker) {
  const { canvas, camera } = stage;
  const plane = new T.Plane(new T.Vector3(0, 1, 0));
  const point = new T.Vector3();
  const offset = new T.Vector3();
  const horizontal = new T.Vector3();
  const cooldown = new WeakMap();
  let press = null;
  let previous = null;
  let contact = null;

  const { cast, pick, pickDeckControl, volumeAngle } = picker;

  function resetSweep() {
    previous = null;
    contact = null;
  }

  function endPress() {
    if (!press) return;
    const id = press.id;
    if (press.kind === 'drag') actions.drag(null);
    press = null;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    actions.hover(null);
    resetSweep();
    canvas.style.cursor = '';
    canvas.title = '';
  }

  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('pointerdown', event => {
    if (press || ![0, 2].includes(event.button)) return;
    actions.useMouse?.(true);
    const tool = actions.tool();
    const { clientX: x, clientY: y, pointerId: id, timeStamp: time } = event;
    const rect = canvas.getBoundingClientRect();
    const control = event.button === 0 ? pickDeckControl(x, y, rect) : null;
    if (control) {
      if (control === 'volume') {
        press = { id, kind: control, angle: volumeAngle(x, y, rect), volume: actions.getVolume() };
      } else {
        press = { id, kind: control, downX: x, downY: y, moved: false };
      }
      canvas.setPointerCapture(id);
      canvas.style.cursor = control === 'volume' ? 'grabbing' : 'pointer';
      actions.hover(null);
      resetSweep();
      return;
    }
    const object = event.button === 0 ? pick(x, y, rect) : null;
    actions.hover(object);
    let kind = 'idle';
    if (event.button === 2 || (!object && tool !== 'pluck')) kind = 'orbit';
    if (object && tool === 'touch') kind = 'tap';
    if (object && tool === 'arrange') {
      kind = 'drag';
      plane.constant = -object.position.y;
      offset.set(0, 0, 0);
      if (cast(x, y, rect).intersectPlane(plane, point)) offset.copy(object.position).sub(point);
      actions.select(object);
      actions.drag(object);
    } else if (!object && tool === 'arrange' && event.button === 0) {
      actions.select(null);
    }

    press = { id, object, kind, x, y, downX: x, downY: y, time, vertical: event.shiftKey, moved: false };
    canvas.setPointerCapture(id);
    canvas.style.cursor = kind === 'drag' || kind === 'orbit' ? 'grabbing' : 'crosshair';
    resetSweep();
  });

  canvas.addEventListener('pointermove', event => {
    const { clientX: x, clientY: y, timeStamp: time } = event;
    if (press) {
      if (press.id !== event.pointerId) return;
      const rect = canvas.getBoundingClientRect();
      if (press.kind === 'volume') {
        const angle = volumeAngle(x, y, rect);
        if (angle !== null && press.angle !== null) {
          const turn = T.MathUtils.euclideanModulo(angle - press.angle + Math.PI, TAU) - Math.PI;
          press.volume = clamp(press.volume + turn / VOLUME_KNOB_SWEEP, 0, 1);
          actions.volume(press.volume);
        }
        press.angle = angle;
        return;
      }
      if (Math.hypot(x - press.downX, y - press.downY) > 5) press.moved = true;
      if (press.kind === 'drag' && press.moved) {
        const object = press.object;
        let { x: nextX, y: nextY, z: nextZ } = object.position;
        if (event.shiftKey) {
          const unitsPerPixel = 2 * camera.position.distanceTo(object.position)
            * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / rect.height;
          nextY = clamp(nextY - (y - press.y) * unitsPerPixel, MIN_HEIGHT, MAX_HEIGHT);
        } else {
          plane.constant = -nextY;
          if (cast(x, y, rect).intersectPlane(plane, point)) {
            if (press.vertical) offset.copy(object.position).sub(point);
            horizontal.set(point.x + offset.x, 0, point.z + offset.z).clampLength(0, RADIUS);
            nextX = horizontal.x;
            nextZ = horizontal.z;
          }
        }
        moveObject(object, nextX, nextY, nextZ, (time - press.time) / 1000);
        actions.changed();
        press.vertical = event.shiftKey;
      } else if (press.kind === 'orbit' && press.moved) {
        stage.orbit(x - press.x, y - press.y);
      }
      Object.assign(press, { x, y, time });
      return;
    }

    if (actions.useMouse?.(false) === false) return;
    const rect = canvas.getBoundingClientRect();
    const control = pickDeckControl(x, y, rect);
    if (control) {
      actions.hover(null);
      canvas.style.cursor = control === 'volume' ? 'grab' : 'pointer';
      canvas.title = control === 'volume' ? 'Volume · Turn clockwise or scroll' : actions.playbackLabel();
      resetSweep();
      return;
    }
    canvas.title = '';
    const hovered = pick(x, y, rect);
    actions.hover(hovered);
    const tool = actions.tool();
    canvas.style.cursor = tool === 'pluck' ? 'crosshair' : hovered ? (tool === 'touch' ? 'pointer' : 'grab') : '';
    if (tool === 'pluck' && event.buttons === 0 && previous) {
      const dx = x - previous.x;
      const dy = y - previous.y;
      const distance = Math.hypot(dx, dy);
      const elapsed = time - previous.time;
      const speed = distance / Math.max(12, elapsed) * 1000 / Math.max(360, Math.min(rect.width, rect.height));
      if (elapsed < 140 && speed > .65 && distance > 2) {
        // Sample the whole stroke so a fast pointer can cross a small object between events.
        const samples = Math.min(80, Math.ceil(distance / 7));
        for (let step = 1; step <= samples; step++) {
          const fraction = step / samples;
          const hit = pick(previous.x + dx * fraction, previous.y + dy * fraction, rect);
          if (hit && hit !== contact && time - (cooldown.get(hit) ?? -Infinity) >= 280) {
            cooldown.set(hit, time);
            const strength = clamp(.30 + (speed - .65) * .24, .30, 1);
            const impulse = new T.Vector3(dx, -dy, 0).normalize().applyQuaternion(camera.quaternion);
            hit.springVelocity.addScaledVector(impulse, 2 + 7 * strength).clampLength(0, 10);
            actions.play(hit, strength, 'pluck');
          }
          contact = hit;
        }
      }
    }
    previous = event.buttons === 0 ? { x, y, time } : null;
    contact = hovered;
  });

  canvas.addEventListener('pointerup', event => {
    if (press?.id !== event.pointerId) return;
    if (press.kind === 'tonearm' && !press.moved &&
        Math.hypot(event.clientX - press.downX, event.clientY - press.downY) <= 5 &&
        pickDeckControl(event.clientX, event.clientY, canvas.getBoundingClientRect()) === 'tonearm') {
      actions.transport();
    }
    if (press.kind === 'tap' && !press.moved) {
      const hit = pick(event.clientX, event.clientY, canvas.getBoundingClientRect());
      if (hit === press.object) actions.play(hit, .86, 'touch');
    }
    if (press.kind === 'drag' && press.moved) actions.place(press.object);
    endPress();
    if (event.pointerType === 'mouse') {
      actions.hover(pick(event.clientX, event.clientY, canvas.getBoundingClientRect()));
    }
  });
  canvas.addEventListener('pointercancel', endPress);
  canvas.addEventListener('lostpointercapture', endPress);
  canvas.addEventListener('pointerleave', () => {
    resetSweep();
    canvas.title = '';
    actions.hover(null);
  });
  window.addEventListener('blur', () => {
    endPress();
    resetSweep();
    actions.hover(null);
  });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    if (press?.kind === 'volume') return;
    actions.useMouse?.(true);
    const rect = canvas.getBoundingClientRect();
    if (pickDeckControl(event.clientX, event.clientY, rect) === 'volume') {
      actions.volume(actions.getVolume() - Math.sign(event.deltaY) * .01);
      return;
    }
    stage.zoom(event.deltaY);
    resetSweep();
  }, { passive: false });

  return {
    get busy() { return press !== null; },
    reset() { endPress(); resetSweep(); canvas.style.cursor = ""; },
  };
}
