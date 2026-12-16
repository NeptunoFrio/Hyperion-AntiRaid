import 'dotenv/config';
import {
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  Guild,
  PermissionFlagsBits,
  REST,
  Routes,
  TextChannel,
} from 'discord.js';
import { SecurityCore } from './core/securityCore';
import { BackupEngine } from './core/backupEngine';
import { StateStore } from './core/stateStore';
import { QuarantineEngine } from './core/quarantineEngine';
import { LockdownScheduler } from './core/lockdownScheduler';
import { PolicyProfiles } from './core/policyProfiles';
import { TelemetryMonitor } from './core/telemetryMonitor';
import { redactSecrets } from './core/auditEngine';
import { AntiRaidDetector } from './detectors/antiRaidDetector';
import { AntiNukeDetector } from './detectors/antiNukeDetector';
import { AntiSpamDetector } from './detectors/antiSpamDetector';
import { AntiPhishingDetector } from './detectors/antiPhishingDetector';
import { AntiImpersonationDetector } from './detectors/antiImpersonationDetector';
import { WebhookMultimediaDetector } from './detectors/webhookMultimediaDetector';
import { InvitePermissionDetector } from './detectors/invitePermissionDetector';
import { AccountGuardDetector } from './detectors/accountGuardDetector';
import { ChannelGuardDetector } from './detectors/channelGuardDetector';
import { RoleGuardDetector } from './detectors/roleGuardDetector';
import { MemberGuardDetector } from './detectors/memberGuardDetector';
import { TokenSecretScannerDetector } from './detectors/tokenSecretScannerDetector';
import { buildSecurityCommand, handleSecurityCommand } from './commands/security';
import { buildGuardOpsCommand, handleGuardOpsCommand } from './commands/guardOps';

const token = process.env.DISCORD_TOKEN?.trim();
if (!token) {
  console.error('[Hyperion Guard] Falta DISCORD_TOKEN en el entorno.');
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildInvites,
  ],
});

const stateStore = new StateStore();
const securityCore = new SecurityCore(client);
const backupEngine = new BackupEngine();
const quarantineEngine = new QuarantineEngine(stateStore);
const lockdownScheduler = new LockdownScheduler(stateStore);
const policyProfiles = new PolicyProfiles(securityCore);
const telemetryMonitor = new TelemetryMonitor();

const detectors = [
  new AntiRaidDetector(securityCore),
  new AntiNukeDetector(securityCore),
  new AntiSpamDetector(securityCore),
  new AntiPhishingDetector(securityCore),
  new AntiImpersonationDetector(securityCore),
  new WebhookMultimediaDetector(securityCore),
  new InvitePermissionDetector(securityCore),
  new AccountGuardDetector(securityCore),
  new ChannelGuardDetector(securityCore),
  new RoleGuardDetector(securityCore),
  new MemberGuardDetector(securityCore),
  new TokenSecretScannerDetector(securityCore),
];

for (const detector of detectors) {
  detector.register(client);
}

function findFirstWritableChannel(guild: Guild): TextChannel | null {
  const me = guild.members.me;
  if (!me) return null;

  const canSend = (channel: TextChannel): boolean => {
    const perms = channel.permissionsFor(me);
    return Boolean(
      perms?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
      ])
    );
  };

  if (
    guild.systemChannel &&
    guild.systemChannel.type === ChannelType.GuildText &&
    canSend(guild.systemChannel)
  ) {
    return guild.systemChannel;
  }

  const textChannels = guild.channels.cache
    .filter((ch): ch is TextChannel => ch.type === ChannelType.GuildText)
    .sort((a, b) => a.rawPosition - b.rawPosition);

  for (const channel of textChannels.values()) {
    if (canSend(channel)) {
      return channel;
    }
  }

  return null;
}

client.on(Events.GuildCreate, async (guild: Guild) => {
  try {
    const targetChannel = findFirstWritableChannel(guild);
    if (!targetChannel) return;

    const welcomeEmbed = new EmbedBuilder()
      .setColor(0x2b2d31)
      .setTitle('Gracias por invitar a Hyperion Guard')
      .setDescription(
        [
          `Hola **${guild.name}**, muchas gracias por confiar en **Hyperion Guard** para proteger su comunidad.`,
          '',
          'La protección base ya está activa en segundo plano. Si quieren terminar de ajustarlo a su gusto, pueden empezar con estos comandos:',
          '• `/security log-channel` — Elige el canal donde llegarán las alertas y registros.',
          '• `/security backup-create` — Guarda una copia de seguridad de los roles y canales actuales.',
          '• `/guard-ops profile` — Cambia el nivel de protección (`relaxed`, `balanced`, `strict` o `raid_mode`).',
          '',
          '*Consejo: asegúrense de colocar el rol del bot por encima de los roles que deba moderar.*',
        ].join('\n')
      );

    await targetChannel.send({ embeds: [welcomeEmbed] }).catch(() => null);
  } catch (err) {
    telemetryMonitor.recordError();
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Hyperion Guard] Error al enviar mensaje de bienvenida:', redactSecrets(message));
  }
});

client.once(Events.ClientReady, async (readyClient) => {
  try {
    const rest = new REST({ version: '10' }).setToken(token);
    const commands = [
      buildSecurityCommand().toJSON(),
      buildGuardOpsCommand().toJSON(),
    ];
    await rest.put(Routes.applicationCommands(readyClient.application.id), {
      body: commands,
    });
    console.log(`[Hyperion Guard] Conectado como ${readyClient.user.tag} y comandos registrados.`);
  } catch (err) {
    telemetryMonitor.recordError();
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Hyperion Guard] Error al registrar comandos:', redactSecrets(message));
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  try {
    if (interaction.commandName === 'security') {
      await handleSecurityCommand(interaction, securityCore, backupEngine);
    } else if (interaction.commandName === 'guard-ops') {
      await handleGuardOpsCommand(interaction, {
        securityCore,
        quarantineEngine,
        lockdownScheduler,
        policyProfiles,
        telemetryMonitor,
      });
    }
  } catch (err) {
    telemetryMonitor.recordError();
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Hyperion Guard] Error en interacción:', redactSecrets(message));

    if (!interaction.replied && !interaction.deferred) {
      await interaction
        .reply({
          content: 'Ocurrió un error interno al ejecutar el comando.',
          ephemeral: true,
        })
        .catch(() => null);
    }
  }
});

process.on('unhandledRejection', (reason) => {
  telemetryMonitor.recordError();
  const text = reason instanceof Error ? reason.stack ?? reason.message : String(reason);
  console.error('[Hyperion Guard] unhandledRejection:', redactSecrets(text));
});

process.on('uncaughtException', (err) => {
  telemetryMonitor.recordError();
  console.error('[Hyperion Guard] uncaughtException:', redactSecrets(err.stack ?? err.message));
});

const shutdown = async (signal: string) => {
  console.log(`[Hyperion Guard] Señal ${signal} recibida, cerrando conexión de forma limpia...`);
  client.destroy();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

client.login(token).catch((err) => {
  telemetryMonitor.recordError();
  const message = err instanceof Error ? err.message : String(err);
  console.error('[Hyperion Guard] Fallo al iniciar sesión:', redactSecrets(message));
  process.exit(1);
});