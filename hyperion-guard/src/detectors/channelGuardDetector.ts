import {
  AuditLogEvent,
  Client,
  Events,
  Guild,
  GuildChannel,
} from 'discord.js';
import { SecurityCore } from '../core/securityCore';

interface ChannelEditBucket {
  timestamps: number[];
}

export class ChannelGuardDetector {
  private readonly edits = new Map<string, ChannelEditBucket>();
  private readonly windowMs = 12000;
  private readonly editThreshold = 4;
  private readonly maxAuditAgeMs = 5000;

  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: Client): void {
    client.on(Events.ChannelUpdate, async (oldChannel, newChannel) => {
      if (!('guild' in newChannel) || !newChannel.guild) return;
      const fullOld = oldChannel.partial
        ? await oldChannel.fetch().catch(() => null)
        : oldChannel;
      const fullNew = newChannel.partial
        ? await newChannel.fetch().catch(() => null)
        : newChannel;

      if (!fullNew || !('guild' in fullNew)) return;
      await this.inspectChannelUpdate(
        fullNew.guild,
        fullOld as GuildChannel | null,
        fullNew as GuildChannel
      );
    });
  }

  private async inspectChannelUpdate(
    guild: Guild,
    oldChannel: GuildChannel | null,
    newChannel: GuildChannel
  ): Promise<void> {
    const reasons: string[] = [];
    let strength = 0;
    let confidence = 0.65;

    const oldNsfw = oldChannel && 'nsfw' in oldChannel ? Boolean(oldChannel.nsfw) : false;
    const newNsfw = 'nsfw' in newChannel ? Boolean(newChannel.nsfw) : false;
    if (!oldNsfw && newNsfw) {
      strength += 65;
      confidence = Math.max(confidence, 0.82);
      reasons.push(`Canal #${newChannel.name} marcado como NSFW`);
    }

    const rawOldSlowmode =
      oldChannel && 'rateLimitPerUser' in oldChannel ? oldChannel.rateLimitPerUser : 0;
    const rawNewSlowmode =
      'rateLimitPerUser' in newChannel ? newChannel.rateLimitPerUser : 0;

    const oldSlowmode: number = typeof rawOldSlowmode === 'number' ? rawOldSlowmode : 0;
    const newSlowmode: number = typeof rawNewSlowmode === 'number' ? rawNewSlowmode : 0;

    if (newSlowmode >= 60 && newSlowmode - oldSlowmode >= 60) {
      strength += 45;
      confidence = Math.max(confidence, 0.72);
      reasons.push(`Slowmode elevado a ${newSlowmode}s en #${newChannel.name}`);
    }

    const logs = await guild
      .fetchAuditLogs({ type: AuditLogEvent.ChannelUpdate, limit: 5 })
      .catch(() => null);

    const now = Date.now();
    const botId = guild.client.user?.id;
    const entry = logs?.entries.find(
      (e) =>
        e.targetId === newChannel.id &&
        e.executor &&
        e.executor.id !== botId &&
        now - e.createdTimestamp <= this.maxAuditAgeMs
    );

    const actorId = entry?.executor?.id;
    if (actorId) {
      const key = `${guild.id}:${actorId}`;
      const bucket = this.edits.get(key) ?? { timestamps: [] };
      const recent = bucket.timestamps.filter((t) => now - t <= this.windowMs);
      recent.push(now);
      this.edits.set(key, { timestamps: recent });

      if (recent.length >= this.editThreshold) {
        strength += 50;
        confidence = Math.max(confidence, 0.8);
        reasons.push(`${recent.length} ediciones de canales en ${this.windowMs / 1000}s`);
      }
    }

    if (reasons.length === 0) return;

    await this.securityCore.emitSignal({
      guildId: guild.id,
      actorId,
      targetId: newChannel.id,
      channelId: newChannel.id,
      category: 'CHANNEL_GUARD',
      detector: 'ChannelGuardDetector.ChannelMutation',
      signalStrength: Math.min(95, strength),
      confidence: Math.min(0.94, confidence),
      reason: reasons.join(' | '),
      timestamp: now,
      metadata: {
        channelId: newChannel.id,
        channelName: newChannel.name,
      },
    });
  }
}