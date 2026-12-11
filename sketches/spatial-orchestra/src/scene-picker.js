import * as T from '../vendor/three.module.min.js';

export function createScenePicker(camera, meshes, deckControls = []) {
  const raycaster = new T.Raycaster();
  const pointer = new T.Vector2();
  const hits = [];
  const volumeKnob = deckControls.find(part => part.userData.deckControl === 'volume');
  const knobCenter = new T.Vector3();
  const knobSurface = new T.Plane(new T.Vector3(0, 1, 0));
  const knobPoint = new T.Vector3();
  if (volumeKnob) {
    volumeKnob.getWorldPosition(knobCenter);
    knobCenter.y += volumeKnob.geometry.parameters.height / 2;
    knobSurface.constant = -knobCenter.y;
  }

  function cast(x, y, rect) {
    pointer.set((x - rect.left) / rect.width * 2 - 1, 1 - (y - rect.top) / rect.height * 2);
    raycaster.setFromCamera(pointer, camera);
    return raycaster.ray;
  }

  return {
    cast,
    pick(x, y, rect) {
      cast(x, y, rect);
      hits.length = 0;
      raycaster.intersectObjects(meshes, false, hits);
      return hits[0]?.object.userData.soundObject ?? null;
    },
    pickDeckControl(x, y, rect) {
      cast(x, y, rect);
      hits.length = 0;
      raycaster.intersectObjects(deckControls, false, hits);
      const control = hits[0];
      if (!control) return null;
      hits.length = 0;
      raycaster.intersectObjects(meshes, false, hits);
      return !hits.length || control.distance < hits[0].distance ? control.object.userData.deckControl : null;
    },
    volumeAngle(x, y, rect) {
      if (!volumeKnob || !cast(x, y, rect).intersectPlane(knobSurface, knobPoint)) return null;
      const dx = knobPoint.x - knobCenter.x;
      const dz = knobPoint.z - knobCenter.z;
      return Math.hypot(dx, dz) < .13 ? null : Math.atan2(dz, dx);
    },
  };
}
