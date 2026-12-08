'use strict';
const fs = require('node:fs');
const { findClientLogs } = require('./poe-paths.cjs');
const { LogWatcher } = require('./log-watcher.cjs');
const { ipcMain, dialog } = require('electron');
const { tr } = require('../app/lang.cjs');
const shared = require('../app/shared.cjs');
const overlays = require('../windowing/overlays.cjs');
const layoutWindow = require('../windowing/layout-window.cjs');
const { recordCharacterLevel } = require('../pob/character-progress.cjs');

let watcher;
let autoDetectTimer = null;

// Acts 1-6; atlas, hideout and endgame towns are left out.
function isCampaignArea(id) {
  return /^g[1-6]_/.test(id || '');
}

function resolveLogFile() {
  const manual = shared.config?.log?.file;
  if (manual && fs.existsSync(manual)) return manual;
  const found = findClientLogs();
  return found.length ? found[0].file : null;
}

function createWatcher() {
  watcher = new LogWatcher((ev) => {
    if (ev.type === 'area') {
      shared.game.hasArea = true;
      shared.game.atLogin = false;
      shared.game.campaign = isCampaignArea(ev.areaId);
      shared.game.area = { areaId: ev.areaId, seed: ev.seed || '' };
      layoutWindow.onAreaChanged();
    } else if (ev.type === 'login') {
      shared.game.atLogin = true;
    } else if (ev.type === 'status' && !ev.ok) {
      shared.game.hasArea = false;
    }
    overlays.send(shared.mainWin, 'log:event', ev);
    shared.lastEnvKey = '';
  }, (event) => {
    const level = recordCharacterLevel(event);
    if (level) overlays.send(shared.mainWin, 'pob:character-level', level);
  });
}

function stopWatcher() {
  if (autoDetectTimer) clearInterval(autoDetectTimer);
  watcher?.stop();
}

function startWatcher() {
  watcher.setCharacter(shared.config?.log?.character || '');
  const file = resolveLogFile();
  watcher.start(file);
  if (autoDetectTimer) clearInterval(autoDetectTimer);
  if (!shared.config?.log?.file) {
    // Automatic mode: if another install's log becomes the most recent one, switch to it.
    autoDetectTimer = setInterval(() => {
      const found = findClientLogs();
      if (found.length && found[0].file !== watcher.file) watcher.start(found[0].file);
    }, 15000);
  }
}

function registerLogIpc() {
  ipcMain.handle('log:status', () => ({ file: watcher.file }));
  ipcMain.handle('log:restart', () => {
    startWatcher();
    return { file: watcher.file };
  });
  ipcMain.handle('log:candidates', () => findClientLogs());
  ipcMain.handle('log:pick', async () => {
    const res = await dialog.showOpenDialog(shared.mainWin, {
      title: tr('Selecione o Client.txt do Path of Exile 2', 'Select the Path of Exile 2 Client.txt'),
      filters: [{ name: tr('Log do PoE', 'PoE log'), extensions: ['txt'] }],
      properties: ['openFile'],
    });
    return res.canceled ? null : res.filePaths[0];
  });
}

Object.assign(exports, { createWatcher, stopWatcher, startWatcher, registerLogIpc });
