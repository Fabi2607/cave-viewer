import * as THREE from 'three';

const SURFACE_COLOR    = 0x8b7355;
export const SURFACE_OPACITY  = 0.70;
export const SURFACE_STEP_DEFAULT = 4; // downsample factor applied to the raw grid

/**
 * Build a THREE.Group with one Mesh per surface grid.
 * Attaches a controller at group.userData.controller for live updates.
 * @param {Array} surfaces  Raw surface records from parseLox()
 * @param {Array} surfaceBitmaps  Bitmap records from parseLox()
 * @param {() => void} [onChange]  called when a texture finishes loading
 * @returns {THREE.Group}
 */
export function buildSurfaces(surfaces, surfaceBitmaps = [], onChange = () => {}) {
  const group = new THREE.Group();
  group.name = 'surfaces';
  if (!surfaces || surfaces.length === 0) return group;

  const bmpMap = new Map(surfaceBitmaps.map(b => [b.surveyId, b]));
  const items  = []; // { geo, mat, rawSurface, bmp, dim, savedMap }

  for (const sf of surfaces) {
    const bmp  = bmpMap.get(sf.surveyId);
    const dim  = bmp ? jpegDimensions(bmp.imageData) : null;
    const built = sampleGrid(sf, SURFACE_STEP_DEFAULT);
    if (!built) continue;

    const geo = new THREE.BufferGeometry();
    applyGeometry(geo, built, bmp, dim);

    const hasTexture = !!(bmp && dim);
    const mat = hasTexture
      ? new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: SURFACE_OPACITY, side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({ color: SURFACE_COLOR, transparent: true, opacity: SURFACE_OPACITY, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });

    const item = { geo, mat, rawSurface: sf, bmp, dim, savedMap: null, hasTexture };
    items.push(item);

    if (hasTexture) {
      loadBitmapTexture(bmp.imageData).then(tex => {
        item.savedMap = tex;
        mat.map = tex;
        mat.needsUpdate = true;
        onChange();
      });
    }

    group.add(new THREE.Mesh(geo, mat));
  }

  group.userData.controller = {
    hasBitmaps: surfaceBitmaps.length > 0,

    setOpacity(v) {
      for (const { mat } of items) mat.opacity = v;
    },

    setTextured(on) {
      for (const item of items) {
        if (!item.hasTexture) continue;
        const mesh = group.children.find(c => c.geometry === item.geo);
        if (!mesh) continue;
        const opacity = mesh.material.opacity;
        mesh.material.dispose();
        if (on && item.savedMap) {
          mesh.material = new THREE.MeshBasicMaterial({ color: 0xffffff, map: item.savedMap, transparent: true, opacity, side: THREE.DoubleSide });
        } else {
          mesh.material = new THREE.MeshStandardMaterial({ color: SURFACE_COLOR, transparent: true, opacity, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
        }
        item.mat = mesh.material;
      }
    },

    // Textures kept while texturing is off aren't on any material; free them here
    dispose() {
      for (const item of items) item.savedMap?.dispose();
    },

    setStep(step) {
      for (const item of items) {
        const built = sampleGrid(item.rawSurface, step);
        if (!built) continue;
        applyGeometry(item.geo, built, item.bmp, item.dim);
      }
    },
  };

  return group;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Sample the altitude grid at the given downsample step (1 = full resolution). */
function sampleGrid(sf, step) {
  const { nx, ny, altitudes, originX, originY, xStepX, xStepY, yStepX, yStepY } = sf;
  const snx  = Math.floor((nx - 1) / step) + 1;
  const sny  = Math.floor((ny - 1) / step) + 1;

  const positions   = new Float32Array(snx * sny * 3);
  const sampledAlts = new Float32Array(snx * sny);

  for (let row = 0; row < sny; row++) {
    const srcRow = Math.min(row * step, ny - 1);
    for (let col = 0; col < snx; col++) {
      const srcCol = Math.min(col * step, nx - 1);
      const alt    = altitudes[srcRow * nx + srcCol];
      const east   = originX + srcCol * xStepX + srcRow * yStepX;
      const north  = originY + srcCol * xStepY + srcRow * yStepY;
      const idx    = row * snx + col;
      sampledAlts[idx]       = alt;
      positions[idx * 3]     = east;
      positions[idx * 3 + 1] = alt;
      positions[idx * 3 + 2] = -north;
    }
  }

  const tempIdx = [];
  for (let row = 0; row < sny - 1; row++) {
    for (let col = 0; col < snx - 1; col++) {
      const tl = row * snx + col,     tr = tl + 1;
      const bl = (row + 1) * snx + col, br = bl + 1;
      if (sampledAlts[tl] > 0 && sampledAlts[tr] > 0 && sampledAlts[bl] > 0) tempIdx.push(tl, tr, bl);
      if (sampledAlts[tr] > 0 && sampledAlts[br] > 0 && sampledAlts[bl] > 0) tempIdx.push(tr, br, bl);
    }
  }

  if (tempIdx.length === 0) return null;
  return { positions, indices: new Uint32Array(tempIdx) };
}

/** Set or replace all buffer attributes on an existing (or new) geometry. */
function applyGeometry(geo, built, bmp, dim, savedMap = null) {
  geo.setAttribute('position', new THREE.Float32BufferAttribute(built.positions, 3));
  geo.setIndex(new THREE.BufferAttribute(built.indices, 1));
  if (bmp && dim) {
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(
      computeUVs(built.positions, bmp, dim.w, dim.h), 2
    ));
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

/** Parse JPEG width/height from SOF segment without full decode. */
function jpegDimensions(bytes) {
  let i = 2;
  while (i < Math.min(bytes.length, 65536) - 3) {
    if (bytes[i] !== 0xFF) break;
    const marker = bytes[i + 1];
    if (marker === 0xDA) break;
    const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker >= 0xC0 && marker <= 0xC3) {
      return { h: (bytes[i + 5] << 8) | bytes[i + 6], w: (bytes[i + 7] << 8) | bytes[i + 8] };
    }
    i += 2 + segLen;
  }
  return null;
}

/**
 * World (east, north) → UV.
 * Loch stores the y-axis in geographic (y-up) convention, so py=0 is the
 * south end of the bitmap. JPEG row 0 is the north end of a north-up aerial
 * image. Three.js default flipY=true maps V=0 → image bottom = south end,
 * so v = py / imageHeight aligns correctly without any extra flip.
 */
function computeUVs(positions, bmp, imageWidth, imageHeight) {
  const { originX, originY, xAxisX, xAxisY, yAxisX, yAxisY } = bmp;
  const det = xAxisX * yAxisY - yAxisX * xAxisY;
  const n   = positions.length / 3;
  const uvs = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const dx = positions[i * 3]      - originX;
    const dy = -positions[i * 3 + 2] - originY;
    uvs[i * 2]     = ( yAxisY * dx - yAxisX * dy) / (det * imageWidth);
    uvs[i * 2 + 1] = (-xAxisY * dx + xAxisX * dy) / (det * imageHeight);
  }
  return uvs;
}

function loadBitmapTexture(imageData) {
  return new Promise(resolve => {
    const blob = new Blob([imageData], { type: 'image/jpeg' });
    const url  = URL.createObjectURL(blob);
    const img  = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width  = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      resolve(tex);
    };
    img.src = url;
  });
}
