// Unified JobQueue: per-project lock + global concurrency + safe cancel->retry handoff.
export class JobQueue {
  constructor({ concurrency = 1 } = {}) {
    this.concurrency = Math.max(1, Number(concurrency || 1));
    this.running = new Map(); // id -> { promise, abortController }
    this.pending = []; // [{ id, fn, abortController, resolve, reject }]
    this.pendingSet = new Set();
    this.listeners = new Set();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit(evt) {
    for (const fn of this.listeners) {
      try {
        fn(evt);
      } catch {
        // ignore subscriber errors
      }
    }
  }

  activeIds() {
    const ids = new Set();
    for (const id of this.running.keys()) ids.add(id);
    for (const id of this.pendingSet) ids.add(id);
    return ids;
  }

  isRunning(id) {
    return this.running.has(id) || this.pendingSet.has(id);
  }

  status() {
    return {
      concurrency: this.concurrency,
      active: [...this.running.keys()],
      queued: this.pending.map((p) => p.id),
    };
  }

  /**
   * Cancels an active or queued job for `id` and waits until the active worker settles.
   */
  async cancelAndWait(id) {
    // Remove queued entries first
    const kept = [];
    for (const item of this.pending) {
      if (item.id === id) {
        this.pendingSet.delete(id);
        item.abortController.abort();
        item.reject(new Error('Job cancelled'));
      } else {
        kept.push(item);
      }
    }
    this.pending = kept;

    const active = this.running.get(id);
    if (active) {
      active.abortController.abort();
      try {
        await active.promise;
      } catch {
        // cancellation rejection expected
      }
    }
  }

  /**
   * Runs `fn(signal)` exclusively for `id` under the global concurrency limit.
   * If `id` is already active, waits cleanly for the previous run to finish before starting.
   */
  enqueue(id, fn) {
    const ac = new AbortController();
    return new Promise((resolve, reject) => {
      this.pending.push({ id, fn, abortController: ac, resolve, reject });
      this.pendingSet.add(id);
      this._emit({ type: 'queued', id });
      this._pump();
    });
  }

  async withProjectLock(id, fn) {
    return this.enqueue(id, fn);
  }

  _pump() {
    while (this.running.size < this.concurrency) {
      const nextIdx = this.pending.findIndex((item) => !this.running.has(item.id));
      if (nextIdx < 0) break;
      const [item] = this.pending.splice(nextIdx, 1);
      this.pendingSet.delete(item.id);
      if (item.abortController.signal.aborted) {
        item.reject(new Error('Job cancelled'));
        continue;
      }
      const entry = { abortController: item.abortController, promise: null };
      const promise = (async () => {
        try {
          this._emit({ type: 'started', id: item.id });
          const res = await item.fn(item.abortController.signal);
          item.resolve(res);
          this._emit({ type: 'done', id: item.id });
        } catch (err) {
          item.reject(err);
          this._emit({ type: 'failed', id: item.id, error: err?.message });
        } finally {
          this.running.delete(item.id);
          this._pump();
        }
      })();
      entry.promise = promise;
      this.running.set(item.id, entry);
    }
  }
}

export const defaultJobQueue = new JobQueue({
  concurrency: Math.max(1, Number(process.env.JOB_CONCURRENCY || 1)),
});
