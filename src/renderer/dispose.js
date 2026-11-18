// Free the GPU resources of a scene subtree: geometries, materials and the
// textures they reference. Calls `userData.controller.dispose()` where a
// group holds resources outside its current materials (e.g. a terrain
// texture kept while texturing is switched off).

export function disposeObject(root) {
  if (!root) return;
  root.traverse(obj => {
    obj.geometry?.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      for (const value of Object.values(m)) if (value?.isTexture) value.dispose();
      m.dispose();
    }
    obj.userData?.controller?.dispose?.();
  });
}
