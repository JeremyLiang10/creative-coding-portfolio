import * as T from '../vendor/three.module.min.js';

const across = new T.Vector3();
const tangent = new T.Vector3();
const flatNormal = new T.Vector3(0, 0, 1);

// Lines in WebGL are typically one pixel wide. A strip gives each wave a real width.
export function createWaveStroke(count, { color, width }, closed = false) {
  const points = new T.BufferAttribute(new Float32Array(count * 3), 3);
  const vertices = new T.BufferAttribute(new Float32Array(count * 6), 3).setUsage(T.DynamicDrawUsage);
  const geometry = new T.BufferGeometry().setAttribute('position', vertices);
  const indices = [];
  for (let i = 0; i < count - 1; i++) {
    const edge = i * 2;
    indices.push(edge, edge + 1, edge + 2, edge + 1, edge + 3, edge + 2);
  }
  geometry.setIndex(indices);
  const stroke = new T.Mesh(geometry, new T.MeshBasicMaterial({
    color, toneMapped: false, side: T.DoubleSide, transparent: true,
    opacity: 0, depthWrite: false, forceSinglePass: true,
  }));
  stroke.frustumCulled = false;
  stroke.userData = { points, width, closed };
  return stroke;
}

export function updateWaveStroke(stroke, normal = flatNormal) {
  const { points, width, closed } = stroke.userData;
  const vertices = stroke.geometry.attributes.position;
  const last = points.count - 1;
  for (let i = 0; i <= last; i++) {
    const before = i === 0 ? (closed ? last - 1 : 0) : i - 1;
    const after = i === last ? (closed ? 1 : last) : i + 1;
    tangent.set(points.getX(after) - points.getX(before), points.getY(after) - points.getY(before),
      points.getZ(after) - points.getZ(before));
    across.crossVectors(normal, tangent).normalize().multiplyScalar(width / 2);
    const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
    vertices.setXYZ(i * 2, x + across.x, y + across.y, z + across.z);
    vertices.setXYZ(i * 2 + 1, x - across.x, y - across.y, z - across.z);
  }
  vertices.needsUpdate = true;
}
