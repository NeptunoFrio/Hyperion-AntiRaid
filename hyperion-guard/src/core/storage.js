const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '../../data.json');

function loadData() {
  if (!fs.existsSync(DATA_PATH)) {
    const initial = { modules: {}, whitelists: {}, logChannels: {} };
    fs.writeFileSync(DATA_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(DATA_PATH, 'utf-8'));
}

function saveData(data) {
  fs.writeFileSync(DATA_PATH, JSON.stringify(data, null, 2));
}

module.exports = { loadData, saveData };