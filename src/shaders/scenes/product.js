// A small insulated flask on a stepped turntable, built entirely from geometry.
export function buildScene({ base, tint, highlight }, scene, THREE) {
  const flask = new THREE.Group();
  const enamel = new THREE.MeshStandardMaterial({ roughness: 0.34 });
  const rubber = new THREE.MeshStandardMaterial({ roughness: 0.74 });
  const trim = new THREE.MeshStandardMaterial({ roughness: 0.24, metalness: 0.54 });
  function piece(geometry, material, y, parent = flask) {
    const part = new THREE.Mesh(geometry, material);
    part.position.y = y;
    parent.add(part);
    return part;
  }
  function band(radius, height, material, y, parent) {
    return piece(new THREE.CylinderGeometry(radius, radius, height, 80), material, y, parent);
  }
  const profile = [
    [0, -1.1], [0.41, -1.1], [0.458, -1.078], [0.472, -1.03], [0.472, 0.49],
    [0.468, 0.56], [0.444, 0.62], [0.373, 0.71], [0.355, 0.77], [0.355, 0.84], [0, 0.84],
  ];
  piece(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 96), enamel, 0);
  band(0.473, 0.04, trim, -0.984);
  band(0.368, 0.062, trim, 0.805);
  band(0.383, 0.034, rubber, 0.85);
  band(0.408, 0.25, rubber, 0.987);
  band(0.407, 0.022, trim, 1.106);
  const knurl = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.009, 0.009, 0.18, 6), rubber, 68);
  for (let i = 0; i < knurl.count; i++) {
    const a = i * Math.PI * 2 / knurl.count;
    knurl.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0.408 * Math.cos(a), 0.982, 0.408 * Math.sin(a)));
  }
  flask.add(knurl);
  piece(new THREE.TorusGeometry(0.228, 0.052, 16, 48, Math.PI), rubber, 1.116);
  piece(new THREE.TorusGeometry(0.096, 0.012, 8, 40), trim, 0.17).position.z = 0.468;
  piece(new THREE.OctahedronGeometry(0.054), trim, 0.17).position.z = 0.47;
  flask.position.y = -0.04;
  scene.add(flask);
  band(1.14, 0.2, rubber, -1.24, scene);
  band(1.146, 0.022, trim, -1.29, scene);
  band(1.06, 0.06, rubber, -1.37, scene);
  const shadow = new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.25 });
  band(0.5, 0.003, shadow, -1.14, scene);
  return (time, settings) => {
    enamel.color.copy(tint.value);
    enamel.metalness = settings.detail;
    rubber.color.copy(base.value).lerp(tint.value, 0.08);
    trim.color.copy(highlight.value);
    flask.rotation.y = time * 0.58 - 0.22;
  };
}
