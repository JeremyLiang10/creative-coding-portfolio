import * as T from '../vendor/three.module.min.js';

function solid(shape, depth, bevel) {
  return new T.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 12,
  }).translate(0, 0, -depth / 2);
}

function polygon(points) {
  return new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)));
}

function guitarBody() {
  const shape = new T.Shape();
  shape.moveTo(0, -.55);
  shape.bezierCurveTo(.40, -.55, .47, -.27, .30, -.15);
  shape.bezierCurveTo(.19, -.065, .23, .025, .28, .075);
  shape.bezierCurveTo(.40, .22, .30, .37, .078, .36);
  shape.lineTo(.058, .81);
  shape.lineTo(.092, .84);
  shape.lineTo(.100, .985);
  shape.quadraticCurveTo(0, 1.035, -.100, .985);
  shape.lineTo(-.092, .84);
  shape.lineTo(-.058, .81);
  shape.lineTo(-.078, .36);
  shape.bezierCurveTo(-.30, .37, -.40, .22, -.28, .075);
  shape.bezierCurveTo(-.23, .025, -.19, -.065, -.30, -.15);
  shape.bezierCurveTo(-.47, -.27, -.40, -.55, 0, -.55);
  shape.closePath();
  return solid(shape, .20, .016).translate(0, -.14, 0);
}

const silver = 0xe4f1ff;
const triangle = [[0, .36], [-.34, -.23], [.34, -.23]];
const shapes = {
  keys: () => new T.SphereGeometry(.32, 32, 24),
  drum: () => solid(polygon([[-.25, -.25], [.25, -.25], [.25, .25], [-.25, .25]]), .49, .037),
  bass: () => solid(polygon(triangle), .28, .036),
  chord: () => new T.OctahedronGeometry(.43).scale(.91, 1.3, .91).rotateY(Math.PI / 4),
  guitar: guitarBody,
  guzheng: () => solid(polygon([
    [-.68, -.18], [-.57, -.25], [.58, -.22], [.73, -.14], [.73, .14], [.58, .22], [-.57, .25], [-.68, .18],
  ]), .18, .025).rotateX(-Math.PI / 2),
};

function circle(radius, height, transform = point => point) {
  return Array.from({ length: 49 }, (_, i) => {
    const angle = i * Math.PI / 24;
    return transform(new T.Vector3(Math.cos(angle) * radius, height, Math.sin(angle) * radius));
  });
}

export function createInstrumentModel(stage, type, color) {
  const mesh = new T.Mesh(shapes[type](), new T.MeshStandardMaterial({
    color: type === 'guzheng' ? 0xa1643c : color.clone().multiplyScalar(.64),
    emissive: color, emissiveIntensity: .18, metalness: .26, roughness: .37,
    flatShading: type === 'chord',
  }));
  const details = new T.Group();
  mesh.add(details);
  const addLine = (points, color = silver, opacity = .43) => {
    const line = stage.line(points.map(p => p.isVector3 ? p : new T.Vector3(...p)), color, opacity);
    details.add(line);
    return line;
  };

  if (type === 'keys') {
    for (const y of [-.16, 0, .16]) addLine(circle(Math.sqrt(.324 ** 2 - y ** 2), y));
    addLine(circle(.325, 0, point => point.applyAxisAngle(new T.Vector3(0, 0, 1), .62)), silver, .62);
  }
  if (type === 'drum') {
    for (let face = 0; face < 4; face++) {
      const angle = face * Math.PI / 2;
      for (const y of [-.12, 0, .12]) {
        addLine([[-.15, y, .251], [.15, y, .251]].map(coords =>
          new T.Vector3(...coords).applyAxisAngle(new T.Vector3(0, 1, 0), angle)), 0xffd3a0, .62);
      }
    }
  }
  if (type === 'bass') {
    for (const side of [-1, 1]) {
      const corners = triangle.map(([x, y]) => [x * .65, y * .65 - .016, .144 * side]);
      addLine([...corners, corners[0]], 0xb4ffe7, .68);
    }
  }
  if (type === 'chord') {
    const corners = Array.from({ length: 5 }, (_, i) => {
      const angle = Math.PI / 4 + i * Math.PI / 2;
      return [Math.cos(angle) * .399, 0, Math.sin(angle) * .399];
    });
    addLine(corners, 0xece0ff, .8);
  }
  if (type === 'guitar') {
    for (const side of [-1, 1]) {
      const z = side * .104;
      const hole = new T.Mesh(new T.CircleGeometry(.103, 32), new T.MeshBasicMaterial({
        color: 0x3a2122, side: T.DoubleSide,
      }));
      hole.position.set(0, -.084, z);
      details.add(hole);
      addLine(circle(.122, 0, point => new T.Vector3(point.x, point.z - .084, z + side * .004)), 0xffd7ba, .82);
      for (let i = 0; i < 8; i++) {
        const y = .20 + i * .061;
        addLine([[-.056, y, z], [.056, y, z]], 0xf6c8ac, .66);
      }
      for (const x of [-.036, -.021, -.007, .007, .021, .036]) {
        addLine([[x, -.43, z + side * .006], [x * .9, .76, z + side * .006]], 0xffe9cb, .72);
      }
      addLine([[-.11, -.435, z], [.11, -.435, z]], 0x632d27, .92);
    }
  }

  if (type === 'guzheng') {
    for (let index = 0; index < 11; index++) {
      const z = -.165 + index * .033;
      const bridge = .13 - index * .031;
      const stringColor = index % 5 === 2 ? 0xa2e5b4 : 0xffe6b2;
      addLine([[-.59, .103, z], [bridge, .159, z], [.65, .103, z]], stringColor, .85);
      addLine([[bridge - .028, .093, z], [bridge, .159, z], [bridge + .028, .093, z]], 0xe2ac68, .89);
    }
    for (const x of [-.59, .65]) addLine([[x, .104, -.173], [x, .104, .173]], 0xffddb0, .89);
  }

  const edges = new T.LineSegments(new T.EdgesGeometry(mesh.geometry, 23), new T.LineBasicMaterial({
    color: silver, transparent: true, opacity: .23, depthWrite: false,
  }));
  mesh.add(edges);
  return { mesh, edges };
}
