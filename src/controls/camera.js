import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function createCamera(renderer, scene) {
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 50000);
  camera.position.set(0, 0, 100);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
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
  let isOrtho = false;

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
    return isOrtho;
  }

  let boundingBox = null;

  function setBoundingBox(box) {
    boundingBox = box;
    fitToBox(box);
  }

  window.addEventListener('keydown', (e) => {
    if (!boundingBox) return;
    if (e.target !== document.body && e.target.tagName !== 'CANVAS') return;
    switch (e.key.toUpperCase()) {
      case 'P': camera.up.set(0, 0, -1); setPlanView(boundingBox); break;
      case 'E': camera.up.set(0, 1, 0); setElevationView(boundingBox); break;
      case 'R': camera.up.set(0, 1, 0); fitToBox(boundingBox); break;
    }
  });

  function setView(name) {
    if (!boundingBox) return;
    switch (name) {
      case 'plan':      camera.up.set(0, 0, -1); setPlanView(boundingBox); break;
      case 'elevation': camera.up.set(0, 1, 0); setElevationView(boundingBox); break;
      case 'reset':     camera.up.set(0, 1, 0); fitToBox(boundingBox); break;
    }
  }

  function update() {
    controls.update();
    syncOrtho();
  }

  return { camera, controls, setBoundingBox, update, setView, getActiveCamera, toggleOrtho };
}
