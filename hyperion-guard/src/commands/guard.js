const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ChannelType,
  ContainerBuilder,
  TextDisplayBuilder,
} = require('discord.js');
const { loadData, saveData } = require('../core/storage');

const data = new SlashCommandBuilder()
  .setName('guard')
  .setDescription('Configuración general de Hyperion Guard')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) =>
    sub
      .setName('whitelist')
      .setDescription('Agrega o quita a un usuario/bot de la whitelist (mismo comando alterna)')
      .addUserOption((opt) =>
        opt.setName('usuario').setDescription('Usuario o bot').setRequired(true)
      )
  )
  .addSubcommand((sub) =>
    sub
      .setName('logs')
      .setDescription('Define el canal de registros de seguridad')
      .addChannelOption((opt) =>
        opt
          .setName('canal')
          .setDescription('Canal de texto para logs')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)
      )
  );

async function execute(interaction) {
  if (interaction.user.id !== interaction.guild.ownerId && !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return interaction.reply({
      content: 'Solo administradores o el dueño del servidor pueden usar esto.',
      flags: MessageFlags.Ephemeral,
    });
  }

  const sub = interaction.options.getSubcommand();
  const db = loadData();
  const guildId = interaction.guild.id;

  if (sub === 'whitelist') {
    const target = interaction.options.getUser('usuario');
    if (!db.whitelists[guildId]) db.whitelists[guildId] = [];

    const index = db.whitelists[guildId].indexOf(target.id);
    let actionText;

    if (index === -1) {
      db.whitelists[guildId].push(target.id);
      actionText = `**${target.tag}** fue **AGREGADO** a la whitelist.`;
    } else {
      db.whitelists[guildId].splice(index, 1);
      actionText = `**${target.tag}** fue **REMOVIDO** de la whitelist.`;
    }

    saveData(db);

    const container = new ContainerBuilder().addTextDisplayComponents(
      new TextDisplayBuilder().setContent('### Whitelist Actualizada'),
      new TextDisplayBuilder().setContent(actionText)
    );

    return interaction.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
  }

  if (sub === 'logs') {
    const channel = interaction.options.getChannel('canal');
    db.logChannels[guildId] = channel.id;
    saveData(db);

    const container = new ContainerBuilder().addTextDisplayComponents(
      new TextDisplayBuilder().setContent('### Canal de Logs Configurado'),
      new TextDisplayBuilder().setContent(`Las alertas de seguridad ahora se enviarán a ${channel}.`)
    );

    return interaction.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
  }
}

module.exports = { data, execute };