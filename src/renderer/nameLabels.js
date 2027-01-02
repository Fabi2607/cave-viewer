// Entrance names and survey titles, written over the scene on a 2D canvas.
// Labels keep their size on screen. Where two would overlap, the one of lower
// rank is left out, so more appear as you zoom in.

import * as THREE from 'three';

const FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const HEIGHT = 14;        // px, line box of a label
const GAP = 3;            // px kept free around each label
const ENTRANCE_OFFSET = 9; // px from the entrance's point to its name
const COLORS = { entrance: '#7dffc0', survey: '#f2f4f7' };
const OUTLINE = 'rgba(0, 0, 0, .85)';

const _v = new THREE.Vector3();

/** @param {THREE.WebGLRenderer} renderer */
export function createNameLabels(renderer) {
  const canvas = document.createElement('canvas');
  canvas.id = 'name-labels';
  renderer.domElement.after(canvas);   // above the scene, below panel and cards
  const ctx = canvas.getContext('2d');

  let labels = [];                     // by rank, highest first
  let entrancePoints = null;
  const shown = { entrance: true, survey: true };
  let blank = true;

  function resize() {
    const ratio = renderer.getPixelRatio();
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight;
    const pw = Math.round(w * ratio), ph = Math.round(h * ratio);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return { w, h };
  }

  return {
    /**
     * @param {Array<{ text, named, x, y, z }>} entrances
     * @param {Array<{ text, x, y, z }>} surveys  largest first
     * @param {THREE.Object3D|null} points  the entrances layer; its names hide with it
     */
    set(entrances, surveys, points) {
      ctx.font = FONT;
      const make = kind => l => ({ ...l, kind, width: ctx.measureText(l.text).width });
      labels = [
        ...entrances.filter(l => l.named).map(make('entrance')),
        ...surveys.map(make('survey')),
        ...entrances.filter(l => !l.named).map(make('entrance')),
      ];
      entrancePoints = points ?? null;
    },

    clear() { labels = []; entrancePoints = null; },

    setShown(kind, on) { shown[kind] = on; },

    /** Draw the labels for the camera as it stands; call after each render. */
    update(camera) {
      const active = labels.filter(l => shown[l.kind] && (l.kind !== 'entrance' || entrancePoints?.visible));
      if (!active.length && blank) return;
      const { w, h } = resize();
      ctx.clearRect(0, 0, w, h);
      blank = !active.length;

      ctx.font = FONT;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = OUTLINE;

      const taken = [];
      const entranceTexts = new Set();
      for (const l of active) {
        _v.set(l.x, l.y, l.z).project(camera);
        if (_v.z < -1 || _v.z > 1) continue;   // behind the camera or out of its range
        const sx = (_v.x * 0.5 + 0.5) * w, sy = (-_v.y * 0.5 + 0.5) * h;
        // Entrance names stand beside their point, survey titles on theirs
        const left = l.kind === 'entrance' ? sx + ENTRANCE_OFFSET : sx - l.width / 2;
        const top = sy - HEIGHT / 2;
        if (left > w || left + l.width < 0 || top > h || top + HEIGHT < 0) continue;
        // A cave's title is often its entrance's name as well: once is enough
        if (l.kind === 'survey' && entranceTexts.has(l.text)) continue;
        const box = { l: left - GAP, r: left + l.width + GAP, t: top - GAP, b: top + HEIGHT + GAP };
        if (taken.some(o => box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t)) continue;
        taken.push(box);
        if (l.kind === 'entrance') entranceTexts.add(l.text);
        ctx.strokeText(l.text, left, sy);
        ctx.fillStyle = COLORS[l.kind];
        ctx.fillText(l.text, left, sy);
      }
    },
  };
}
