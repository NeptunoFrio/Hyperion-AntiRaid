const { AuditLogEvent, Events } = require('discord.js');
const { isWhitelisted, recordAndCheck } = require('../core/tracker');
const { executePunishment } = require('../core/punish');

const WEBHOOK_CONFIG = {
  enabled: true,
  windowMs: 10000,
  maxCreates: 2,
  maxDeletes: 2,
  punishment: 'REMOVE_ROLES',
};

async function getWebhookExecutor(guild, auditType) {
  const logs = await guild.fetchAuditLogs({
    type: auditType,
    limit: 1,
  }).catch(() => null);

  if (!logs) return null;
  const entry = logs.entries.first();
  if (!entry || !entry.executor) return null;
  if (entry.executor.id === guild.client.user.id) return null;
  if (Date.now() - entry.createdTimestamp > 5000) return null;

  return entry.executor;
}

function registerAntiWebhook(client) {
  client.on(Events.WebhooksUpdate, async (channel) => {
    if (!WEBHOOK_CONFIG.enabled || !channel?.guild) return;
    const guild = channel.guild;

    const executor = await getWebhookExecutor(guild, AuditLogEvent.WebhookCreate);
    if (!executor || executor.bot) return;
    if (isWhitelisted(guild.id, executor.id, guild.ownerId)) return;

    const exceeded = recordAndCheck(
      guild.id,
      executor.id,
      'webhookCreate',
      WEBHOOK_CONFIG.maxCreates,
      WEBHOOK_CONFIG.windowMs
    );

    if (exceeded) {
      const hooks = await channel.fetchWebhooks().catch(() => null);
      if (hooks) {
        for (const [, hook] of hooks) {
          if (hook.owner?.id === executor.id) {
            await hook.delete('[Hyperion Guard] Anti-Webhook').catch(() => null);
          }
        }
      }

      await executePunishment(
        guild,
        executor.id,
        'antiWebhook',
        WEBHOOK_CONFIG.punishment
      );
    }
  });
}

module.exports = { registerAntiWebhook };