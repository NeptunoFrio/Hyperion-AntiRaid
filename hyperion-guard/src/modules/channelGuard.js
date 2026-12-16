const { AuditLogEvent, Events } = require('discord.js');
const { isWhitelisted, recordAndCheck } = require('../core/tracker');
const { executePunishment } = require('../core/punish');

const CHANNEL_CONFIG = {
  enabled: true,
  windowMs: 10000,
  maxCreates: 3,
  maxDeletes: 2,
  punishment: 'REMOVE_ROLES',
};

async function getChannelExecutor(guild, auditType) {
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

function registerChannelGuard(client) {
  client.on(Events.ChannelCreate, async (channel) => {
    if (!CHANNEL_CONFIG.enabled || !channel?.guild) return;
    const guild = channel.guild;

    const executor = await getChannelExecutor(guild, AuditLogEvent.ChannelCreate);
    if (!executor || executor.bot) return;
    if (isWhitelisted(guild.id, executor.id, guild.ownerId)) return;

    const exceeded = recordAndCheck(
      guild.id,
      executor.id,
      'channelCreate',
      CHANNEL_CONFIG.maxCreates,
      CHANNEL_CONFIG.windowMs
    );

    if (exceeded) {
      await channel.delete('[Hyperion Guard] Anti-ChannelCreate raid').catch(() => null);
      await executePunishment(
        guild,
        executor.id,
        'channelGuard',
        CHANNEL_CONFIG.punishment
      );
    }
  });

  client.on(Events.ChannelDelete, async (channel) => {
    if (!CHANNEL_CONFIG.enabled || !channel?.guild) return;
    const guild = channel.guild;

    const executor = await getChannelExecutor(guild, AuditLogEvent.ChannelDelete);
    if (!executor || executor.bot) return;
    if (isWhitelisted(guild.id, executor.id, guild.ownerId)) return;

    const exceeded = recordAndCheck(
      guild.id,
      executor.id,
      'channelDelete',
      CHANNEL_CONFIG.maxDeletes,
      CHANNEL_CONFIG.windowMs
    );

    if (exceeded) {
      await guild.channels.create({
        name: channel.name,
        type: channel.type,
        topic: channel.topic || undefined,
        nsfw: channel.nsfw,
        parent: channel.parentId || undefined,
        position: channel.position,
        permissionOverwrites: channel.permissionOverwrites?.cache.map((ow) => ({
          id: ow.id,
          allow: ow.allow.bitfield,
          deny: ow.deny.bitfield,
          type: ow.type,
        })),
        reason: '[Hyperion Guard] Restaurar canal eliminado en ráfaga',
      }).catch(() => null);

      await executePunishment(
        guild,
        executor.id,
        'channelGuard',
        CHANNEL_CONFIG.punishment
      );
    }
  });
}

module.exports = { registerChannelGuard };