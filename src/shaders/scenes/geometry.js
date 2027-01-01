export function buildScene({ tint, highlight }, scene, THREE, options) {
  const crystal = options.shape === 'Crystal', rings = options.shape === 'Rings';
  const object = new THREE.Group();
  const main = new THREE.MeshStandardMaterial({ metalness: 0.32, flatShading: crystal });
  const geometry = crystal ? new THREE.IcosahedronGeometry(1.25, 1)
    : rings ? new THREE.TorusGeometry(1.18, 0.094, 24, 100)
      : new THREE.TorusKnotGeometry(0.75, 0.265, 200, 32);
  object.add(new THREE.Mesh(geometry, main));
  if (rings) {
    const edge = new THREE.MeshStandardMaterial({ metalness: 0.15 });
    for (let i = 1; i <= 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.18 - i * 0.22, 0.09, 24, 100), i % 2 ? edge : main);
      ring.rotation.y = i * 0.6;
      object.add(ring);
    }
  } else {
    const wires = new THREE.LineSegments(new THREE.WireframeGeometry(geometry),
      new THREE.LineBasicMaterial({ transparent: true, opacity: crystal ? 0.7 : 0.12 }));
    wires.scale.setScalar(1.004);
    object.add(wires);
  }
  scene.add(object);
  return (time, settings) => {
    main.color.copy(tint.value);
    main.roughness = settings.detail;
    object.children[1].material.color.copy(highlight.value);
    object.rotation.set(0.35 + time * 0.31, 0.38 + time * 0.44, 0.3);
    if (rings) object.children.forEach((ring, i) => { ring.rotation.x = i * time * 0.23; });
  };
}
