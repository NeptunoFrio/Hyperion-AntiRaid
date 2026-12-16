import { RiskAssessment, ThreatCategory, ThreatSignal } from './types';

interface ActorBucket {
  signals: ThreatSignal[];
}

export class RiskEngine {
  private readonly buckets = new Map<string, ActorBucket>();
  private readonly windowMs = 60000;

  public ingest(signal: ThreatSignal): RiskAssessment {
    const now = signal.timestamp || Date.now();
    const actorKey = signal.actorId ?? 'SYSTEM';
    const key = `${signal.guildId}:${actorKey}`;

    const bucket = this.buckets.get(key) ?? { signals: [] };
    const activeSignals = bucket.signals.filter((s) => now - s.timestamp <= this.windowMs);
    activeSignals.push({ ...signal, timestamp: now });
    this.buckets.set(key, { signals: activeSignals });

    const categorySignals = activeSignals.filter((s) => s.category === signal.category);
    const relevant = categorySignals.length > 0 ? categorySignals : activeSignals;

    const clampedStrength = Math.max(0, Math.min(100, signal.signalStrength));
    const clampedConfidence = Math.max(0.1, Math.min(1, signal.confidence));

    const multiSignalBonus = Math.min(25, (relevant.length - 1) * 8);
    const crossCategoryBonus =
      new Set(activeSignals.map((s) => s.category)).size >= 2 ? 10 : 0;

    const rawScore =
      clampedStrength * (0.65 + 0.35 * clampedConfidence) +
      multiSignalBonus +
      crossCategoryBonus;

    const riskScore = Math.max(0, Math.min(100, Math.round(rawScore)));
    const avgConfidence = Number(
      Math.min(
        0.99,
        relevant.reduce((acc, item) => acc + Math.max(0.1, Math.min(1, item.confidence)), 0) /
          relevant.length
      ).toFixed(2)
    );

    const reasons = Array.from(new Set(relevant.map((s) => s.reason))).slice(-6);

    return {
      guildId: signal.guildId,
      actorId: signal.actorId,
      targetId: signal.targetId,
      category: signal.category as ThreatCategory,
      riskScore,
      confidence: avgConfidence,
      reasons,
      signalCount: relevant.length,
      timestamp: now,
    };
  }

  public clearActor(guildId: string, actorId: string): void {
    this.buckets.delete(`${guildId}:${actorId}`);
  }
}