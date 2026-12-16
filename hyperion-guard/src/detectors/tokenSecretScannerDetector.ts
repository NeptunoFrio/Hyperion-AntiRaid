import { Client, Events, Message, PermissionFlagsBits } from 'discord.js';
import { SecurityCore } from '../core/securityCore';

const DISCORD_BOT_TOKEN = /\b[MN][A-Za-z\d]{23,28}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,}\b/g;
const DISCORD_WEBHOOK_URL = /https?:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/gi;
const GITHUB_TOKEN = /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/g;
const OPENAI_KEY = /\bsk-[A-Za-z0-9_-]{20,}\b/g;
const AWS_ACCESS_KEY = /\bAKIA[0-9A-Z]{16}\b/g;
const STRIPE_LIVE_KEY = /\b(?:sk|rk)_live_[0-9a-zA-Z]{16,}\b/g;

const SECRET_RULES: Array<{ label: string; pattern: RegExp; strength: number }> = [
  { label: 'Token de Discord', pattern: DISCORD_BOT_TOKEN, strength: 90 },
  { label: 'URL de Webhook de Discord', pattern: DISCORD_WEBHOOK_URL, strength: 80 },
  { label: 'Token de GitHub', pattern: GITHUB_TOKEN, strength: 85 },
  { label: 'Clave API OpenAI', pattern: OPENAI_KEY, strength: 85 },
  { label: 'Clave de acceso AWS', pattern: AWS_ACCESS_KEY, strength: 90 },
  { label: 'Clave Stripe Live', pattern: STRIPE_LIVE_KEY, strength: 90 },
];

export class TokenSecretScannerDetector {
  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: Client): void {
    client.on(Events.MessageCreate, async (message: Message) => {
      if (!message.guild || !message.author || message.author.bot) return;
      await this.scanMessage(message);
    });

    client.on(Events.MessageUpdate, async (_oldMessage, newMessage) => {
      if (!newMessage.guild) return;
      const fullMessage = newMessage.partial
        ? await newMessage.fetch().catch(() => null)
        : newMessage;
      if (!fullMessage || !fullMessage.author || fullMessage.author.bot) return;
      await this.scanMessage(fullMessage);
    });
  }

  private async scanMessage(message: Message): Promise<void> {
    if (!message.guild || !message.author) return;
    const content = message.content ?? '';
    if (!content) return;

    const matchedLabels: string[] = [];
    let maxStrength = 0;

    for (const rule of SECRET_RULES) {
      rule.pattern.lastIndex = 0;
      if (rule.pattern.test(content)) {
        matchedLabels.push(rule.label);
        if (rule.strength > maxStrength) {
          maxStrength = rule.strength;
        }
      }
    }

    if (matchedLabels.length === 0) return;

    const member =
      message.member ??
      (await message.guild.members.fetch(message.author.id).catch(() => null));

    const canManageMessages =
      message.guild.members.me?.permissions.has(PermissionFlagsBits.ManageMessages) ?? false;

    if (canManageMessages && !member?.permissions.has(PermissionFlagsBits.Administrator)) {
      await message.delete().catch(() => null);
    }

    await this.securityCore.emitSignal({
      guildId: message.guild.id,
      actorId: message.author.id,
      channelId: message.channelId,
      category: 'PERMISSIONS',
      detector: 'TokenSecretScannerDetector.SecretExposure',
      signalStrength: maxStrength,
      confidence: 0.92,
      reason: `Posible filtración de credenciales en mensaje: ${matchedLabels.join(', ')}`,
      timestamp: Date.now(),
      metadata: {
        channelId: message.channelId,
        messageId: message.id,
        detectedTypes: matchedLabels,
      },
    });
  }
}