interface QueuedTask<T> {
  key: string;
  fn: () => Promise<T>;
  resolve: (value: T | undefined) => void;
}

export class RateLimitQueue {
  private readonly queues = new Map<string, QueuedTask<unknown>[]>();
  private readonly activeWorkers = new Set<string>();
  private readonly minDelayMs: number;
  private readonly maxQueueSize: number;

  constructor(minDelayMs = 250, maxQueueSize = 500) {
    this.minDelayMs = minDelayMs;
    this.maxQueueSize = maxQueueSize;
  }

  public enqueue<T>(key: string, fn: () => Promise<T>): Promise<T | undefined> {
    const queue = this.queues.get(key) ?? [];
    if (queue.length >= this.maxQueueSize) {
      return Promise.resolve(undefined);
    }

    return new Promise<T | undefined>((resolve) => {
      queue.push({
        key,
        fn: fn as () => Promise<unknown>,
        resolve: resolve as (value: unknown) => void,
      });
      this.queues.set(key, queue);
      void this.drain(key);
    });
  }

  public getPendingCount(key: string): number {
    return this.queues.get(key)?.length ?? 0;
  }

  private async drain(key: string): Promise<void> {
    if (this.activeWorkers.has(key)) return;
    this.activeWorkers.add(key);

    try {
      while (true) {
        const queue = this.queues.get(key);
        const task = queue?.shift();
        if (!task) break;

        try {
          const result = await task.fn();
          task.resolve(result);
        } catch {
          task.resolve(undefined);
        }

        if (this.minDelayMs > 0) {
          await new Promise<void>((r) => setTimeout(r, this.minDelayMs));
        }
      }
    } finally {
      this.activeWorkers.delete(key);
      const remaining = this.queues.get(key);
      if (!remaining || remaining.length === 0) {
        this.queues.delete(key);
      }
    }
  }
}