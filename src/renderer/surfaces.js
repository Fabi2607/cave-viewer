import * as THREE from 'three';

const SURFACE_COLOR   = 0x8b7355;
const SURFACE_OPACITY = 0.70;

/**
 * Build a THREE.Group with one Mesh per surface grid.
 * Surfaces with a matching bitmap get UV coordinates and an async-loaded JPEG texture.
 * @param {Array<{surveyId, positions: Float32Array, indices: Uint32Array}>} surfaces
 * @param {Array<{surveyId, imageData: Uint8Array, originX, originY, xAxisX, xAxisY, yAxisX, yAxisY}>} surfaceBitmaps
 * @returns {THREE.Group}
 */
export function buildSurfaces(surfaces, surfaceBitmaps = []) {
  const group = new THREE.Group();
  group.name = 'surfaces';
  if (!surfaces || surfaces.length === 0) return group;

  const bmpMap = new Map(surfaceBitmaps.map(b => [b.surveyId, b]));

  for (const sf of surfaces) {
    const bmp = bmpMap.get(sf.surveyId);

    const mat = new THREE.MeshStandardMaterial({
      color: bmp ? 0xffffff : SURFACE_COLOR,
      transparent: true,
      opacity: SURFACE_OPACITY,
      side: THREE.DoubleSide,
      roughness: 0.85,
      metalness: 0,
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(sf.positions, 3));
    geo.setIndex(new THREE.BufferAttribute(sf.indices, 1));

    if (bmp) {
      const dim = jpegDimensions(bmp.imageData);
      if (dim) {
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(
          computeUVs(sf.positions, bmp, dim.w, dim.h), 2
        ));
        loadBitmapTexture(bmp.imageData).then(tex => {
          mat.map = tex;
          mat.needsUpdate = true;
        });
      }
    }

    geo.computeVertexNormals();
    group.add(new THREE.Mesh(geo, mat));
  }

  return group;
}

// Parse JPEG width/height from the SOF0/SOF1/SOF2 segment without full decode.
function jpegDimensions(bytes) {
  let i = 2; // skip SOI (FF D8)
  while (i < Math.min(bytes.length, 65536) - 3) {
    if (bytes[i] !== 0xFF) break;
    const marker = bytes[i + 1];
    if (marker === 0xDA) break; // SOS — stop before scan data
    const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker >= 0xC0 && marker <= 0xC3) {
      return {
        h: (bytes[i + 5] << 8) | bytes[i + 6],
        w: (bytes[i + 7] << 8) | bytes[i + 8],
      };
    }
    i += 2 + segLen;
  }
  return null;
}

// Inverse-transform world (east, north) → pixel (px, py) → UV.
// Bitmap pixel (px, py) maps to:
//   east  = originX + px*xAxisX + py*yAxisX
//   north = originY + px*xAxisY + py*yAxisY
// Inverted: px = (yAxisY*dx - yAxisX*dy)/det,  py = (-xAxisY*dx + xAxisX*dy)/det
function computeUVs(positions, bmp, imageWidth, imageHeight) {
  const { originX, originY, xAxisX, xAxisY, yAxisX, yAxisY } = bmp;
  const det = xAxisX * yAxisY - yAxisX * xAxisY;
  const n = positions.length / 3;
  const uvs = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const dx = positions[i * 3]      - originX;   // east  - originX
    const dy = -positions[i * 3 + 2] - originY;   // north - originY  (threeZ = -north)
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
      const tex = new THREE.Texture(img);
      tex.needsUpdate = true;
      URL.revokeObjectURL(url);
      resolve(tex);
    };
    img.src = url;
  });
}
