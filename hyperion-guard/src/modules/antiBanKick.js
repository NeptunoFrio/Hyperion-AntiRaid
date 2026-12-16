const { AuditLogEvent, Events } = require('discord.js');
const { isWhitelisted, recordAndCheck } = require('../core/tracker');
const { executePunishment } = require('../core/punish');

const BANKICK_CONFIG = {
  enabled: true,
  windowMs: 10000,
  maxBans: 3,
  maxKicks: 3,
  punishment: 'REMOVE_ROLES',
};

async function getModerationExecutor(guild, auditType, targetId) {
  const logs = await guild.fetchAuditLogs({
    type: auditType,
    limit: 5,
  }).catch(() => null);

  if (!logs) return null;

  const entry = logs.entries.find(
    (e) =>
      (!targetId || e.targetId === targetId) &&
      e.executor &&
      e.executor.id !== guild.client.user.id &&
      Date.now() - e.createdTimestamp <= 5000
  );

  return entry ? entry.executor : null;
}

function registerAntiBanKick(client) {
  client.on(Events.GuildBanAdd, async (ban) => {
    if (!BANKICK_CONFIG.enabled || !ban?.guild) return;
    const guild = ban.guild;

    const executor = await getModerationExecutor(
      guild,
      AuditLogEvent.MemberBanAdd,
      ban.user?.id
    );
    if (!executor || executor.bot) return;
    if (isWhitelisted(guild.id, executor.id, guild.ownerId)) return;

    const exceeded = recordAndCheck(
      guild.id,
      executor.id,
      'memberBan',
      BANKICK_CONFIG.maxBans,
      BANKICK_CONFIG.windowMs
    );

    if (exceeded) {
      if (ban.user?.id) {
        await guild.members.unban(ban.user.id, '[Hyperion Guard] Revertir ban masivo').catch(() => null);
      }
      await executePunishment(
        guild,
        executor.id,
        'antiBanKick',
        BANKICK_CONFIG.punishment
      );
    }
  });

  client.on(Events.GuildMemberRemove, async (member) => {
    if (!BANKICK_CONFIG.enabled || !member?.guild) return;
    const guild = member.guild;

    const executor = await getModerationExecutor(
      guild,
      AuditLogEvent.MemberKick,
      member.id
    );
    if (!executor || executor.bot) return;
    if (isWhitelisted(guild.id, executor.id, guild.ownerId)) return;

    const exceeded = recordAndCheck(
      guild.id,
      executor.id,
      'memberKick',
      BANKICK_CONFIG.maxKicks,
      BANKICK_CONFIG.windowMs
    );

    if (exceeded) {
      await executePunishment(
        guild,
        executor.id,
        'antiBanKick',
        BANKICK_CONFIG.punishment
      );
    }
  });
}

module.exports = { registerAntiBanKick };