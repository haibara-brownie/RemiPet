'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Do not add a flag to config.json. Pre-connection profiles without an agents
// map used to default to two visible pets, even if the only key was a flag.
function needsWelcome(data) {
  try {
    fs.lstatSync(path.join(data, 'config.json'));
    return false; // Never migrate or replace an existing profile here.
  } catch (err) {
    if (err.code !== 'ENOENT') return false;
  }
  try {
    return JSON.parse(fs.readFileSync(path.join(data, 'welcome.json'), 'utf8')).shown !== true;
  } catch {
    return true;
  }
}

function markShown(data) {
  const file = path.join(data, 'welcome.json');
  const tmp = file + '.' + process.pid + '.tmp';
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(tmp, '{"shown":true}\n', { mode: 0o600, flag: 'wx' });
  try {
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function interactive(app, argv = process.argv, platform = process.platform) {
  const quiet = /^(?:--|\/)(?:background|hidden|silent|quiet|login|login-item|open-at-login|launch-at-login|auto-?start|start-minimized|minimized|smoke|squirrel-[\w-]+)(?:=|$)/i;
  if (argv.slice(1).some(arg => quiet.test(arg))) return false;
  if (platform !== 'darwin') return true;
  try {
    const flags = app.getLoginItemSettings();
    return !flags.wasOpenedAtLogin && !flags.wasOpenedAsHidden && !flags.restoreState;
  } catch {
    return false;
  }
}

// Loading, first paint and a native show can arrive in different orders.
// Only a visible, initialized panel may acknowledge onboarding.
function present(panel, welcome, complete, failed) {
  let painted = false, prepared = false, requested = false, finished = false;
  function visible() {
    if (finished || !requested || panel.isDestroyed() || !panel.isVisible() || panel.isMinimized()) return;
    finished = true;
    if (welcome) complete();
  }
  function show() {
    if (requested || !painted || !prepared || panel.isDestroyed()) return;
    requested = true;
    try {
      panel.show();
      visible();
    } catch {
      failed();
    }
  }
  panel.once('ready-to-show', () => { painted = true; show(); });
  panel.on('show', visible);
  return () => { prepared = true; show(); };
}

module.exports = { needsWelcome, markShown, interactive, present };
