'use strict';
const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { guideTradeQuery } = require('./guide-trade-query.cjs');
const { readGuideInBrowser } = require('./mobalytics-browser.cjs');
const { exportMobalyticsVariant, pobShareCode } = require('./mobalytics-pob.cjs');
const { createMobalyticsComparisonCache } = require('./mobalytics-comparison.cjs');
const { pobBinLaunchUri, publishPobCode } = require('./pob-import.cjs');
const { savedPobProfiles, activeCharacterProfile } = require('./pob-profiles.cjs');
const { activeCharacterLevel, characterLevel, buildXmlAtLevel } = require('./character-progress.cjs');
const { overlayBuildData } = require('./pob-overlay-tree.cjs');
const { PobWorker } = require('./pob-worker.cjs');
const { parseBuildData, isPobXml } = require('./pob-build-data.cjs');
const pob2Data = require('./pob2-data.cjs');
const shared = require('../app/shared.cjs');
const { tr } = require('../app/lang.cjs');
const { dlog } = require('../app/debug-log.cjs');
const { foregroundInfo } = require('../app/win32.cjs');
const itemWindow = require('../windowing/item-window.cjs');
const mainWindow = require('../windowing/main-window.cjs');
const overlays = require('../windowing/overlays.cjs');
let guideWorker;
let comparisonCache;

function initPobWorker() {
  shared.pobWorker = new PobWorker(app.getPath('userData'), dlog, (st) => {
    overlays.send(shared.mainWin, 'pob:status', st);
  }, (buildPath) => activeCharacterLevel(shared.config?.pob, buildPath));
  return shared.pobWorker;
}

async function shutdownPobWorker() {
  await Promise.all([shared.pobWorker?.shutdown(), guideWorker?.shutdown()]);
  guideWorker = undefined;
  await comparisonCache?.clear();
  comparisonCache = undefined;
}

const TRADE_SEARCH_URL = /^https:\/\/(www\.|br\.)?pathofexile\.com\/trade2\/search\//i;

const asObj = (o) => (o && typeof o === 'object' ? o : {});

/** Divine Orb price of each currency, to compare listings priced in different currencies. */
async function currencyRates(league) {
  try {
    const n = await shared.trade.ninja(String(league || ''), 'Currency');
    const rates = { divine: 1 };
    for (const [id, entry] of Object.entries(n?.lines || {})) {
      if (typeof entry?.value === 'number' && entry.value > 0) rates[id] = entry.value;
    }
    return rates;
  } catch {
    return { divine: 1 };
  }
}

function progressSender(e) {
  const win = BrowserWindow.fromWebContents(e.sender) || shared.mainWin;
  return (p) => {
    if (!e.sender.isDestroyed()) overlays.send(win, 'pob-trader:progress', p);
  };
}

async function searchAndEvaluate(o, gen, emit) {
  // A pasted link keeps its own league; the PoB2 search uses the league picked on the screen.
  const league = String(gen.league || o.league || 'Standard');
  emit({ stage: 'searching' });
  const found = await shared.trade.searchUpgradesPaginated({
    league,
    postBody: gen.postBody,
    anonymousPostBody: gen.anonymousPostBody,
    isWeapon: gen.isWeapon,
    fetchPages: Number(o.fetchPages) || 10,
    adjustWeight: gen.adjustWeight,
    onProgress: emit,
  });
  const rates = await currencyRates(league);
  emit({ stage: 'evaluating', count: found.items.length });
  const evalRes = await shared.pobWorker.traderEvaluateResults({
    ...o,
    slotName: gen.slotName || o.slotName || 'Weapon 1',
    listings: found.items,
    lastQuery: found.finalQuery,
    league,
    isAnonymous: found.usedAnonymousFallback,
    currencyRates: rates,
  });
  if (!evalRes.ok) return evalRes;
  return {
    ok: true,
    data: {
      guideTarget: o.guideTarget,
      slotName: gen.slotName || o.slotName,
      queryId: found.queryId,
      total: found.total,
      fetchedCount: found.fetchedCount,
      league,
      fullTradeUrl: gen.fullTradeUrl || '',
      usedAnonymousFallback: !!found.usedAnonymousFallback,
      sessionExpired: !!found.sessionExpired,
      authenticated: !!found.authenticated,
      isWeapon: !!gen.isWeapon,
      minWeight: gen.minWeight ?? 0,
      currentStatDiff: gen.currentStatDiff ?? 0,
      fullFilterCount: gen.fullFilterCount ?? 0,
      anonFilterCount: gen.anonFilterCount ?? 0,
      modWeights: gen.modWeights || [],
      equippedLabel: evalRes.data.equipped_label || '',
      evaluatedCount: evalRes.data.evaluated_count || 0,
      filteredOutCount: evalRes.data.filtered_out_count || 0,
      items: evalRes.data.items || [],
      currencyRates: rates,
    },
  };
}

function decodeLeague(raw) {
  try {
    return decodeURIComponent(String(raw || ''));
  } catch {
    return String(raw || '');
  }
}

function traderFailure(err, what) {
  dlog(`upgrade: ${what} falhou`, { msg: err?.message, status: err?.status, retry: err?.retry });
  return { ok: false, error: String(err?.message || err), code: 'TRADER_ERROR', retry: err?.retry || 0 };
}

function openFromItem(text) {
  itemWindow.hideItem();
  if (!shared.mainWin || shared.mainWin.isDestroyed()) mainWindow.createMainWindow();
  const win = shared.mainWin;
  if (!win || win.isDestroyed()) return;
  if (foregroundInfo().poeFocused) mainWindow.showMainOverGame();
  else mainWindow.showMain();
  const payload = { raw: String(text ?? ''), at: Date.now() };
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => overlays.send(win, 'pob-trader:open-from-item', payload));
  else overlays.send(win, 'pob-trader:open-from-item', payload);
}

function registerTraderIpc() {
  ipcMain.on('pob-trader:open-from-item', (_e, text) => openFromItem(text));
  ipcMain.handle('pob-trader:meta', (_e, opts) => shared.pobWorker.traderGetMeta(asObj(opts)));
  ipcMain.handle('pob-trader:detect-slot', (_e, opts) => shared.pobWorker.traderDetectSlot(asObj(opts)));
  ipcMain.handle('pob-trader:slot-mods', (_e, opts) => shared.pobWorker.traderListSlotMods(asObj(opts)));

  ipcMain.handle('pob-trader:search-upgrades', async (e, opts) => {
    const o = asObj(opts);
    const emit = progressSender(e);
    try {
      if (o.guideTarget) {
        const body = guideTradeQuery(o);
        if (!body) return { ok: false, code: 'INVALID_TARGET', error: tr('Item do guia inválido.', 'Invalid guide item.') };
        const league = encodeURIComponent(String(o.league || 'Standard'));
        const query = encodeURIComponent(JSON.stringify(body));
        return await searchAndEvaluate(
          { ...o, baselineItemRaw: undefined },
          {
            postBody: body,
            anonymousPostBody: body,
            adjustWeight: false,
            fullTradeUrl: `https://www.pathofexile.com/trade2/search/poe2/${league}?q=${query}`,
          },
          emit,
        );
      }
      emit({ stage: 'weights' });
      const genRes = await shared.pobWorker.traderGenerateQuery(o);
      if (!genRes.ok) return genRes;
      const g = genRes.data;
      return await searchAndEvaluate(
        o,
        {
          postBody: g.post_body,
          anonymousPostBody: g.anonymous_post_body,
          isWeapon: !!g.is_weapon,
          adjustWeight: o.adjustWeight !== false,
          slotName: g.slot_name,
          fullTradeUrl: g.full_trade_url,
          minWeight: g.min_weight,
          currentStatDiff: g.current_stat_diff,
          fullFilterCount: g.full_filter_count,
          anonFilterCount: g.anon_filter_count,
          modWeights: g.mod_weights,
        },
        emit,
      );
    } catch (err) {
      return traderFailure(err, 'busca');
    }
  });

  ipcMain.handle('pob-trader:evaluate-url', async (e, opts) => {
    const o = asObj(opts);
    if (!TRADE_SEARCH_URL.test(String(o.url || '').trim())) {
      return { ok: false, error: tr('Link de busca inválido.', 'Invalid search link.'), code: 'INVALID_URL' };
    }
    const emit = progressSender(e);
    try {
      const parsedRes = await shared.pobWorker.traderParseUrl({ buildPath: o.buildPath, pobPath: o.pobPath, url: String(o.url || '') });
      if (!parsedRes.ok) return parsedRes;
      const p = parsedRes.data;
      return await searchAndEvaluate(
        o,
        { league: decodeLeague(p.league), postBody: p.post_body, anonymousPostBody: p.post_body, isWeapon: false, adjustWeight: false, fullTradeUrl: String(o.url || '') },
        emit,
      );
    } catch (err) {
      return traderFailure(err, 'link');
    }
  });
}

const MAX_BUILD_BYTES = 16 * 1024 * 1024;
const publishedBuildLinks = new Map();

async function openPobWithCode(event, name, code, existingUri) {
  try {
    if (!app.getApplicationNameForProtocol('pob2://pobbin/')) return { code, opened: false };
    let uri = existingUri;
    if (!uri) {
      const hash = createHash('sha256').update(code).digest('hex');
      uri = publishedBuildLinks.get(hash);
      if (!uri) {
        const parent = BrowserWindow.fromWebContents(event.sender) || shared.mainWin;
        const choice = await dialog.showMessageBox(parent, {
          type: 'question',
          title: tr('Abrir build no PoB2', 'Open build in PoB2'),
          message: name,
          detail: tr(
            'Para abrir direto, o Guia vai enviar o código desta build ao pobb.in, incluindo os itens, a árvore e as notas salvas. Qualquer pessoa com o link poderá abrir a build.',
            'To open directly, Guia will send this build code to pobb.in, including saved items, passives, and notes. Anyone with the link can open the build.',
          ),
          buttons: [tr('Publicar e abrir', 'Publish and open'), tr('Usar código', 'Use code')],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        });
        if (choice.response !== 0) return { code, opened: false };
        uri = await publishPobCode(code);
        publishedBuildLinks.set(hash, uri);
        if (publishedBuildLinks.size > 32) publishedBuildLinks.delete(publishedBuildLinks.keys().next().value);
      }
    }
    await shell.openExternal(uri);
    return { code, opened: true };
  } catch (error) {
    return { code, opened: false, openError: String(error.message || error) };
  }
}

/** Explicit IDs may read saved guides. Defaults are always character profiles. */
function profileFor(profileId) {
  const pob = shared.config?.pob || {};
  if (profileId) return savedPobProfiles(pob).find((p) => p.id === profileId) ?? null;
  return activeCharacterProfile(pob);
}

/** Only reads the file of a profile the player added, never a path sent by the page. */
async function buildData(profileId) {
  const profile = profileFor(profileId);
  if (!profile) return { ok: false, code: 'NO_BUILD', error: tr('Nenhuma build do Path of Building 2 foi adicionada.', 'No Path of Building 2 build was added.') };
  try {
    const st = await fs.promises.stat(profile.xmlPath);
    if (st.size > MAX_BUILD_BYTES) throw new Error('build file too large');
    const xml = await fs.promises.readFile(profile.xmlPath, 'utf8');
    if (!isPobXml(xml)) return { ok: false, code: 'INVALID_XML', error: tr('O arquivo da build não é do Path of Building 2.', 'The build file is not a Path of Building 2 file.') };
    const data = parseBuildData(xml);
    data.meta.level = characterLevel(profile) ?? data.meta.level;
    return { ok: true, data: { profileId: profile.id, name: profile.name || '', ...data } };
  } catch (err) {
    dlog('build do PoB2: leitura falhou', { code: err?.code || 'erro' });
    return { ok: false, code: 'READ_FAILED', error: tr('Não foi possível ler o arquivo da build.', 'Could not read the build file.') };
  }
}

function pob2Reply(res) {
  if (res.ok || res.code !== 'POB2_MISSING') return res;
  return { ...res, error: tr('Esta função precisa do Path of Building 2 instalado no computador.', 'This feature needs Path of Building 2 installed on this computer.') };
}

function registerPob2Ipc() {
  ipcMain.handle('pob:build-data', (_e, profileId) => buildData(profileId));
  ipcMain.handle('pob:overlay-build-data', async () => {
    try {
      return pob2Reply(await overlayBuildData(shared.config?.pob, buildData));
    } catch (err) {
      dlog('árvore da build alvo: leitura falhou', { code: err?.code || 'erro' });
      return { ok: false, code: 'POB2_READ_FAILED', error: '' };
    }
  });
  ipcMain.handle('pob2:tree', (_e, version) => pob2Reply(pob2Data.treeJson(shared.config?.pob?.pobPath, String(version || ''))));
  ipcMain.handle('pob2:anoints', () => pob2Reply(pob2Data.anointRecipes(shared.config?.pob?.pobPath)));
  ipcMain.handle('pob2:gems', () => pob2Reply(pob2Data.gemsInfo(shared.config?.pob?.pobPath)));
}

function registerPobIpc() {
  ipcMain.handle('pob:status', () => shared.pobWorker?.getStatus() ?? { state: 'idle', running: false, pid: null, pobPath: '', buildPath: '', lastError: '' });
  ipcMain.handle('pob:discover', (_e, savedPath) => shared.pobWorker.discover(String(savedPath || '')));
  ipcMain.handle('pob:validate', (_e, pobPath) => shared.pobWorker.validate(String(pobPath || '')));
  ipcMain.handle('pob:pick-folder', async () => {
    const res = await dialog.showOpenDialog(shared.mainWin, {
      title: tr('Selecione a pasta do Path of Building (PoE2)', 'Select the Path of Building (PoE2) folder'),
      properties: ['openDirectory'],
    });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('pob:read-mobalytics-guide', async (event, input) => {
    try {
      const parent = BrowserWindow.fromWebContents(event.sender);
      const data = await readGuideInBrowser(String(input || '').trim(), parent, tr('Importar do Mobalytics', 'Import from Mobalytics'));
      return { ok: true, data };
    } catch (error) {
      return { ok: false, code: 'MOBALYTICS_GUIDE_FAILED', error: String(error.message || error) };
    }
  });
  async function readSavedPobCode(profileId) {
    const profile = typeof profileId === 'string' && profileId ? profileFor(profileId) : null;
    if (!profile || profile.id !== profileId) {
      throw new Error(tr('Selecione uma build salva.', 'Select a saved build.'));
    }
    const stat = await fs.promises.stat(profile.xmlPath);
    if (!stat.isFile() || stat.size > MAX_BUILD_BYTES) throw new Error('Invalid build file');
    const xml = await fs.promises.readFile(profile.xmlPath, 'utf8');
    if (!isPobXml(xml)) throw new Error('Invalid PoB2 XML');
    const level = characterLevel(profile);
    const updatedXml = buildXmlAtLevel(xml, level);
    return { profile, code: pobShareCode(updatedXml), updated: xml !== updatedXml };
  }
  ipcMain.handle('pob:saved-build-code', async (_event, profileId) => {
    try {
      const { code } = await readSavedPobCode(profileId);
      return { ok: true, data: { code, opened: false } };
    } catch (error) {
      return { ok: false, error: String(error.message || error) };
    }
  });
  ipcMain.handle('pob:open-saved-build', async (event, profileId) => {
    try {
      const { profile, code, updated } = await readSavedPobCode(profileId);
      const uri = !updated && profile.sourceKind === 'pobbin' ? pobBinLaunchUri(profile.sourceRef) : null;
      return { ok: true, data: await openPobWithCode(event, profile.name, code, uri) };
    } catch (error) {
      return { ok: false, error: String(error.message || error) };
    }
  });
  ipcMain.handle('pob:export-mobalytics-variant', async (event, profileId, index, format) => {
    const profile = profileFor(profileId);
    const variant = Number.isInteger(index) && index >= 0 ? profile?.mobalyticsGuide?.variants?.[index] : null;
    if (profile?.id !== profileId || !variant || !['xml', 'code', 'open'].includes(format)) {
      return { ok: false, error: tr('Selecione uma variante válida.', 'Select a valid variant.') };
    }
    try {
      const build = await buildData(profileId);
      const result = await exportMobalyticsVariant({
        profile, variant,
        pobPath: shared.config?.pob?.pobPath,
        buildMeta: build.ok ? build.data.meta : profile.meta,
        portuguese: tr('pt', 'en') === 'pt',
      });
      if (variant.passiveCount > 0 && !result.allocatedPassives) {
        return {
          ok: false, code: 'MOBALYTICS_TREE_MISSING',
          error: tr('Não foi possível carregar as passivas da variante.', 'Could not load the variant’s passives.'),
        };
      }
      const summary = {
        items: result.equippedItems,
        passives: result.allocatedPassives,
        missingPassives: result.missingPassives,
      };
      if (format === 'code') return { ok: true, data: { code: pobShareCode(result.xml), summary } };
      if (format === 'open') {
        const opened = await openPobWithCode(event, variant.name, pobShareCode(result.xml));
        return { ok: true, data: { ...opened, summary } };
      }
      const parent = BrowserWindow.fromWebContents(event.sender) || shared.mainWin;
      const choice = await dialog.showSaveDialog(parent, {
        title: tr('Exportar variante para o PoB2', 'Export variant to PoB2'),
        defaultPath: `${variant.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim().slice(0, 100)}.xml`,
        filters: [{ name: 'Path of Building 2', extensions: ['xml'] }],
      });
      if (choice.canceled || !choice.filePath) return { ok: true, data: { saved: false } };
      await fs.promises.writeFile(choice.filePath, result.xml, 'utf8');
      return { ok: true, data: { saved: true, summary } };
    } catch (error) {
      return { ok: false, error: String(error.message || error) };
    }
  });
  ipcMain.handle('pob:pick-xml', async () => {
    const res = await dialog.showOpenDialog(shared.mainWin, {
      title: tr('Selecione a build (.xml) do Path of Building 2', 'Select the Path of Building 2 build (.xml)'),
      filters: [{ name: tr('Build PoB2 (XML)', 'PoB2 Build (XML)'), extensions: ['xml'] }],
      properties: ['openFile'],
    });
    return res.canceled ? null : res.filePaths[0];
  });
  ipcMain.handle('pob:import-code', (_e, input, profileId) => shared.pobWorker.importCode(String(input || ''), String(profileId || '')));
  ipcMain.handle('pob:load-build', (_e, opts) => shared.pobWorker.loadBuild(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('pob:list-presets', () => shared.pobWorker.listPresets());
  ipcMain.handle('pob:set-preset', (_e, opts) => shared.pobWorker.setPreset(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('pob:evaluate', (_e, opts) => shared.pobWorker.evaluateItem(opts && typeof opts === 'object' ? opts : {}));
  ipcMain.handle('pob:evaluate-guide', (_event, target, itemRaw) => evaluateGuide(target, itemRaw));
  ipcMain.handle('pob:delete-xml', (_e, filePath) => shared.pobWorker.deleteManagedXml(String(filePath || '')));
  registerTraderIpc();
  registerPob2Ipc();
}

async function evaluateGuide(target, itemRaw) {
  const pob = shared.config?.pob;
  const current = activeCharacterProfile(pob);
  if (!current || !target || typeof itemRaw !== 'string' || !itemRaw.trim()) {
    return { ok: false, code: 'NO_GUIDE', error: tr('Nenhum guia PoB2 vinculado.', 'No PoB2 guide linked.') };
  }
  try {
    let guide;
    let buildPath;
    if (target.kind === 'mobalytics') {
      const source = current.mobalyticsGuide;
      const index = source?.variantIndex;
      const variant = Number.isInteger(index) && index >= 0 ? source.variants?.[index] : null;
      if (variant && target.url === source.url && target.variantIndex === index) {
        if (variant.passiveCount > 0 && !variant.passives?.length) {
          return { ok: false, code: 'MOBALYTICS_TREE_MISSING', error: tr('Guia sem os IDs das passivas.', 'Guide has no passive IDs.') };
        }
        const character = await buildData(current.id);
        comparisonCache ??= createMobalyticsComparisonCache(app.getPath('temp'));
        buildPath = await comparisonCache.buildPath({
          profile: current, variant, pobPath: pob.pobPath,
          buildMeta: character.ok ? character.data.meta : current.meta,
          portuguese: tr('pt', 'en') === 'pt',
        });
      }
    } else if (target.kind === 'pob' && typeof target.id === 'string' && target.id === current.guideProfileId) {
      guide = profileFor(target.id);
      if (guide?.id !== current.id) buildPath = guide?.xmlPath;
    }
    if (!buildPath) return { ok: false, code: 'NO_GUIDE', error: tr('Nenhum guia selecionado.', 'No guide selected.') };

    // Keep the user's presets and overlays on the character worker.
    guideWorker ??= new PobWorker(app.getPath('userData'), dlog);
    return await guideWorker.evaluateItem({
      itemRaw,
      buildPath,
      pobPath: pob.pobPath || undefined,
      context: current.context || 'MAP',
      itemSet: guide?.itemSetId || '',
      treeSet: guide?.treeSetId || '',
      loadout: guide?.loadoutId || '',
    });
  } catch (error) {
    return { ok: false, code: error.code || 'GUIDE_EVALUATION_FAILED', error: String(error.message || error) };
  }
}

Object.assign(exports, { initPobWorker, shutdownPobWorker, registerPobIpc, evaluateGuide });
