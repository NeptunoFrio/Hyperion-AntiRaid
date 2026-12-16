import {
  Guild,
  GuildMember,
  PermissionFlagsBits,
  Role,
} from 'discord.js';
import { PolicyDecision, RiskAssessment } from './types';
import { AuditEngine } from './auditEngine';
import { RiskEngine } from './riskEngine';

export class ResponseEngine {
  private readonly quarantineRoles = new Map<string, string>();
  private readonly lockdownGuilds = new Set<string>();

  constructor(
    private readonly riskEngine: RiskEngine,
    private readonly auditEngine: AuditEngine
  ) {}

  public setQuarantineRole(guildId: string, roleId: string): void {
    this.quarantineRoles.set(guildId, roleId);
  }

  public isLockdownActive(guildId: string): boolean {
    return this.lockdownGuilds.has(guildId);
  }

  public async execute(
    guild: Guild,
    assessment: RiskAssessment,
    decision: PolicyDecision
  ): Promise<boolean> {
    if (decision.action === 'NONE') return false;

    const botMember =
      guild.members.me ?? (await guild.members.fetchMe().catch(() => null));

    if (!botMember) return false;

    let executed = false;

    if (decision.triggerLockdown) {
      await this.enableLockdown(guild, botMember);
    }

    if (assessment.actorId && assessment.actorId !== guild.ownerId) {
      const targetMember = await guild.members
        .fetch(assessment.actorId)
        .catch(() => null);

      if (targetMember) {
        const canActOnMember =
          targetMember.roles.highest.position < botMember.roles.highest.position;

        if (canActOnMember) {
          switch (decision.action) {
            case 'QUARANTINE':
              executed = await this.applyQuarantine(guild, targetMember, botMember);
              break;
            case 'TIMEOUT':
              if (
                botMember.permissions.has(PermissionFlagsBits.ModerateMembers) &&
                targetMember.moderatable
              ) {
                await targetMember
                  .timeout(
                    decision.durationMs ?? 15 * 60 * 1000,
                    `[Hyperion Guard] ${assessment.category}`
                  )
                  .catch(() => null);
                executed = true;
              }
              break;
            case 'STRIP_ROLES':
              executed = await this.stripRoles(targetMember, botMember);
              break;
            case 'KICK':
              if (
                botMember.permissions.has(PermissionFlagsBits.KickMembers) &&
                targetMember.kickable
              ) {
                await targetMember
                  .kick(`[Hyperion Guard] ${assessment.category}`)
                  .catch(() => null);
                executed = true;
              }
              break;
            case 'BAN':
              if (
                botMember.permissions.has(PermissionFlagsBits.BanMembers) &&
                targetMember.bannable
              ) {
                await targetMember
                  .ban({ reason: `[Hyperion Guard] ${assessment.category}` })
                  .catch(() => null);
                executed = true;
              }
              break;
            default:
              executed = true;
              break;
          }
        }
      }

      if (executed && ['STRIP_ROLES', 'KICK', 'BAN'].includes(decision.action)) {
        this.riskEngine.clearActor(guild.id, assessment.actorId);
      }
    }

    await this.auditEngine.recordIncident(guild, assessment, decision);
    return executed;
  }

  private async stripRoles(member: GuildMember, botMember: GuildMember): Promise<boolean> {
    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) return false;

    const removable = member.roles.cache.filter(
      (role) =>
        role.id !== member.guild.id &&
        !role.managed &&
        role.position < botMember.roles.highest.position
    );

    if (removable.size === 0) return false;

    await member.roles
      .remove(removable, '[Hyperion Guard] Contención de permisos por actividad sospechosa')
      .catch(() => null);
    return true;
  }

  private async applyQuarantine(
    guild: Guild,
    member: GuildMember,
    botMember: GuildMember
  ): Promise<boolean> {
    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) return false;

    let qRole: Role | undefined;
    const savedId = this.quarantineRoles.get(guild.id);
    if (savedId) {
      qRole = guild.roles.cache.get(savedId);
    }

    if (!qRole) {
      qRole = guild.roles.cache.find((r) => r.name === 'Hyperion Quarantine');
    }

    if (!qRole) {
      qRole = await guild.roles
        .create({
          name: 'Hyperion Quarantine',
          color: 0x2b2d31,
          permissions: [],
          reason: '[Hyperion Guard] Rol automático de cuarentena',
        })
        .catch(() => undefined);
    }

    if (!qRole || qRole.position >= botMember.roles.highest.position) return false;

    this.quarantineRoles.set(guild.id, qRole.id);
    await this.stripRoles(member, botMember);
    await member.roles
      .add(qRole, '[Hyperion Guard] Usuario puesto en cuarentena')
      .catch(() => null);
    return true;
  }

  public async enableLockdown(guild: Guild, botMember: GuildMember): Promise<boolean> {
    if (this.lockdownGuilds.has(guild.id)) return true;
    if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) return false;

    const everyone = guild.roles.everyone;
    const currentPerms = everyone.permissions;
    const lockedPerms = currentPerms.remove([
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.SendMessagesInThreads,
      PermissionFlagsBits.CreatePublicThreads,
      PermissionFlagsBits.CreatePrivateThreads,
      PermissionFlagsBits.AddReactions,
    ]);

    await everyone
      .setPermissions(lockedPerms, '[Hyperion Guard] Emergency Lockdown activado')
      .catch(() => null);

    this.lockdownGuilds.add(guild.id);
    return true;
  }

  public async disableLockdown(guild: Guild): Promise<boolean> {
    if (!this.lockdownGuilds.has(guild.id)) return false;

    const everyone = guild.roles.everyone;
    const restoredPerms = everyone.permissions.add([
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.SendMessagesInThreads,
      PermissionFlagsBits.CreatePublicThreads,
      PermissionFlagsBits.CreatePrivateThreads,
      PermissionFlagsBits.AddReactions,
    ]);

    await everyone
      .setPermissions(restoredPerms, '[Hyperion Guard] Emergency Lockdown desactivado')
      .catch(() => null);

    this.lockdownGuilds.delete(guild.id);
    return true;
  }
}