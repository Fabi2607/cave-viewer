// Runs computeWalls() in a web worker, falling back to the main thread when
// workers are unavailable (e.g. a host CSP without `worker-src blob:`).
//
// The worker is inlined into the bundle (?worker&inline) so dist/ stays a
// single self-contained script.
import WallsWorker from './walls.worker.js?worker&inline';
import { computeWalls } from './wallsGeometry.js';

const READY_TIMEOUT_MS = 5000;

let worker = null;
let workerFailed = false;
let nextId = 1;
const pending = new Map(); // id → { resolve, reject, data }

function startWorker() {
  if (workerFailed) return false;
  if (worker) return true;
  try {
    worker = new WallsWorker();
  } catch {
    console.info('cave-viewer: web worker unavailable, computing walls on the main thread');
    workerFailed = true;
    return false;
  }
  const w = worker;
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('walls worker did not start')), READY_TIMEOUT_MS);
    w.onmessage = (e) => {
      const msg = e.data;
      if (msg.ready) { clearTimeout(timer); resolve(); return; }
      const job = pending.get(msg.id);
      if (!job) return;
      pending.delete(msg.id);
      if (msg.error) job.reject(new Error(msg.error));
      else job.resolve(msg.result);
    };
    w.onerror = (e) => {
      e.preventDefault?.();
      clearTimeout(timer);
      reject(new Error(e.message || 'walls worker failed to load'));
    };
  });
  // Ignore failures of a worker that was already replaced (cancel)
  ready.catch(() => { if (worker === w) fallBackToMainThread(); });
  return true;
}

// Worker unusable: stop using it for good and finish queued jobs here.
function fallBackToMainThread() {
  console.info('cave-viewer: web worker unavailable, computing walls on the main thread');
  workerFailed = true;
  worker?.terminate();
  worker = null;
  const jobs = [...pending.values()];
  pending.clear();
  for (const job of jobs) runOnMainThread(job);
}

function runOnMainThread(job) {
  // Yield first so the UI can repaint its "building…" state
  setTimeout(() => {
    try { job.resolve(computeWalls(job.data)); } catch (err) { job.reject(err); }
  }, 0);
}

/**
 * Compute walls asynchronously.
 * @returns {{ promise: Promise<object>, cancel(): void }}
 */
export function computeWallsAsync({ legs, stations, lrud, scraps }) {
  const data = { legs, stations, lrud, scraps };
  const id = nextId++;
  let job;
  const promise = new Promise((resolve, reject) => { job = { resolve, reject, data }; });

  if (startWorker()) {
    pending.set(id, job);
    // Scrap arrays are copied (not transferred): the main thread still renders them
    worker.postMessage({ id, data });
  } else {
    runOnMainThread(job);
  }

  return {
    promise,
    cancel() {
      if (!pending.delete(id)) return;
      job.reject(new Error('cancelled'));
      // The worker is busy with a result nobody wants; restart it rather than wait
      worker?.terminate();
      worker = null;
      if (pending.size && startWorker()) {
        for (const [jid, j] of pending) worker.postMessage({ id: jid, data: j.data });
      } else {
        const jobs = [...pending.values()];
        pending.clear();
        jobs.forEach(runOnMainThread);
      }
    },
  };
}
