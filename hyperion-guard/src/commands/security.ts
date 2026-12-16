import {
  ChannelType,
  ChatInputCommandInteraction,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { SecurityCore } from '../core/securityCore';
import { BackupEngine } from '../core/backupEngine';
import { ThreatCategory } from '../core/types';

const VALID_CATEGORIES: ThreatCategory[] = [
  'ANTI_RAID',
  'ANTI_NUKE',
  'ANTI_SPAM',
  'ANTI_PHISHING',
  'ANTI_IMPERSONATION',
  'PERMISSIONS',
  'ACCOUNT_GUARD',
  'WEBHOOK_GUARD',
  'INVITE_GUARD',
  'CHANNEL_GUARD',
  'ROLE_GUARD',
  'MEMBER_GUARD',
  'MULTIMEDIA_GUARD',
];

export function buildSecurityCommand() {
  return new SlashCommandBuilder()
    .setName('security')
    .setDescription('Control avanzado de Hyperion Guard')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName('toggle')
        .setDescription('Activa o desactiva un sistema de seguridad')
        .addStringOption((opt) =>
          opt
            .setName('categoria')
            .setDescription('Categoría del sistema')
            .setRequired(true)
            .addChoices(...VALID_CATEGORIES.map((c) => ({ name: c, value: c })))
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('log-channel')
        .setDescription('Define el canal de registros de seguridad')
        .addChannelOption((opt) =>
          opt
            .setName('canal')
            .setDescription('Canal de texto para alertas')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('lockdown')
        .setDescription('Activa o desactiva el modo de emergencia en el servidor')
        .addBooleanOption((opt) =>
          opt
            .setName('activar')
            .setDescription('true para activar, false para desactivar')
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('trust-add')
        .setDescription('Agrega un usuario o rol a la lista de confianza')
        .addStringOption((opt) =>
          opt
            .setName('id')
            .setDescription('ID del usuario o rol')
            .setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName('tipo')
            .setDescription('Tipo de entidad')
            .setRequired(true)
            .addChoices(
              { name: 'USER', value: 'USER' },
              { name: 'ROLE', value: 'ROLE' },
              { name: 'BOT', value: 'BOT' }
            )
        )
        .addIntegerOption((opt) =>
          opt
            .setName('minutos')
            .setDescription('Duración en minutos (opcional; vacío = permanente)')
            .setMinValue(1)
            .setMaxValue(10080)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('trust-remove')
        .setDescription('Elimina una ID de la lista de confianza')
        .addStringOption((opt) =>
          opt
            .setName('id')
            .setDescription('ID a remover')
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('backup-create')
        .setDescription('Crea un respaldo de roles, canales y permisos')
    )
    .addSubcommand((sub) =>
      sub
        .setName('backup-restore')
        .setDescription('Restaura un respaldo específico')
        .addStringOption((opt) =>
          opt
            .setName('backup_id')
            .setDescription('ID del backup a restaurar')
            .setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('incidents')
        .setDescription('Muestra los últimos incidentes registrados')
        .addIntegerOption((opt) =>
          opt
            .setName('limite')
            .setDescription('Cantidad de incidentes (1-10)')
            .setMinValue(1)
            .setMaxValue(10)
        )
    );
}

export async function handleSecurityCommand(
  interaction: ChatInputCommandInteraction,
  securityCore: SecurityCore,
  backupEngine: BackupEngine
): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'Este comando solo funciona en servidores.', ephemeral: true });
    return;
  }

  const sub = interaction.options.getSubcommand();
  const guild = interaction.guild;

  if (sub === 'toggle') {
    const category = interaction.options.getString('categoria', true) as ThreatCategory;
    const enabled = securityCore.toggleModule(guild.id, category);
    await interaction.reply({
      content: `Módulo \`${category}\` ahora está **${enabled ? 'ACTIVO' : 'DESACTIVADO'}**.`,
      ephemeral: true,
    });
    return;
  }

  if (sub === 'log-channel') {
    const channel = interaction.options.getChannel('canal', true);
    securityCore.auditEngine.setLogChannel(guild.id, channel.id);
    await interaction.reply({
      content: `Canal de registros configurado en <#${channel.id}>.`,
      ephemeral: true,
    });
    return;
  }

  if (sub === 'lockdown') {
    const active = interaction.options.getBoolean('activar', true);
    const botMember = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!botMember) {
      await interaction.reply({ content: 'No pude validar mis permisos en el servidor.', ephemeral: true });
      return;
    }

    const ok = active
      ? await securityCore.responseEngine.enableLockdown(guild, botMember)
      : await securityCore.responseEngine.disableLockdown(guild);

    await interaction.reply({
      content: ok
        ? `Estado de emergencia actualizado: **${active ? 'LOCKDOWN ACTIVO' : 'LOCKDOWN DESACTIVADO'}**.`
        : 'No pude cambiar el estado de lockdown; revisa mis permisos de gestión de roles.',
      ephemeral: true,
    });
    return;
  }

  if (sub === 'trust-add') {
    const id = interaction.options.getString('id', true).trim();
    const tipo = interaction.options.getString('tipo', true) as 'USER' | 'ROLE' | 'BOT';
    const minutes = interaction.options.getInteger('minutos');
    const expiresAt = minutes ? Date.now() + minutes * 60 * 1000 : undefined;

    securityCore.addTrustEntry(guild.id, {
      id,
      type: tipo,
      expiresAt,
      addedBy: interaction.user.id,
    });

    await interaction.reply({
      content: `Agregado \`${id}\` (\`${tipo}\`) a confianza${minutes ? ` por ${minutes} min` : ' de forma permanente'}.`,
      ephemeral: true,
    });
    return;
  }

  if (sub === 'trust-remove') {
    const id = interaction.options.getString('id', true).trim();
    const removed = securityCore.removeTrustEntry(guild.id, id);
    await interaction.reply({
      content: removed ? `Removido \`${id}\` de confianza.` : `No se encontró \`${id}\` en confianza.`,
      ephemeral: true,
    });
    return;
  }

  if (sub === 'backup-create') {
    await interaction.deferReply({ ephemeral: true });
    const snap = await backupEngine.createBackup(guild, interaction.user.id);
    await interaction.editReply({
      content: `Backup creado: \`${snap.id}\` (${snap.roles.length} roles, ${snap.channels.length} canales).`,
    });
    return;
  }

  if (sub === 'backup-restore') {
    await interaction.deferReply({ ephemeral: true });
    const backupId = interaction.options.getString('backup_id', true).trim();
    const report = await backupEngine.restoreBackup(guild, backupId);
    await interaction.editReply({
      content: [
        `Restauración \`${backupId}\` completada:`,
        `• Roles restaurados: **${report.restoredRoles}**`,
        `• Canales restaurados: **${report.restoredChannels}**`,
        `• Permisos aplicados: **${report.restoredPermissions}**`,
        report.skippedItems.length > 0
          ? `• Omitidos/Avisos (${report.skippedItems.length}): ${report.skippedItems.slice(0, 5).join(' | ')}`
          : null,
      ]
        .filter(Boolean)
        .join('\n'),
    });
    return;
  }

  if (sub === 'incidents') {
    const limit = interaction.options.getInteger('limite') ?? 5;
    const list = securityCore.auditEngine.getGuildIncidents(guild.id, limit);
    if (list.length === 0) {
      await interaction.reply({ content: 'No hay incidentes registrados en este servidor.', ephemeral: true });
      return;
    }

    const lines = list.map(
      (inc) =>
        `• \`${inc.id}\` | **${inc.category}** | Riesgo: **${inc.riskScore}/100** | Acción: \`${inc.actionTaken}\` | Actor: ${inc.actorId ? `<@${inc.actorId}>` : 'Sistema'}`
    );

    await interaction.reply({
      content: lines.join('\n'),
      ephemeral: true,
    });
  }
}