import { Client, Events, Message } from 'discord.js';
import { SecurityCore } from '../core/securityCore';

interface MessageRecord {
  content: string;
  channelId: string;
  timestamp: number;
}

export class AntiSpamDetector {
  private readonly history = new Map<string, MessageRecord[]>();
  private readonly windowMs = 8000;
  private readonly burstThreshold = 6;
  private readonly duplicateThreshold = 3;

  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: Client): void {
    client.on(Events.MessageCreate, async (message: Message) => {
      if (!message.guild || !message.author || message.author.bot) return;
      await this.inspectMessage(message);
    });
  }

  private async inspectMessage(message: Message): Promise<void> {
    const guildId = message.guild!.id;
    const authorId = message.author.id;
    const now = Date.now();
    const content = message.content.trim();

    const key = `${guildId}:${authorId}`;
    const prev = this.history.get(key) ?? [];
    const recent = prev.filter((m) => now - m.timestamp <= this.windowMs);
    recent.push({ content, channelId: message.channelId, timestamp: now });
    this.history.set(key, recent);

    const reasons: string[] = [];
    let strength = 0;
    let confidence = 0.5;

    if (recent.length >= this.burstThreshold) {
      strength += 40 + (recent.length - this.burstThreshold) * 6;
      confidence = Math.max(confidence, 0.72);
      reasons.push(`${recent.length} mensajes en ${this.windowMs / 1000}s`);
    }

    if (content.length > 0) {
      const normalized = content.toLowerCase();
      const dupCount = recent.filter((m) => m.content.toLowerCase() === normalized).length;
      if (dupCount >= this.duplicateThreshold) {
        strength += 35;
        confidence = Math.max(confidence, 0.78);
        reasons.push(`${dupCount} mensajes duplicados seguidos`);
      }

      const distinctChannels = new Set(recent.map((m) => m.channelId));
      if (distinctChannels.size >= 3 && dupCount >= 2) {
        strength += 25;
        confidence = Math.max(confidence, 0.85);
        reasons.push(`Spam cruzado en ${distinctChannels.size} canales`);
      }
    }

    const mentionCount =
      message.mentions.users.size +
      message.mentions.roles.size +
      (message.mentions.everyone ? 5 : 0);

    if (mentionCount >= 5) {
      strength += 30;
      confidence = Math.max(confidence, 0.76);
      reasons.push(`Ráfaga de ${mentionCount} menciones`);
    }

    if (content.length >= 25 && content === content.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(content)) {
      strength += 15;
      confidence = Math.max(confidence, 0.6);
      reasons.push('Uso excesivo de mayúsculas');
    }

    if (reasons.length === 0) return;

    await message.delete().catch(() => null);

    await this.securityCore.emitSignal({
      guildId,
      actorId: authorId,
      channelId: message.channelId,
      category: 'ANTI_SPAM',
      detector: 'AntiSpamDetector.MessagePattern',
      signalStrength: Math.min(95, strength),
      confidence: Math.min(0.95, confidence),
      reason: reasons.join(' + '),
      timestamp: now,
      metadata: {
        messageId: message.id,
        recentCount: recent.length,
        mentionCount,
      },
    });
  }
}