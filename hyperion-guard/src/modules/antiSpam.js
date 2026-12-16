const { Events } = require('discord.js');
const { isWhitelisted, recordAndCheck } = require('../core/tracker');

const SPAM_CONFIG = {
  enabled: true,
  windowMs: 7000,
  maxMessages: 5,
  maxDuplicates: 3,
  maxMentions: 5,
  timeoutMs: 60000,
};

const lastMessages = new Map();

function isDuplicateSpam(guildId, userId, content) {
  if (!content) return false;
  const key = `${guildId}:${userId}`;
  const now = Date.now();
  const entries = lastMessages.get(key) || [];
  const recent = entries.filter((item) => now - item.ts < SPAM_CONFIG.windowMs);
  recent.push({ content: content.trim().toLowerCase(), ts: now });
  lastMessages.set(key, recent);

  const normalized = content.trim().toLowerCase();
  const matches = recent.filter((item) => item.content === normalized).length;
  return matches > SPAM_CONFIG.maxDuplicates;
}

function registerAntiSpam(client) {
  client.on(Events.MessageCreate, async (message) => {
    if (!SPAM_CONFIG.enabled) return;
    if (!message.guild || message.author.bot) return;
    if (isWhitelisted(message.guild.id, message.author.id, message.guild.ownerId)) return;

    const rateSpam = recordAndCheck(
      message.guild.id,
      message.author.id,
      'msgRate',
      SPAM_CONFIG.maxMessages,
      SPAM_CONFIG.windowMs
    );

    const dupSpam = isDuplicateSpam(message.guild.id, message.author.id, message.content);
    const mentionSpam = message.mentions.users.size + message.mentions.roles.size > SPAM_CONFIG.maxMentions;

    if (rateSpam || dupSpam || mentionSpam) {
      await message.delete().catch(() => null);
      const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
      if (member && member.moderatable) {
        await member.timeout(SPAM_CONFIG.timeoutMs, '[Hyperion Guard] Anti-Spam').catch(() => null);
      }
    }
  });
}

module.exports = { registerAntiSpam };