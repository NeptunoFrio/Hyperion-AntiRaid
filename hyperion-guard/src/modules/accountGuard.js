const { Events } = require('discord.js');
const { isWhitelisted, recordAndCheck } = require('../core/tracker');

const ACCOUNT_CONFIG = {
  enabled: true,
  minAccountAgeMs: 1000 * 60 * 60 * 24 * 3, // 3 días
  windowMs: 1000 * 60 * 10, // 10 minutos
  maxRejoins: 3,
  timeoutMs: 1000 * 60 * 5, // 5 minutos
};

function registerAccountGuard(client) {
  client.on(Events.GuildMemberAdd, async (member) => {
    if (!ACCOUNT_CONFIG.enabled) return;
    if (member.user.bot) return;
    if (isWhitelisted(member.guild.id, member.id, member.guild.ownerId)) return;

    const accountAge = Date.now() - member.user.createdTimestamp;
    const isTooYoung = accountAge < ACCOUNT_CONFIG.minAccountAgeMs;

    const repeatedJoin = recordAndCheck(
      member.guild.id,
      member.id,
      'accountRejoin',
      ACCOUNT_CONFIG.maxRejoins,
      ACCOUNT_CONFIG.windowMs
    );

    if ((isTooYoung || repeatedJoin) && member.moderatable) {
      const reason = isTooYoung ? 'cuenta_reciente' : 'entradas_repetidas';
      await member.timeout(
        ACCOUNT_CONFIG.timeoutMs,
        `[Hyperion Guard] AccountGuard (${reason})`
      ).catch(() => null);
    }
  });
}

module.exports = { registerAccountGuard };