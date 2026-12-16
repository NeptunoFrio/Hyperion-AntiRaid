const { Events } = require('discord.js');
const { isWhitelisted, recordAndCheck } = require('../core/tracker');
const { executePunishment } = require('../core/punish');

const RAID_CONFIG = {
  enabled: true,
  windowMs: 10000,
  maxJoins: 5,
  punishment: 'KICK',
};

function registerAntiJoinRaid(client) {
  client.on(Events.GuildMemberAdd, async (member) => {
    if (!RAID_CONFIG.enabled) return;
    if (member.user.bot) return;
    if (isWhitelisted(member.guild.id, member.id, member.guild.ownerId)) return;

    const triggered = recordAndCheck(
      member.guild.id,
      'JOIN_RAID',
      'memberJoin',
      RAID_CONFIG.maxJoins,
      RAID_CONFIG.windowMs
    );

    if (triggered) {
      await executePunishment(
        member.guild,
        member.id,
        'antiJoinRaid',
        RAID_CONFIG.punishment
      );
    }
  });
}

module.exports = { registerAntiJoinRaid };