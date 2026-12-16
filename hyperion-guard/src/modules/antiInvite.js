const { Events } = require('discord.js');
const { isWhitelisted } = require('../core/tracker');

const INVITE_CONFIG = {
  enabled: true,
  allowCurrentGuild: false,
  timeoutMs: 60000,
};

const INVITE_REGEX = /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discordapp\.com\/invite|discord\.com\/invite)\/([a-zA-Z0-9-]+)/gi;

function registerAntiInvite(client) {
  client.on(Events.MessageCreate, async (message) => {
    if (!INVITE_CONFIG.enabled) return;
    if (!message.guild || message.author.bot) return;
    if (!message.content) return;
    if (isWhitelisted(message.guild.id, message.author.id, message.guild.ownerId)) return;

    const matches = [...message.content.matchAll(INVITE_REGEX)];
    if (matches.length === 0) return;

    if (INVITE_CONFIG.allowCurrentGuild) {
      const currentInvites = await message.guild.invites.fetch().catch(() => null);
      const ownCodes = new Set(currentInvites ? currentInvites.map((inv) => inv.code.toLowerCase()) : []);
      const hasExternal = matches.some((m) => !ownCodes.has(m[1].toLowerCase()));
      if (!hasExternal) return;
    }

    await message.delete().catch(() => null);

    const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
    if (member && member.moderatable) {
      await member.timeout(INVITE_CONFIG.timeoutMs, '[Hyperion Guard] Anti-Invite').catch(() => null);
    }
  });
}

module.exports = { registerAntiInvite };