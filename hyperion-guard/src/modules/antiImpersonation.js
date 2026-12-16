const { Events } = require('discord.js');
const { isWhitelisted } = require('../core/tracker');

const IMPERSONATION_CONFIG = {
  enabled: true,
  protectedIds: new Set([
    // Agrega aquí IDs de staff, admins o bots protegidos si quieres
  ]),
  protectedKeywords: ['admin', 'administrator', 'mod', 'moderator', 'staff', 'support', 'owner', 'hyperion'],
  timeoutMs: 120000,
};

function normalizeText(str = '') {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function isLookalike(candidate, target) {
  const a = normalizeText(candidate);
  const b = normalizeText(target);
  if (!a || !b || a === b) return false;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) {
    return true;
  }
  return false;
}

function checkImpersonation(guild, member) {
  const namesToCheck = [member.user.username, member.displayName].filter(Boolean);

  for (const id of IMPERSONATION_CONFIG.protectedIds) {
    if (id === member.id) continue;
    const targetMember = guild.members.cache.get(id);
    if (!targetMember) continue;
    for (const name of namesToCheck) {
      if (
        isLookalike(name, targetMember.user.username) ||
        isLookalike(name, targetMember.displayName)
      ) {
        return `similar_a_protegido:${targetMember.user.username}`;
      }
    }
  }

  for (const name of namesToCheck) {
    const clean = normalizeText(name);
    for (const kw of IMPERSONATION_CONFIG.protectedKeywords) {
      if (clean.includes(kw) && clean !== kw) {
        return `palabra_staff:${kw}`;
      }
    }
  }

  return null;
}

function registerAntiImpersonation(client) {
  client.on(Events.GuildMemberAdd, async (member) => {
    if (!IMPERSONATION_CONFIG.enabled) return;
    if (member.user.bot) return;
    if (isWhitelisted(member.guild.id, member.id, member.guild.ownerId)) return;

    const reason = checkImpersonation(member.guild, member);
    if (!reason) return;

    if (member.moderatable) {
      await member.timeout(
        IMPERSONATION_CONFIG.timeoutMs,
        `[Hyperion Guard] Anti-Impersonation (${reason})`
      ).catch(() => null);
    }
  });
}

module.exports = { registerAntiImpersonation };