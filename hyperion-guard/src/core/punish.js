const {
  MessageFlags,
  ContainerBuilder,
  TextDisplayBuilder,
} = require('discord.js');
const { loadData } = require('./storage');
const { clearUserHistory } = require('./tracker');

async function sendSecurityLog(guild, title, details) {
  const db = loadData();
  const channelId = db.logChannels?.[guild.id];
  if (!channelId) return;

  const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return;

  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(`### ${title}`),
    new TextDisplayBuilder().setContent(details)
  );

  await channel.send({
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  }).catch(() => null);
}

async function removeDangerousRoles(member, botMember) {
  const removableRoles = member.roles.cache.filter(
    (role) => role.id !== member.guild.id && !role.managed && role.position < botMember.roles.highest.position
  );
  if (removableRoles.size > 0) {
    await member.roles.remove(removableRoles, '[Hyperion Guard] Remoción de roles por actividad sospechosa').catch(() => null);
  }
}

async function executePunishment(guild, targetId, moduleName, punishmentType = 'REMOVE_ROLES') {
  if (!guild || !targetId) return false;

  const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
  const member = await guild.members.fetch(targetId).catch(() => null);
  let applied = false;

  if (member && botMember) {
    const isHigherOrEqual = member.roles.highest.position >= botMember.roles.highest.position;

    if (!isHigherOrEqual) {
      if (punishmentType === 'BAN' && member.bannable) {
        await member.ban({ reason: `[Hyperion Guard] ${moduleName}` }).catch(() => null);
        applied = true;
      } else if (punishmentType === 'KICK' && member.kickable) {
        await member.kick(`[Hyperion Guard] ${moduleName}`).catch(() => null);
        applied = true;
      } else if (punishmentType === 'TIMEOUT' && member.moderatable) {
        await member.timeout(1000 * 60 * 10, `[Hyperion Guard] ${moduleName}`).catch(() => null);
        applied = true;
      } else {
        await removeDangerousRoles(member, botMember);
        applied = true;
      }
    }
  }

  clearUserHistory(guild.id, targetId);

  const statusText = applied ? punishmentType : 'SIN_ACCION_POR_JERARQUIA_O_AUSENCIA';
  const summary = [
    `**Módulo:** \`${moduleName}\``,
    `**Usuario ID:** \`${targetId}\``,
    `**Sanción aplicada:** \`${statusText}\``,
  ].join('\n');

  await sendSecurityLog(guild, 'Alerta de Seguridad — Hyperion Guard', summary);
  return applied;
}

module.exports = {
  executePunishment,
  sendSecurityLog,
};