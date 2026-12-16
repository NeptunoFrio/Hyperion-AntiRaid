const { Events } = require('discord.js');
const { isWhitelisted } = require('../core/tracker');

const PHISHING_CONFIG = {
  enabled: true,
  timeoutMs: 120000,
  blockedDomains: new Set([
    'discord-nitro.gift',
    'steamcommunity.ru',
    'free-nitro.click',
    'claim-nitro.xyz',
  ]),
  shorteners: new Set([
    'bit.ly',
    'tinyurl.com',
    't.co',
    'cutt.ly',
    'rb.gy',
    'is.gd',
  ]),
  scamPhrases: [
    'free nitro',
    'claim your nitro',
    'steam gift',
    'cs2 skin',
    'csgo skin',
    'airdrop claim',
    'verify your account now',
  ],
};

const URL_REGEX = /https?:\/\/([^\s/$.?#].[^\s]*)/gi;

function looksLikeFakeDiscordDomain(host) {
  const clean = host.toLowerCase().replace(/^www\./, '');
  if (clean === 'discord.com' || clean === 'discordapp.com' || clean === 'discord.gg') {
    return false;
  }
  const hasDiscord = clean.includes('disc') || clean.includes('nitro') || clean.includes('steam');
  const weirdTld = /\.(xyz|top|click|ru|tk|ml|ga|cf|gq|zip|cam)$/.test(clean);
  return hasDiscord && (weirdTld || clean.includes('-'));
}

function isSuspiciousMessage(content) {
  const lower = content.toLowerCase();

  for (const phrase of PHISHING_CONFIG.scamPhrases) {
    if (lower.includes(phrase)) {
      const hasLink = /https?:\/\//i.test(content) || /discord\.gg\//i.test(content);
      if (hasLink || lower.includes('free nitro') || lower.includes('claim your nitro')) {
        return `patron_scam:${phrase}`;
      }
    }
  }

  const matches = [...content.matchAll(URL_REGEX)];
  for (const match of matches) {
    const rawHost = match[1].split('/')[0].split(':')[0].toLowerCase().replace(/^www\./, '');
    if (PHISHING_CONFIG.blockedDomains.has(rawHost)) {
      return `dominio_bloqueado:${rawHost}`;
    }
    if (PHISHING_CONFIG.shorteners.has(rawHost)) {
      return `acortador:${rawHost}`;
    }
    if (looksLikeFakeDiscordDomain(rawHost)) {
      return `dominio_similar:${rawHost}`;
    }
  }

  return null;
}

function registerAntiPhishing(client) {
  client.on(Events.MessageCreate, async (message) => {
    if (!PHISHING_CONFIG.enabled) return;
    if (!message.guild || message.author.bot) return;
    if (!message.content) return;
    if (isWhitelisted(message.guild.id, message.author.id, message.guild.ownerId)) return;

    const reason = isSuspiciousMessage(message.content);
    if (!reason) return;

    await message.delete().catch(() => null);

    const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
    if (member && member.moderatable) {
      await member.timeout(PHISHING_CONFIG.timeoutMs, `[Hyperion Guard] Anti-Phishing (${reason})`).catch(() => null);
    }
  });
}

module.exports = { registerAntiPhishing };