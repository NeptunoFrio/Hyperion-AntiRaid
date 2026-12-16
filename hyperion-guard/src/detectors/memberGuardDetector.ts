import {
  AuditLogEvent,
  Client,
  Events,
  Guild,
  GuildBan,
} from 'discord.js';
import { SecurityCore } from '../core/securityCore';

interface ModActionBucket {
  timestamps: number[];
}

export class MemberGuardDetector {
  private readonly actions = new Map<string, ModActionBucket>();
  private readonly windowMs = 15000;
  private readonly banThreshold = 3;
  private readonly kickThreshold = 4;
  private readonly maxAuditAgeMs = 5000;

  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: Client): void {
    client.on(Events.GuildBanAdd, async (ban: GuildBan) => {
      if (!ban?.guild) return;
      await this.inspectModAction(
        ban.guild,
        AuditLogEvent.MemberBanAdd,
        ban.user.id,
        'ban',
        this.banThreshold,
        85,
        `Baneo de usuario ${ban.user.tag}`
      );
    });

    client.on(Events.GuildMemberRemove, async (member) => {
      if (!member?.guild) return;
      await this.inspectModAction(
        member.guild,
        AuditLogEvent.MemberKick,
        member.id,
        'kick',
        this.kickThreshold,
        75,
        `Expulsión de miembro ${member.user?.tag ?? member.id}`
      );
    });
  }

  private recordAction(guildId: string, actorId: string, bucketName: string): number {
    const now = Date.now();
    const key = `${guildId}:${actorId}:${bucketName}`;
    const bucket = this.actions.get(key) ?? { timestamps: [] };
    const recent = bucket.timestamps.filter((t) => now - t <= this.windowMs);
    recent.push(now);
    this.actions.set(key, { timestamps: recent });
    return recent.length;
  }

  private async inspectModAction(
    guild: Guild,
    auditType: AuditLogEvent,
    targetId: string,
    bucketName: string,
    threshold: number,
    baseStrength: number,
    detail: string
  ): Promise<void> {
    const botId = guild.client.user?.id;
    const logs = await guild
      .fetchAuditLogs({ type: auditType, limit: 5 })
      .catch(() => null);

    if (!logs) return;

    const now = Date.now();
    const entry = logs.entries.find(
      (e) =>
        e.targetId === targetId &&
        e.executor &&
        e.executor.id !== botId &&
        now - e.createdTimestamp <= this.maxAuditAgeMs
    );

    if (!entry?.executor) return;

    const count = this.recordAction(guild.id, entry.executor.id, bucketName);
    if (count < threshold) return;

    const strength = Math.min(100, baseStrength + (count - threshold) * 8);
    const confidence = Math.min(0.95, 0.78 + (count - threshold) * 0.06);

    await this.securityCore.emitSignal({
      guildId: guild.id,
      actorId: entry.executor.id,
      targetId,
      category: 'MEMBER_GUARD',
      detector: `MemberGuardDetector.Mass${bucketName.toUpperCase()}`,
      signalStrength: strength,
      confidence,
      reason: `${detail} (${count} acciones en ${this.windowMs / 1000}s)`,
      timestamp: now,
      metadata: {
        bucketName,
        count,
        auditType,
      },
    });
  }
}