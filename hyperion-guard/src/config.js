require('dotenv').config();

module.exports = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.CLIENT_ID,
  defaults: {
    enabled: true,
    windowMs: 10000,
    limits: {
      channelDelete: 2,
      channelCreate: 3,
      roleDelete: 2,
      roleCreate: 3,
      memberBan: 2,
      memberKick: 3,
      webhookCreate: 2,
    },
    punishment: 'STRIP_ROLES',
  },
};