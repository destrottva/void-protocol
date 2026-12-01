// Libère la mémoire graphique d'un objet et de ses descendants.

export function disposeObject(root) {
  root.removeFromParent();
  root.traverse((object) => {
    object.geometry?.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material) continue;
      material.map?.dispose();
      material.emissiveMap?.dispose();
      material.dispose();
    }
  });
}
