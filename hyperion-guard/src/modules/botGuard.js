const { AuditLogEvent, Events } = require('discord.js');
const { isWhitelisted, recordAndCheck } = require('../core/tracker');
const { executePunishment } = require('../core/punish');

const BOT_GUARD_CONFIG = {
  enabled: true,
  strictMode: true,
  windowMs: 10000,
  maxBotAdds: 1,
  punishment: 'REMOVE_ROLES',
};

async function getBotAdder(guild, botUserId) {
  const logs = await guild.fetchAuditLogs({
    type: AuditLogEvent.BotAdd,
    limit: 5,
  }).catch(() => null);

  if (!logs) return null;

  const entry = logs.entries.find(
    (e) =>
      e.targetId === botUserId &&
      e.executor &&
      e.executor.id !== guild.client.user.id &&
      Date.now() - e.createdTimestamp <= 5000
  );

  return entry ? entry.executor : null;
}

function registerBotGuard(client) {
  client.on(Events.GuildMemberAdd, async (member) => {
    if (!BOT_GUARD_CONFIG.enabled || !member?.guild) return;
    if (!member.user?.bot) return;

    const guild = member.guild;
    const adder = await getBotAdder(guild, member.id);

    if (adder && isWhitelisted(guild.id, adder.id, guild.ownerId)) {
      return;
    }

    const exceeded = adder
      ? recordAndCheck(
          guild.id,
          adder.id,
          'botAdd',
          BOT_GUARD_CONFIG.maxBotAdds,
          BOT_GUARD_CONFIG.windowMs
        )
      : true;

    if (BOT_GUARD_CONFIG.strictMode || exceeded) {
      if (member.kickable) {
        await member.kick('[Hyperion Guard] Bot no autorizado').catch(() => null);
      }

      if (adder && !adder.bot) {
        await executePunishment(
          guild,
          adder.id,
          'botGuard',
          BOT_GUARD_CONFIG.punishment
        );
      }
    }
  });
}

module.exports = { registerBotGuard };