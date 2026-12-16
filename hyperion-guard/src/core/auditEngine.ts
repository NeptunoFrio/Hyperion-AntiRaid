import {
  ChannelType,
  ContainerBuilder,
  Guild,
  MessageFlags,
  TextDisplayBuilder,
} from 'discord.js';
import { PolicyDecision, RiskAssessment } from './types';

export interface IncidentRecord {
  id: string;
  guildId: string;
  actorId?: string;
  targetId?: string;
  category: string;
  riskScore: number;
  confidence: number;
  actionTaken: string;
  reasons: string[];
  timestamp: number;
}

const TOKEN_PATTERN = /[MN][A-Za-z\d]{23,28}\.[A-Za-z\d-_]{6}\.[A-Za-z\d-_]{27,}/g;

export function redactSecrets(input: string): string {
  return input.replace(TOKEN_PATTERN, '[REDACTED_TOKEN]');
}

export class AuditEngine {
  private readonly incidents: IncidentRecord[] = [];
  private readonly logChannels = new Map<string, string>();
  private readonly maxMemoryRecords = 5000;

  public setLogChannel(guildId: string, channelId: string): void {
    this.logChannels.set(guildId, channelId);
  }

  public getLogChannel(guildId: string): string | undefined {
    return this.logChannels.get(guildId);
  }

  public getGuildIncidents(guildId: string, limit = 25): IncidentRecord[] {
    return this.incidents
      .filter((item) => item.guildId === guildId)
      .slice(-limit)
      .reverse();
  }

  public async recordIncident(
    guild: Guild,
    assessment: RiskAssessment,
    decision: PolicyDecision
  ): Promise<IncidentRecord> {
    const safeReasons = assessment.reasons.map((r) => redactSecrets(r));
    const record: IncidentRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      guildId: guild.id,
      actorId: assessment.actorId,
      targetId: assessment.targetId,
      category: assessment.category,
      riskScore: assessment.riskScore,
      confidence: assessment.confidence,
      actionTaken: decision.action,
      reasons: safeReasons,
      timestamp: Date.now(),
    };

    this.incidents.push(record);
    if (this.incidents.length > this.maxMemoryRecords) {
      this.incidents.shift();
    }

    await this.dispatchDiscordAlert(guild, record, decision);
    return record;
  }

  private async dispatchDiscordAlert(
    guild: Guild,
    record: IncidentRecord,
    decision: PolicyDecision
  ): Promise<void> {
    const channelId = this.logChannels.get(guild.id);
    if (!channelId) return;

    const channel =
      guild.channels.cache.get(channelId) ??
      (await guild.channels.fetch(channelId).catch(() => null));

    if (!channel || channel.type !== ChannelType.GuildText) return;

    const severity =
      record.riskScore >= 85
        ? 'CRÍTICA'
        : record.riskScore >= 60
          ? 'ALTA'
          : record.riskScore >= 35
            ? 'MEDIA'
            : 'BAJA';

    const body = [
      `**ID Incidente:** \`${record.id}\``,
      `**Categoría:** \`${record.category}\` | **Severidad:** \`${severity}\``,
      `**Riesgo:** \`${record.riskScore}/100\` | **Confianza:** \`${Math.round(record.confidence * 100)}%\``,
      `**Actor:** ${record.actorId ? `<@${record.actorId}> (\`${record.actorId}\`)` : '`Sistema`'}`,
      record.targetId ? `**Objetivo:** \`${record.targetId}\`` : null,
      `**Acción ejecutada:** \`${decision.action}\``,
      `**Señales:**\n${record.reasons.map((r) => `• ${r}`).join('\n')}`,
    ]
      .filter(Boolean)
      .join('\n');

    const container = new ContainerBuilder().addTextDisplayComponents(
      new TextDisplayBuilder().setContent('### Hyperion Guard — Registro de Seguridad'),
      new TextDisplayBuilder().setContent(body)
    );

    await channel
      .send({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      })
      .catch(() => null);
  }
}