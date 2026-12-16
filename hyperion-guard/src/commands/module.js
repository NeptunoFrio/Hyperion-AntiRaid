const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ContainerBuilder,
  TextDisplayBuilder,
} = require('discord.js');
const {
  isModuleEnabled,
  setModuleEnabled,
  toggleModule,
  getAllModules,
} = require('../core/moduleState');

const MODULE_CHOICES = [
  { name: 'Anti-Join Raid', value: 'antiJoinRaid' },
  { name: 'Anti-Spam', value: 'antiSpam' },
  { name: 'Anti-Invite', value: 'antiInvite' },
  { name: 'Anti-Phishing', value: 'antiPhishing' },
  { name: 'Anti-Impersonation', value: 'antiImpersonation' },
  { name: 'Anti-Webhook', value: 'antiWebhook' },
  { name: 'Account Guard', value: 'accountGuard' },
  { name: 'Permission Guard', value: 'permissionGuard' },
  { name: 'Channel Guard', value: 'channelGuard' },
  { name: 'Role Guard', value: 'roleGuard' },
  { name: 'Anti-Ban & Kick', value: 'antiBanKick' },
  { name: 'Bot Guard', value: 'botGuard' },
];

const data = new SlashCommandBuilder()
  .setName('module')
  .setDescription('Enciende, apaga o consulta los módulos de seguridad de Hyperion Guard')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addStringOption((option) =>
    option
      .setName('nombre')
      .setDescription('Módulo a gestionar (déjalo vacío para ver el estado de todos)')
      .setRequired(false)
      .addChoices(...MODULE_CHOICES)
  )
  .addBooleanOption((option) =>
    option
      .setName('estado')
      .setDescription('True para encender, False para apagar (si no lo pones, alterna el estado)')
      .setRequired(false)
  );

async function execute(interaction) {
  if (!interaction.guild) {
    return interaction.reply({
      content: 'Este comando solo funciona dentro de un servidor.',
      flags: MessageFlags.Ephemeral,
    });
  }

  if (interaction.user.id !== interaction.guild.ownerId && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return interaction.reply({
      content: 'No tienes permisos suficientes para gestionar módulos.',
      flags: MessageFlags.Ephemeral,
    });
  }

  const moduleName = interaction.options.getString('nombre');
  const desiredState = interaction.options.getBoolean('estado');

  if (!moduleName) {
    const list = getAllModules()
      .map((m) => `• **${m.name}**: ${m.enabled ? 'ENCENDIDO' : 'APAGADO'}`)
      .join('\n');

    const container = new ContainerBuilder()
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent('### Estado de Módulos — Hyperion Guard'),
        new TextDisplayBuilder().setContent(list)
      );

    return interaction.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
  }

  let finalState;
  if (desiredState === null) {
    finalState = toggleModule(moduleName);
  } else {
    setModuleEnabled(moduleName, desiredState);
    finalState = isModuleEnabled(moduleName);
  }

  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent('### Configuración Actualizada'),
      new TextDisplayBuilder().setContent(
        `El módulo **${moduleName}** ahora está **${finalState ? 'ENCENDIDO' : 'APAGADO'}**.`
      )
    );

  return interaction.reply({
    components: [container],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  });
}

module.exports = { data, execute };