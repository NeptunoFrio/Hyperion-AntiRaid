import {
  AuditLogEvent,
  Client,
  Events,
  Guild,
  GuildChannel,
  PermissionFlagsBits,
  Role,
} from 'discord.js';
import { SecurityCore } from '../core/securityCore';

interface ActionCounter {
  timestamps: number[];
}

export class AntiNukeDetector {
  private readonly counters = new Map<string, ActionCounter>();
  private readonly windowMs = 10000;
  private readonly maxAuditAgeMs = 5000;

  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: Client): void {
    client.on(Events.ChannelDelete, async (channel) => {
      if (!('guild' in channel) || !channel.guild) return;
      await this.inspectAuditAction(
        channel.guild,
        AuditLogEvent.ChannelDelete,
        channel.id,
        'channelDelete',
        3,
        65,
        `Eliminación de canal #${channel.name}`
      );
    });

    client.on(Events.ChannelCreate, async (channel: GuildChannel) => {
      if (!channel?.guild) return;
      await this.inspectAuditAction(
        channel.guild,
        AuditLogEvent.ChannelCreate,
        channel.id,
        'channelCreate',
        4,
        55,
        `Creación de canal #${channel.name}`
      );
    });

    client.on(Events.GuildRoleDelete, async (role: Role) => {
      if (!role?.guild) return;
      await this.inspectAuditAction(
        role.guild,
        AuditLogEvent.RoleDelete,
        role.id,
        'roleDelete',
        3,
        70,
        `Eliminación de rol @${role.name}`
      );
    });

    client.on(Events.GuildRoleCreate, async (role: Role) => {
      if (!role?.guild) return;
      await this.inspectAuditAction(
        role.guild,
        AuditLogEvent.RoleCreate,
        role.id,
        'roleCreate',
        4,
        55,
        `Creación de rol @${role.name}`
      );
    });

    client.on(Events.GuildRoleUpdate, async (oldRole: Role, newRole: Role) => {
      if (!newRole?.guild) return;
      const gainedAdmin =
        !oldRole.permissions.has(PermissionFlagsBits.Administrator) &&
        newRole.permissions.has(PermissionFlagsBits.Administrator);
      const gainedDangerous =
        !oldRole.permissions.has(PermissionFlagsBits.ManageGuild) &&
        newRole.permissions.has(PermissionFlagsBits.ManageGuild);

      if (gainedAdmin || gainedDangerous) {
        await this.inspectAuditAction(
          newRole.guild,
          AuditLogEvent.RoleUpdate,
          newRole.id,
          'roleEscalation',
          1,
          80,
          `Escalada de permisos críticos en rol @${newRole.name}`
        );
      }
    });
  }

  private recordAction(guildId: string, actorId: string, bucket: string): number {
    const now = Date.now();
    const key = `${guildId}:${actorId}:${bucket}`;
    const entry = this.counters.get(key) ?? { timestamps: [] };
    const valid = entry.timestamps.filter((t) => now - t <= this.windowMs);
    valid.push(now);
    this.counters.set(key, { timestamps: valid });
    return valid.length;
  }

  private async inspectAuditAction(
    guild: Guild,
    auditType: AuditLogEvent,
    targetId: string,
    bucket: string,
    threshold: number,
    baseStrength: number,
    detail: string
  ): Promise<void> {
    const botId = guild.client.user?.id;
    const logs = await guild.fetchAuditLogs({ type: auditType, limit: 5 }).catch(() => null);
    if (!logs) return;

    const now = Date.now();
    const entry = logs.entries.find(
      (e) =>
        e.targetId === targetId &&
        e.executor &&
        e.executor.id !== botId &&
        now - e.createdTimestamp <= this.maxAuditAgeMs
    );

    if (!entry || !entry.executor) return;

    const count = this.recordAction(guild.id, entry.executor.id, bucket);
    if (count < threshold) return;

    const strength = Math.min(100, baseStrength + (count - threshold) * 10);
    const confidence = Math.min(0.95, 0.72 + (count - threshold) * 0.08);

    await this.securityCore.emitSignal({
      guildId: guild.id,
      actorId: entry.executor.id,
      targetId,
      category: 'ANTI_NUKE',
      detector: `AntiNukeDetector.${bucket}`,
      signalStrength: strength,
      confidence,
      reason: `${detail} (${count} acciones en ${this.windowMs / 1000}s)`,
      timestamp: now,
      metadata: {
        bucket,
        count,
        auditType,
      },
    });
  }
}