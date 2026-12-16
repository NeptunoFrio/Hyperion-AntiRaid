import {
  AuditLogEvent,
  Client,
  Events,
  GuildMember,
  Invite,
  Message,
  PermissionFlagsBits,
} from 'discord.js';
import { SecurityCore } from '../core/securityCore';

const INVITE_PATTERN = /(discord\.gg|discord\.com\/invite|discordapp\.com\/invite)\/[a-zA-Z0-9-]+/i;

export class InvitePermissionDetector {
  private readonly inviteCreations = new Map<string, number[]>();
  private readonly windowMs = 15000;
  private readonly maxInvitesInWindow = 4;

  constructor(private readonly securityCore: SecurityCore) {}

  public register(client: Client): void {
    client.on(Events.InviteCreate, async (invite: Invite) => {
      if (!invite.guild) return;
      const now = Date.now();
      const inviterId = invite.inviter?.id;
      const key = `${invite.guild.id}:${inviterId ?? 'UNKNOWN'}`;

      const prev = this.inviteCreations.get(key) ?? [];
      const recent = prev.filter((t) => now - t <= this.windowMs);
      recent.push(now);
      this.inviteCreations.set(key, recent);

      if (recent.length >= this.maxInvitesInWindow) {
        await this.securityCore.emitSignal({
          guildId: invite.guild.id,
          actorId: inviterId,
          channelId: invite.channelId ?? undefined,
          category: 'INVITE_GUARD',
          detector: 'InvitePermissionDetector.MassInviteCreate',
          signalStrength: 70,
          confidence: 0.8,
          reason: `${recent.length} invitaciones creadas en ${this.windowMs / 1000}s`,
          timestamp: now,
          metadata: {
            code: invite.code,
            count: recent.length,
          },
        });
      }
    });

    client.on(Events.MessageCreate, async (message: Message) => {
      if (!message.guild || !message.author || message.author.bot) return;
      if (!INVITE_PATTERN.test(message.content)) return;

      const member =
        message.member ??
        (await message.guild.members.fetch(message.author.id).catch(() => null));

      if (member?.permissions.has(PermissionFlagsBits.ManageGuild)) return;

      await message.delete().catch(() => null);
      await this.securityCore.emitSignal({
        guildId: message.guild.id,
        actorId: message.author.id,
        channelId: message.channelId,
        category: 'INVITE_GUARD',
        detector: 'InvitePermissionDetector.UnauthorizedInviteLink',
        signalStrength: 55,
        confidence: 0.75,
        reason: 'Enlace de invitación externo publicado sin permiso de gestión del servidor',
        timestamp: Date.now(),
        metadata: {
          messageId: message.id,
        },
      });
    });

    client.on(Events.GuildMemberUpdate, async (_oldMember, newMember) => {
      if (!newMember?.guild) return;
      const member = newMember.partial
        ? await newMember.fetch().catch(() => null)
        : newMember;
      if (!member) return;

      const hasAdmin = member.permissions.has(PermissionFlagsBits.Administrator);
      const hasBanOrKick =
        member.permissions.has(PermissionFlagsBits.BanMembers) ||
        member.permissions.has(PermissionFlagsBits.KickMembers);

      if (!hasAdmin && !hasBanOrKick) return;

      const logs = await member.guild
        .fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 3 })
        .catch(() => null);

      const now = Date.now();
      const botId = member.guild.client.user?.id;
      const entry = logs?.entries.find(
        (e) =>
          e.targetId === member.id &&
          e.executor &&
          e.executor.id !== botId &&
          now - e.createdTimestamp <= 5000
      );

      if (!entry?.executor) return;

      await this.securityCore.emitSignal({
        guildId: member.guild.id,
        actorId: entry.executor.id,
        targetId: member.id,
        category: 'PERMISSIONS',
        detector: 'InvitePermissionDetector.SensitiveRoleGrant',
        signalStrength: hasAdmin ? 80 : 60,
        confidence: 0.82,
        reason: `Asignación de permisos sensibles (${hasAdmin ? 'Administrator' : 'Ban/Kick'}) a <@${member.id}>`,
        timestamp: now,
        metadata: {
          targetMemberId: member.id,
          hasAdmin,
        },
      });
    });
  }
}