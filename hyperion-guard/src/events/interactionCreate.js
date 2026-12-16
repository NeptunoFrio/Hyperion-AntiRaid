const { Events, MessageFlags } = require('discord.js');
const moduleCommand = require('../commands/module');
const guardCommand = require('../commands/guard');

const commands = new Map([
  [moduleCommand.data.name, moduleCommand],
  [guardCommand.data.name, guardCommand],
]);

function registerInteractionCreate(client) {
  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    const command = commands.get(interaction.commandName);
    if (!command) return;

    try {
      await command.execute(interaction);
    } catch (error) {
      console.error(`[Hyperion Guard] Error en /${interaction.commandName}:`, error);
      const replyPayload = {
        content: 'Ocurrió un error al ejecutar este comando.',
        flags: MessageFlags.Ephemeral,
      };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(replyPayload).catch(() => null);
      } else {
        await interaction.reply(replyPayload).catch(() => null);
      }
    }
  });
}

module.exports = { registerInteractionCreate, commands };