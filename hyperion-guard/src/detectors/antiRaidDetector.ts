import { Events, Guild, GuildMember } from 'discord.js';
import { SecurityCore } from '../core/securityCore';

interface JoinEntry {
  userId: string;
  timestamp: number;
  accountAgeMs: number;
}

export class AntiRaidDetector {
  private readonly joinBuckets = new Map<string, JoinEntry[]>();
  private readonly windowMs = 12000;
  private readonly raidThreshold = 6;
  private readonly youngAccountThresholdMs = 7 * 24 * 60 * 60 * 1000;

  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: { on: Function }): void {
    client.on(Events.GuildMemberAdd, async (member: GuildMember) => {
      if (!member?.guild || member.user.bot) return;
      await this.handleMemberJoin(member.guild, member);
    });
  }

  private async handleMemberJoin(guild: Guild, member: GuildMember): Promise<void> {
    const now = Date.now();
    const accountAgeMs = Math.max(0, now - member.user.createdTimestamp);
    const current = this.joinBuckets.get(guild.id) ?? [];

    const recentJoins = current.filter((j) => now - j.timestamp <= this.windowMs);
    recentJoins.push({
      userId: member.id,
      timestamp: now,
      accountAgeMs,
    });
    this.joinBuckets.set(guild.id, recentJoins);

    const youngAccountsCount = recentJoins.filter(
      (j) => j.accountAgeMs < this.youngAccountThresholdMs
    ).length;

    if (recentJoins.length >= 3 && accountAgeMs < this.youngAccountThresholdMs) {
      await this.securityCore.emitSignal({
        guildId: guild.id,
        actorId: member.id,
        category: 'ACCOUNT_GUARD',
        detector: 'AntiRaidDetector.YoungAccountBurst',
        signalStrength: 45,
        confidence: 0.7,
        reason: `Cuenta con antigüedad menor a 7 días (${Math.floor(accountAgeMs / 3600000)}h) durante ráfaga de ingresos`,
        timestamp: now,
        metadata: {
          accountAgeMs,
          recentJoinsInWindow: recentJoins.length,
        },
      });
    }

    if (recentJoins.length >= this.raidThreshold) {
      const youngRatio = youngAccountsCount / recentJoins.length;
      const strength = Math.min(95, 55 + recentJoins.length * 5 + Math.round(youngRatio * 20));
      const confidence = Math.min(0.96, 0.65 + youngRatio * 0.25 + (recentJoins.length >= 10 ? 0.1 : 0));

      await this.securityCore.emitSignal({
        guildId: guild.id,
        actorId: member.id,
        category: 'ANTI_RAID',
        detector: 'AntiRaidDetector.MassJoinVelocity',
        signalStrength: strength,
        confidence,
        reason: `${recentJoins.length} ingresos en ${this.windowMs / 1000}s (${youngAccountsCount} cuentas recientes)`,
        timestamp: now,
        metadata: {
          joinCount: recentJoins.length,
          youngAccountsCount,
          windowMs: this.windowMs,
        },
      });
    }
  }
}