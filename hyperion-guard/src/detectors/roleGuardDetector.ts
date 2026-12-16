import {
  AuditLogEvent,
  Client,
  Events,
  Guild,
  Role,
} from 'discord.js';
import { SecurityCore } from '../core/securityCore';

interface RoleEditBucket {
  timestamps: number[];
}

export class RoleGuardDetector {
  private readonly edits = new Map<string, RoleEditBucket>();
  private readonly windowMs = 12000;
  private readonly editThreshold = 4;
  private readonly maxAuditAgeMs = 5000;

  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: Client): void {
    client.on(Events.GuildRoleUpdate, async (oldRole: Role, newRole: Role) => {
      if (!newRole?.guild) return;
      await this.inspectRoleUpdate(newRole.guild, oldRole, newRole);
    });
  }

  private async inspectRoleUpdate(
    guild: Guild,
    oldRole: Role,
    newRole: Role
  ): Promise<void> {
    const reasons: string[] = [];
    let strength = 0;
    let confidence = 0.65;

    if (oldRole.name !== newRole.name) {
      strength += 35;
      confidence = Math.max(confidence, 0.7);
      reasons.push(`Renombre de rol "${oldRole.name}" -> "${newRole.name}"`);
    }

    const posDelta = Math.abs(newRole.position - oldRole.position);
    if (posDelta >= 5) {
      strength += 50;
      confidence = Math.max(confidence, 0.78);
      reasons.push(`Salto de posición de ${posDelta} niveles en @${newRole.name}`);
    }

    if (oldRole.hoist !== newRole.hoist || oldRole.mentionable !== newRole.mentionable) {
      strength += 25;
      confidence = Math.max(confidence, 0.65);
      reasons.push(`Cambio de visibilidad/mención en @${newRole.name}`);
    }

    const logs = await guild
      .fetchAuditLogs({ type: AuditLogEvent.RoleUpdate, limit: 5 })
      .catch(() => null);

    const now = Date.now();
    const botId = guild.client.user?.id;
    const entry = logs?.entries.find(
      (e) =>
        e.targetId === newRole.id &&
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
        confidence = Math.max(confidence, 0.82);
        reasons.push(`${recent.length} ediciones de roles en ${this.windowMs / 1000}s`);
      }
    }

    if (reasons.length === 0) return;

    await this.securityCore.emitSignal({
      guildId: guild.id,
      actorId,
      targetId: newRole.id,
      category: 'ROLE_GUARD',
      detector: 'RoleGuardDetector.RoleMutation',
      signalStrength: Math.min(95, strength),
      confidence: Math.min(0.94, confidence),
      reason: reasons.join(' | '),
      timestamp: now,
      metadata: {
        roleId: newRole.id,
        roleName: newRole.name,
        oldPosition: oldRole.position,
        newPosition: newRole.position,
      },
    });
  }
}