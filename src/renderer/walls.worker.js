// Web worker: runs computeWalls() off the main thread.
// Request:  { id, data: { legs, stations, lrud, scraps } }
// Response: { id, result } (typed arrays transferred) or { id, error }
import { computeWalls } from './wallsGeometry.js';

self.onmessage = (e) => {
  const { id, data } = e.data;
  try {
    const result = computeWalls(data);
    self.postMessage({ id, result }, [result.positions.buffer, result.normals.buffer, result.indices.buffer, result.sources.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err?.message ?? String(err) });
  }
};

self.postMessage({ ready: true });
