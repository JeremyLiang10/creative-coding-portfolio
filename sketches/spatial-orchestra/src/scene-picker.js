import * as T from '../vendor/three.module.min.js';

export function createScenePicker(camera, meshes) {
  const raycaster = new T.Raycaster();
  const pointer = new T.Vector2();
  const hits = [];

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
  };
}
