import { Client, Events, Message } from 'discord.js';
import { SecurityCore } from '../core/securityCore';

const URL_REGEX = /https?:\/\/[^\s<>()]+/gi;

const SHORTENER_DOMAINS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'cutt.ly',
  'rb.gy',
  'is.gd',
  'buff.ly',
  'rebrand.ly',
]);

const SCAM_KEYWORDS = [
  'free nitro',
  'steam gift',
  'cs2 skin',
  'claim reward',
  'airdrop',
  'wallet connect',
  'seed phrase',
  'verification required',
  'account suspended',
];

const SUSPICIOUS_TLDS = ['.zip', '.mov', '.tk', '.ml', '.ga', '.cf', '.gq', '.xyz', '.top', '.click'];

export class AntiPhishingDetector {
  private readonly blockedDomains = new Set<string>();

  constructor(private readonly securityCore: SecurityCore) {}

  public addBlockedDomain(domain: string): void {
    this.blockedDomains.add(domain.toLowerCase().trim());
  }

  public register(client: Client): void {
    client.on(Events.MessageCreate, async (message: Message) => {
      if (!message.guild || !message.author || message.author.bot) return;
      await this.inspectMessage(message);
    });
  }

  private extractHostname(rawUrl: string): string | null {
    try {
      const parsed = new URL(rawUrl);
      return parsed.hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return null;
    }
  }

  private async inspectMessage(message: Message): Promise<void> {
    const content = message.content;
    if (!content) return;

    const lower = content.toLowerCase();
    const urls = content.match(URL_REGEX) ?? [];
    const reasons: string[] = [];
    let strength = 0;
    let confidence = 0.5;

    for (const rawUrl of urls) {
      const host = this.extractHostname(rawUrl);
      if (!host) continue;

      if (this.blockedDomains.has(host)) {
        strength = Math.max(strength, 90);
        confidence = Math.max(confidence, 0.95);
        reasons.push(`Dominio bloqueado: ${host}`);
      }

      if (SHORTENER_DOMAINS.has(host)) {
        strength = Math.max(strength, 50);
        confidence = Math.max(confidence, 0.65);
        reasons.push(`Acortador de URL detectado: ${host}`);
      }

      if (SUSPICIOUS_TLDS.some((tld) => host.endsWith(tld))) {
        strength = Math.max(strength, 65);
        confidence = Math.max(confidence, 0.75);
        reasons.push(`Extensión/TLD de alto riesgo en enlace: ${host}`);
      }

      if ((host.includes('discord') || host.includes('nitro') || host.includes('steam')) &&
          !['discord.com', 'discordapp.com', 'discord.gg', 'steampowered.com', 'steamcommunity.com'].includes(host)) {
        strength = Math.max(strength, 80);
        confidence = Math.max(confidence, 0.85);
        reasons.push(`Posible dominio impostor/typosquatting: ${host}`);
      }
    }

    const matchedScam = SCAM_KEYWORDS.filter((kw) => lower.includes(kw));
    if (matchedScam.length > 0 && urls.length > 0) {
      strength = Math.max(strength, 85);
      confidence = Math.max(confidence, 0.88);
      reasons.push(`Patrón de estafa con enlace (${matchedScam.join(', ')})`);
    } else if (matchedScam.length >= 2) {
      strength = Math.max(strength, 60);
      confidence = Math.max(confidence, 0.72);
      reasons.push(`Múltiples palabras clave de estafa (${matchedScam.join(', ')})`);
    }

    if (reasons.length === 0) return;

    await message.delete().catch(() => null);

    await this.securityCore.emitSignal({
      guildId: message.guild!.id,
      actorId: message.author.id,
      channelId: message.channelId,
      category: 'ANTI_PHISHING',
      detector: 'AntiPhishingDetector.LinkAndPattern',
      signalStrength: Math.min(100, strength),
      confidence: Math.min(0.96, confidence),
      reason: reasons.join(' | '),
      timestamp: Date.now(),
      metadata: {
        messageId: message.id,
        urls,
      },
    });
  }
}