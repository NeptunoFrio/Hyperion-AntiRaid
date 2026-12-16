import {
  ChatInputCommandInteraction,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { SecurityCore } from '../core/securityCore';
import { QuarantineEngine } from '../core/quarantineEngine';
import { LockdownMode, LockdownScheduler } from '../core/lockdownScheduler';
import { PolicyProfiles, SecurityProfileName } from '../core/policyProfiles';
import { TelemetryMonitor } from '../core/telemetryMonitor';

export function buildGuardOpsCommand() {
  return new SlashCommandBuilder()
    .setName('guard-ops')
    .setDescription('Operaciones avanzadas de cuarentena, perfiles, bloqueo y telemetría')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName('quarantine-add')
        .setDescription('Aísla a un usuario en cuarentena')
        .addUserOption((opt) =>
          opt.setName('usuario').setDescription('Usuario a aislar').setRequired(true)
        )
        .addStringOption((opt) =>
          opt.setName('motivo').setDescription('Motivo de cuarentena').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('quarantine-release')
        .setDescription('Libera a un usuario de cuarentena y restaura roles')
        .addStringOption((opt) =>
          opt.setName('user_id').setDescription('ID del usuario').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('profile')
        .setDescription('Aplica un perfil de seguridad al servidor')
        .addStringOption((opt) =>
          opt
            .setName('nombre')
            .setDescription('Perfil a aplicar')
            .setRequired(true)
            .addChoices(
              { name: 'relaxed', value: 'relaxed' },
              { name: 'balanced', value: 'balanced' },
              { name: 'strict', value: 'strict' },
              { name: 'raid_mode', value: 'raid_mode' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('schedule-lockdown')
        .setDescription('Activa bloqueo programado con duración opcional')
        .addStringOption((opt) =>
          opt
            .setName('modo')
            .setDescription('Modo de bloqueo')
            .setRequired(true)
            .addChoices(
              { name: 'READ_ONLY', value: 'READ_ONLY' },
              { name: 'INVITES_BLOCKED', value: 'INVITES_BLOCKED' },
              { name: 'LOCKDOWN_FULL', value: 'LOCKDOWN_FULL' }
            )
        )
        .addStringOption((opt) =>
          opt.setName('motivo').setDescription('Motivo del bloqueo').setRequired(true)
        )
        .addIntegerOption((opt) =>
          opt
            .setName('minutos')
            .setDescription('Duración en minutos (opcional)')
            .setMinValue(1)
            .setMaxValue(1440)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('stop-lockdown').setDescription('Desactiva el bloqueo programado')
    )
    .addSubcommand((sub) =>
      sub.setName('telemetry').setDescription('Muestra métricas de salud y rendimiento del bot')
    );
}

export async function handleGuardOpsCommand(
  interaction: ChatInputCommandInteraction,
  deps: {
    securityCore: SecurityCore;
    quarantineEngine: QuarantineEngine;
    lockdownScheduler: LockdownScheduler;
    policyProfiles: PolicyProfiles;
    telemetryMonitor: TelemetryMonitor;
  }
): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({ content: 'Este comando solo funciona en servidores.', ephemeral: true });
    return;
  }

  const sub = interaction.options.getSubcommand();
  const guild = interaction.guild;

  if (sub === 'quarantine-add') {
    const user = interaction.options.getUser('usuario', true);
    const reason = interaction.options.getString('motivo', true);
    const rec = await deps.quarantineEngine.quarantineMember(guild, user.id, reason);
    await interaction.reply({
      content: rec
        ? `Usuario <@${user.id}> puesto en cuarentena (${rec.roleIds.length} roles resguardados).`
        : 'No pude poner en cuarentena al usuario (revisa permisos o jerarquía de roles).',
      ephemeral: true,
    });
    return;
  }

  if (sub === 'quarantine-release') {
    const userId = interaction.options.getString('user_id', true).trim();
    const ok = await deps.quarantineEngine.releaseMember(guild, userId);
    await interaction.reply({
      content: ok
        ? `Usuario \`${userId}\` liberado de cuarentena.`
        : `No se pudo liberar o no había registro activo para \`${userId}\`.`,
      ephemeral: true,
    });
    return;
  }

  if (sub === 'profile') {
    const name = interaction.options.getString('nombre', true) as SecurityProfileName;
    deps.policyProfiles.applyProfile(guild.id, name);
    await interaction.reply({
      content: `Perfil de seguridad \`${name}\` aplicado al servidor.`,
      ephemeral: true,
    });
    return;
  }

  if (sub === 'schedule-lockdown') {
    const mode = interaction.options.getString('modo', true) as Exclude<LockdownMode, 'NONE'>;
    const reason = interaction.options.getString('motivo', true);
    const minutes = interaction.options.getInteger('minutos') ?? undefined;
    const ok = await deps.lockdownScheduler.activate(guild, mode, {
      reason,
      activatedBy: interaction.user.id,
      durationMinutes: minutes,
    });
    await interaction.reply({
      content: ok
        ? `Modo \`${mode}\` activado${minutes ? ` por ${minutes} minutos` : ''}.`
        : 'No se pudo activar el bloqueo; revisa el permiso ManageRoles del bot.',
      ephemeral: true,
    });
    return;
  }

  if (sub === 'stop-lockdown') {
    const ok = await deps.lockdownScheduler.deactivate(guild);
    await interaction.reply({
      content: ok ? 'Bloqueo desactivado.' : 'No se pudo desactivar el bloqueo.',
      ephemeral: true,
    });
    return;
  }

  if (sub === 'telemetry') {
    const snap = deps.telemetryMonitor.getSnapshot();
    const uptimeMin = Math.floor(snap.uptimeSeconds / 60);
    await interaction.reply({
      content: [
        `**Uptime:** ${uptimeMin}m (${snap.uptimeSeconds}s)`,
        `**Señales procesadas:** ${snap.signalsProcessed}`,
        `**Acciones ejecutadas:** ${snap.actionsExecuted}`,
        `**Errores registrados:** ${snap.errorsCount}`,
        `**Memoria RSS:** ${snap.rssMb} MB | **Heap:** ${snap.heapUsedMb} MB`,
      ].join('\n'),
      ephemeral: true,
    });
  }
}