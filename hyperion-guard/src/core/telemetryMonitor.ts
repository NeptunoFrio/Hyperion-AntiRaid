export interface TelemetrySnapshot {
  uptimeSeconds: number;
  signalsProcessed: number;
  actionsExecuted: number;
  errorsCount: number;
  rssMb: number;
  heapUsedMb: number;
}

export class TelemetryMonitor {
  private readonly startedAt = Date.now();
  private signalsProcessed = 0;
  private actionsExecuted = 0;
  private errorsCount = 0;

  public recordSignal(): void {
    this.signalsProcessed++;
  }

  public recordAction(): void {
    this.actionsExecuted++;
  }

  public recordError(): void {
    this.errorsCount++;
  }

  public getSnapshot(): TelemetrySnapshot {
    const mem = process.memoryUsage();
    return {
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      signalsProcessed: this.signalsProcessed,
      actionsExecuted: this.actionsExecuted,
      errorsCount: this.errorsCount,
      rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
      heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
    };
  }
}