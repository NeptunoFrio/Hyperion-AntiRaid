export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

interface CircuitEntry {
  state: CircuitState;
  failures: number;
  openedAt: number;
  halfOpenProbeInFlight: boolean;
}

export class CircuitBreaker {
  private readonly circuits = new Map<string, CircuitEntry>();

  constructor(
    private readonly failureThreshold = 5,
    private readonly cooldownMs = 30000
  ) {}

  private getOrCreate(key: string): CircuitEntry {
    let entry = this.circuits.get(key);
    if (!entry) {
      entry = {
        state: 'CLOSED',
        failures: 0,
        openedAt: 0,
        halfOpenProbeInFlight: false,
      };
      this.circuits.set(key, entry);
    }
    return entry;
  }

  public canExecute(key: string): boolean {
    const entry = this.getOrCreate(key);
    const now = Date.now();

    if (entry.state === 'CLOSED') {
      return true;
    }

    if (entry.state === 'OPEN') {
      if (now - entry.openedAt >= this.cooldownMs) {
        entry.state = 'HALF_OPEN';
        entry.halfOpenProbeInFlight = true;
        return true;
      }
      return false;
    }

    if (entry.state === 'HALF_OPEN') {
      if (entry.halfOpenProbeInFlight) {
        return false;
      }
      entry.halfOpenProbeInFlight = true;
      return true;
    }

    return false;
  }

  public recordSuccess(key: string): void {
    const entry = this.getOrCreate(key);
    entry.state = 'CLOSED';
    entry.failures = 0;
    entry.openedAt = 0;
    entry.halfOpenProbeInFlight = false;
  }

  public recordFailure(key: string): CircuitState {
    const entry = this.getOrCreate(key);
    entry.failures += 1;
    entry.halfOpenProbeInFlight = false;

    if (entry.state === 'HALF_OPEN' || entry.failures >= this.failureThreshold) {
      entry.state = 'OPEN';
      entry.openedAt = Date.now();
    }

    return entry.state;
  }

  public getState(key: string): CircuitState {
    return this.getOrCreate(key).state;
  }

  public reset(key: string): void {
    this.circuits.delete(key);
  }
}