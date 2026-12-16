const { AuditLogEvent, Events } = require('discord.js');
const { isWhitelisted, recordAndCheck } = require('../core/tracker');
const { executePunishment } = require('../core/punish');

const ROLE_CONFIG = {
  enabled: true,
  windowMs: 10000,
  maxCreates: 3,
  maxDeletes: 2,
  punishment: 'REMOVE_ROLES',
};

async function getRoleExecutor(guild, auditType) {
  const logs = await guild.fetchAuditLogs({
    type: auditType,
    limit: 1,
  }).catch(() => null);

  if (!logs) return null;
  const entry = logs.entries.first();
  if (!entry || !entry.executor) return null;
  if (entry.executor.id === guild.client.user.id) return null;
  if (Date.now() - entry.createdTimestamp > 5000) return null;

  return entry.executor;
}

function registerRoleGuard(client) {
  client.on(Events.GuildRoleCreate, async (role) => {
    if (!ROLE_CONFIG.enabled || !role?.guild) return;
    const guild = role.guild;

    const executor = await getRoleExecutor(guild, AuditLogEvent.RoleCreate);
    if (!executor || executor.bot) return;
    if (isWhitelisted(guild.id, executor.id, guild.ownerId)) return;

    const exceeded = recordAndCheck(
      guild.id,
      executor.id,
      'roleCreate',
      ROLE_CONFIG.maxCreates,
      ROLE_CONFIG.windowMs
    );

    if (exceeded) {
      await role.delete('[Hyperion Guard] Anti-RoleCreate raid').catch(() => null);
      await executePunishment(
        guild,
        executor.id,
        'roleGuard',
        ROLE_CONFIG.punishment
      );
    }
  });

  client.on(Events.GuildRoleDelete, async (role) => {
    if (!ROLE_CONFIG.enabled || !role?.guild) return;
    const guild = role.guild;

    const executor = await getRoleExecutor(guild, AuditLogEvent.RoleDelete);
    if (!executor || executor.bot) return;
    if (isWhitelisted(guild.id, executor.id, guild.ownerId)) return;

    const exceeded = recordAndCheck(
      guild.id,
      executor.id,
      'roleDelete',
      ROLE_CONFIG.maxDeletes,
      ROLE_CONFIG.windowMs
    );

    if (exceeded) {
      await guild.roles.create({
        name: role.name,
        color: role.color,
        hoist: role.hoist,
        position: role.position,
        permissions: role.permissions,
        mentionable: role.mentionable,
        reason: '[Hyperion Guard] Restaurar rol eliminado en ráfaga',
      }).catch(() => null);

      await executePunishment(
        guild,
        executor.id,
        'roleGuard',
        ROLE_CONFIG.punishment
      );
    }
  });
}

module.exports = { registerRoleGuard };