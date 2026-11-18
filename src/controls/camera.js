import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * @param {() => void} requestRender  schedules a frame (the viewer renders on demand)
 */
export function createCamera(renderer, scene, requestRender = () => {}) {
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 50000);
  camera.position.set(0, 0, 100);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  // Center-of-rotation indicator: three perpendicular circles that fade in/out
  const indicatorMat = new THREE.LineBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0, depthTest: false,
  });
  const indicatorGroup = new THREE.Group();
  indicatorGroup.renderOrder = 999;

  function makeCircleGeo() {
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0));
    }
    return new THREE.BufferGeometry().setFromPoints(pts);
  }

  const circleXZ = new THREE.LineLoop(makeCircleGeo(), indicatorMat);
  circleXZ.rotation.x = Math.PI / 2;
  const circleYZ = new THREE.LineLoop(makeCircleGeo(), indicatorMat);
  circleYZ.rotation.y = Math.PI / 2;
  const circleXY = new THREE.LineLoop(makeCircleGeo(), indicatorMat);
  indicatorGroup.add(circleXY, circleXZ, circleYZ);
  scene.add(indicatorGroup);

  let indicatorTarget = 0;
  let indicatorTimer = null;

  controls.addEventListener('change', requestRender);
  controls.addEventListener('start', () => {
    clearTimeout(indicatorTimer);
    indicatorTimer = null;
    indicatorTarget = 0.75;
    requestRender();
  });
  controls.addEventListener('end', () => {
    clearTimeout(indicatorTimer);
    indicatorTimer = setTimeout(() => { indicatorTarget = 0; requestRender(); }, 800);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    requestRender();
  });

  function fitToBox(box) {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    const maxDim = Math.max(size.x, size.y, size.z);
    const fov = camera.fov * (Math.PI / 180);
    const dist = (maxDim / 2) / Math.tan(fov / 2) * 1.4;

    controls.target.copy(center);
    camera.position.set(center.x, center.y, center.z + dist);
    camera.near = dist * 0.001;
    camera.far = dist * 10;
    camera.updateProjectionMatrix();
    controls.update();
  }

  function setPlanView(box) {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const maxDim = Math.max(size.x, size.z);
    const fov = camera.fov * (Math.PI / 180);
    const dist = (maxDim / 2) / Math.tan(fov / 2) * 1.4;

    controls.target.copy(center);
    camera.position.set(center.x, center.y + dist, center.z);
    camera.up.set(0, 0, -1);
    camera.updateProjectionMatrix();
    controls.update();
  }

  function setElevationView(box) {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y);
    const fov = camera.fov * (Math.PI / 180);
    const dist = (maxDim / 2) / Math.tan(fov / 2) * 1.4;

    controls.target.copy(center);
    camera.position.set(center.x, center.y, center.z + dist);
    camera.up.set(0, 1, 0);
    camera.updateProjectionMatrix();
    controls.update();
  }

  // Orthographic camera — frustum derived from perspective camera each frame
  const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50000);
  let isOrtho = true;   // default view mode; toggled with O / the Persp|Ortho switch

  function getActiveCamera() {
    return isOrtho ? orthoCamera : camera;
  }

  function syncOrtho() {
    if (!isOrtho) return;
    const dist = Math.max(camera.position.distanceTo(controls.target), 0.01);
    const fovRad = camera.fov * (Math.PI / 180);
    const h = 2 * Math.tan(fovRad / 2) * dist;
    const w = h * camera.aspect;
    orthoCamera.left   = -w / 2;
    orthoCamera.right  =  w / 2;
    orthoCamera.top    =  h / 2;
    orthoCamera.bottom = -h / 2;
    orthoCamera.near   = camera.near;
    orthoCamera.far    = camera.far;
    orthoCamera.position.copy(camera.position);
    orthoCamera.quaternion.copy(camera.quaternion);
    orthoCamera.up.copy(camera.up);
    orthoCamera.updateProjectionMatrix();
  }

  function toggleOrtho() {
    isOrtho = !isOrtho;
    syncOrtho();
    requestRender();
    return isOrtho;
  }

  let boundingBox = null;

  function setBoundingBox(box) {
    boundingBox = box;
    fitToBox(box);
    requestRender();
  }

  window.addEventListener('keydown', (e) => {
    if (!boundingBox) return;
    if (e.target !== document.body && e.target.tagName !== 'CANVAS') return;
    switch (e.key.toUpperCase()) {
      case 'P': camera.up.set(0, 0, -1); setPlanView(boundingBox); break;
      case 'E': camera.up.set(0, 1, 0); setElevationView(boundingBox); break;
      case 'R': camera.up.set(0, 1, 0); fitToBox(boundingBox); break;
      default: return;
    }
    requestRender();
  });

  function setView(name) {
    if (!boundingBox) return;
    switch (name) {
      case 'plan':      camera.up.set(0, 0, -1); setPlanView(boundingBox); break;
      case 'elevation': camera.up.set(0, 1, 0); setElevationView(boundingBox); break;
      case 'reset':     camera.up.set(0, 1, 0); fitToBox(boundingBox); break;
    }
    requestRender();
  }

  /** Advance one frame; returns true while the camera or indicator is still animating. */
  function update() {
    const moving = controls.update();   // true while damping is still settling
    syncOrtho();

    indicatorGroup.position.copy(controls.target);
    const dist = Math.max(camera.position.distanceTo(controls.target), 0.01);
    indicatorGroup.scale.setScalar(dist * 0.04);
    const fade = indicatorTarget - indicatorMat.opacity;
    if (Math.abs(fade) < 0.003) indicatorMat.opacity = indicatorTarget;
    else indicatorMat.opacity += fade * 0.12;
    indicatorGroup.visible = indicatorMat.opacity > 0;
    return moving || indicatorMat.opacity !== indicatorTarget;
  }

  return { camera, controls, setBoundingBox, update, setView, getActiveCamera, toggleOrtho };
}
