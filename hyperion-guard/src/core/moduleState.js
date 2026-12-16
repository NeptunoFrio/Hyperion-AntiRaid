const { loadData, saveData } = require('./storage');

const DEFAULT_MODULES = [
  'antiJoinRaid', 'antiSpam', 'antiInvite', 'antiPhishing',
  'antiImpersonation', 'antiWebhook', 'accountGuard', 'permissionGuard',
  'channelGuard', 'roleGuard', 'antiBanKick', 'botGuard',
];

function isModuleEnabled(name) {
  const data = loadData();
  return data.modules[name] !== undefined ? data.modules[name] : true;
}

function setModuleEnabled(name, state) {
  if (!DEFAULT_MODULES.includes(name)) return false;
  const data = loadData();
  data.modules[name] = Boolean(state);
  saveData(data);
  return true;
}

function toggleModule(name) {
  if (!DEFAULT_MODULES.includes(name)) return null;
  const current = isModuleEnabled(name);
  const next = !current;
  setModuleEnabled(name, next);
  return next;
}

function getAllModules() {
  return DEFAULT_MODULES.map((name) => ({
    name,
    enabled: isModuleEnabled(name),
  }));
}

module.exports = {
  isModuleEnabled,
  setModuleEnabled,
  toggleModule,
  getAllModules,
};