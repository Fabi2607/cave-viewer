import * as THREE from 'three';

// Coordinate system (after survex3d conversion):
//   +X = East, +Y = Up, -Z = North

const SIZE_PX = 96;

const _dir = new THREE.Vector3();

export function createOrientationGizmo(renderer, mainCamera, controls) {
  const gScene = new THREE.Scene();

  // Orthographic camera — rotation mirrors main camera each frame
  const gCamera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 10);
  gCamera.position.set(0, 0, 5);

  // Background disc
  const bgGeo = new THREE.CircleGeometry(1.85, 32);
  const bgMat = new THREE.MeshBasicMaterial({
    color: 0x1a1a1a,
    transparent: true,
    opacity: 0.65,
    depthTest: false,
  });
  const bg = new THREE.Mesh(bgGeo, bgMat);
  bg.renderOrder = -1;
  gScene.add(bg);

  // Axis arrows: E (+X), U (+Y), N (-Z)
  const axesDefs = [
    { dir: new THREE.Vector3(1, 0, 0),  color: 0xff5555 },
    { dir: new THREE.Vector3(0, 1, 0),  color: 0x55ff55 },
    { dir: new THREE.Vector3(0, 0, -1), color: 0x55ccff },
  ];
  for (const { dir, color } of axesDefs) {
    gScene.add(new THREE.ArrowHelper(dir, new THREE.Vector3(), 1.25, color, 0.35, 0.2));
  }

  // Canvas-texture sprites for axis labels
  function makeSprite(text, cssColor) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.font = 'bold 46px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = cssColor;
    ctx.fillText(text, 32, 34);
    const mat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(0.55, 0.55, 1);
    return sprite;
  }

  const labelDefs = [
    { pos: new THREE.Vector3( 1.65,  0,     0    ), text: 'E', color: '#ff8888' },
    { pos: new THREE.Vector3( 0,     1.65,  0    ), text: 'U', color: '#88ff88' },
    { pos: new THREE.Vector3( 0,     0,    -1.65 ), text: 'N', color: '#88ddff' },
  ];
  for (const { pos, text, color } of labelDefs) {
    const sprite = makeSprite(text, color);
    sprite.position.copy(pos);
    gScene.add(sprite);
  }

  function render() {
    // Orbit gizmo camera around its origin, mirroring the main camera's view direction
    _dir.subVectors(mainCamera.position, controls.target).normalize();
    gCamera.position.copy(_dir).multiplyScalar(5);
    gCamera.up.copy(mainCamera.up);
    gCamera.lookAt(0, 0, 0);
    // Keep the background disc facing the camera, behind the axes
    bg.quaternion.copy(gCamera.quaternion);
    bg.position.copy(_dir).multiplyScalar(-2);

    // setViewport/setScissor expect logical (CSS) pixels — clientWidth already accounts for DPR
    const w = renderer.domElement.clientWidth;
    const h = renderer.domElement.clientHeight;
    const left   = w - SIZE_PX - 8;
    const bottom = 8;

    renderer.setViewport(left, bottom, SIZE_PX, SIZE_PX);
    renderer.setScissor(left, bottom, SIZE_PX, SIZE_PX);
    renderer.setScissorTest(true);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(gScene, gCamera);
    renderer.autoClear = true;

    renderer.setViewport(0, 0, w, h);
    renderer.setScissor(0, 0, w, h);
    renderer.setScissorTest(false);
  }

  return { render };
}
