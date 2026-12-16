const { AuditLogEvent, Events, PermissionsBitField } = require('discord.js');
const { isWhitelisted, recordAndCheck } = require('../core/tracker');
const { executePunishment } = require('../core/punish');

const PERMISSION_CONFIG = {
  enabled: true,
  windowMs: 10000,
  maxChanges: 2,
  punishment: 'REMOVE_ROLES',
  dangerousFlags: [
    PermissionsBitField.Flags.Administrator,
    PermissionsBitField.Flags.ManageGuild,
    PermissionsBitField.Flags.ManageRoles,
    PermissionsBitField.Flags.ManageChannels,
    PermissionsBitField.Flags.BanMembers,
    PermissionsBitField.Flags.KickMembers,
    PermissionsBitField.Flags.ManageWebhooks,
  ],
};

function hasDangerousPermission(role) {
  if (!role || !role.permissions) return false;
  return PERMISSION_CONFIG.dangerousFlags.some((flag) => role.permissions.has(flag));
}

async function getRoleUpdateExecutor(guild) {
  const logs = await guild.fetchAuditLogs({
    type: AuditLogEvent.RoleUpdate,
    limit: 1,
  }).catch(() => null);

  if (!logs) return null;
  const entry = logs.entries.first();
  if (!entry || !entry.executor) return null;
  if (entry.executor.id === guild.client.user.id) return null;
  if (Date.now() - entry.createdTimestamp > 5000) return null;

  return entry.executor;
}

function registerPermissionGuard(client) {
  client.on(Events.GuildRoleUpdate, async (oldRole, newRole) => {
    if (!PERMISSION_CONFIG.enabled || !newRole?.guild) return;
    const guild = newRole.guild;

    const permsChanged = oldRole.permissions.bitfield !== newRole.permissions.bitfield;
    const everyoneTouched = newRole.id === guild.id && permsChanged;
    const addedDanger = hasDangerousPermission(newRole) && !hasDangerousPermission(oldRole);

    if (!permsChanged && !everyoneTouched && !addedDanger) return;

    const executor = await getRoleUpdateExecutor(guild);
    if (!executor || executor.bot) return;
    if (isWhitelisted(guild.id, executor.id, guild.ownerId)) return;

    const exceeded = recordAndCheck(
      guild.id,
      executor.id,
      'permChange',
      PERMISSION_CONFIG.maxChanges,
      PERMISSION_CONFIG.windowMs
    );

    if (exceeded || everyoneTouched) {
      await newRole.setPermissions(oldRole.permissions, '[Hyperion Guard] Revertir permisos').catch(() => null);
      await executePunishment(
        guild,
        executor.id,
        'permissionGuard',
        PERMISSION_CONFIG.punishment
      );
    }
  });
}

module.exports = { registerPermissionGuard };