// ---------------------------------------------------------------------------
// Scale bar
// ---------------------------------------------------------------------------

export function createScaleBar(camera, controls) {
  const el = document.createElement('div');
  el.id = 'scalebar';
  const label = document.createElement('span');
  label.id = 'scalebar-label';
  const line = document.createElement('div');
  line.id = 'scalebar-line';
  el.append(label, line);
  document.body.appendChild(el);

  function update() {
    const dist = camera.position.distanceTo(controls.target);
    const fovRad = camera.fov * (Math.PI / 180);
    const unitsPerPx = (2 * dist * Math.tan(fovRad / 2)) / window.innerHeight;
    const rawUnits = 100 * unitsPerPx;
    const mag  = Math.pow(10, Math.floor(Math.log10(rawUnits)));
    const n    = rawUnits / mag;
    const nice = n >= 5 ? 5 * mag : n >= 2 ? 2 * mag : mag;
    line.style.width = Math.round(nice / unitsPerPx) + 'px';
    label.textContent = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`;
  }

  controls.addEventListener('change', update);
  window.addEventListener('resize', update);
  update();
}
