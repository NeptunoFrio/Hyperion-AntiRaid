import {
  AuditLogEvent,
  Client,
  Events,
  Guild,
  Message,
  TextChannel,
} from 'discord.js';
import { SecurityCore } from '../core/securityCore';

const DANGEROUS_EXTENSIONS = [
  '.exe',
  '.scr',
  '.bat',
  '.cmd',
  '.ps1',
  '.vbs',
  '.js',
  '.jar',
  '.apk',
  '.msi',
  '.dll',
  '.iso',
];

export class WebhookMultimediaDetector {
  private readonly mediaBurst = new Map<string, number[]>();
  private readonly windowMs = 10000;
  private readonly mediaBurstThreshold = 5;

  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: Client): void {
    client.on(Events.WebhooksUpdate, async (channel) => {
      if (!('guild' in channel) || !channel.guild) return;
      await this.inspectWebhookChange(channel.guild, channel.id);
    });

    client.on(Events.MessageCreate, async (message: Message) => {
      if (!message.guild) return;

      if (message.webhookId && !message.author?.bot) {
        await this.securityCore.emitSignal({
          guildId: message.guild.id,
          actorId: message.webhookId,
          channelId: message.channelId,
          category: 'WEBHOOK_GUARD',
          detector: 'WebhookMultimediaDetector.WebhookMessage',
          signalStrength: 55,
          confidence: 0.72,
          reason: `Mensaje enviado mediante webhook ${message.webhookId} en <#${message.channelId}>`,
          timestamp: Date.now(),
          metadata: {
            webhookId: message.webhookId,
            messageId: message.id,
          },
        });
      }

      if (!message.author || message.author.bot) return;
      await this.inspectAttachmentsAndMedia(message);
    });
  }

  private async inspectWebhookChange(guild: Guild, channelId: string): Promise<void> {
    const botId = guild.client.user?.id;
    const logs = await guild
      .fetchAuditLogs({ type: AuditLogEvent.WebhookCreate, limit: 3 })
      .catch(() => null);

    const now = Date.now();
    const recentCreate = logs?.entries.find(
      (e) =>
        e.executor &&
        e.executor.id !== botId &&
        now - e.createdTimestamp <= 5000
    );

    await this.securityCore.emitSignal({
      guildId: guild.id,
      actorId: recentCreate?.executor?.id,
      channelId,
      category: 'WEBHOOK_GUARD',
      detector: 'WebhookMultimediaDetector.WebhookUpdate',
      signalStrength: recentCreate ? 70 : 45,
      confidence: recentCreate ? 0.82 : 0.6,
      reason: `Cambio/creación de webhook detectado en canal ${channelId}`,
      timestamp: now,
      metadata: {
        channelId,
        targetId: recentCreate?.targetId,
      },
    });
  }

  private async inspectAttachmentsAndMedia(message: Message): Promise<void> {
    const guildId = message.guild!.id;
    const authorId = message.author.id;
    const now = Date.now();

    const dangerousFiles: string[] = [];
    let mediaCount = message.stickers.size;

    for (const att of message.attachments.values()) {
      mediaCount++;
      const lowerName = (att.name ?? '').toLowerCase();
      if (DANGEROUS_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
        dangerousFiles.push(att.name ?? 'archivo_desconocido');
      }
      if (att.size > 25 * 1024 * 1024) {
        dangerousFiles.push(`archivo_pesado:${att.name ?? att.id}`);
      }
    }

    if (dangerousFiles.length > 0) {
      await message.delete().catch(() => null);
      await this.securityCore.emitSignal({
        guildId,
        actorId: authorId,
        channelId: message.channelId,
        category: 'MULTIMEDIA_GUARD',
        detector: 'WebhookMultimediaDetector.DangerousAttachment',
        signalStrength: 85,
        confidence: 0.9,
        reason: `Adjunto peligroso o de alto tamaño bloqueado (${dangerousFiles.join(', ')})`,
        timestamp: now,
        metadata: {
          dangerousFiles,
          messageId: message.id,
        },
      });
      return;
    }

    if (mediaCount > 0) {
      const key = `${guildId}:${authorId}`;
      const prev = this.mediaBurst.get(key) ?? [];
      const recent = prev.filter((t) => now - t <= this.windowMs);
      for (let i = 0; i < mediaCount; i++) recent.push(now);
      this.mediaBurst.set(key, recent);

      if (recent.length >= this.mediaBurstThreshold) {
        await message.delete().catch(() => null);
        await this.securityCore.emitSignal({
          guildId,
          actorId: authorId,
          channelId: message.channelId,
          category: 'MULTIMEDIA_GUARD',
          detector: 'WebhookMultimediaDetector.MediaFlood',
          signalStrength: 65,
          confidence: 0.78,
          reason: `Ráfaga de ${recent.length} archivos/stickers en ${this.windowMs / 1000}s`,
          timestamp: now,
          metadata: {
            mediaCount: recent.length,
            channelName: (message.channel as TextChannel).name,
          },
        });
      }
    }
  }
}