'use strict';
const { contextBridge, ipcRenderer } = require('electron');

function on(channel) {
  return (cb) => {
    const fn = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, fn);
    return () => ipcRenderer.removeListener(channel, fn);
  };
}

contextBridge.exposeInMainWorld('exilado', {
  isElectron: true,
  config: {
    get: () => ipcRenderer.invoke('config:get'),
    set: (cfg) => ipcRenderer.invoke('config:set', cfg),
    onChanged: on('config:changed'),
  },
  state: {
    get: () => ipcRenderer.invoke('state:get'),
    set: (data) => ipcRenderer.invoke('state:set', data),
  },
  log: {
    onEvent: on('log:event'),
    status: () => ipcRenderer.invoke('log:status'),
    restart: () => ipcRenderer.invoke('log:restart'),
    candidates: () => ipcRenderer.invoke('log:candidates'),
    pick: () => ipcRenderer.invoke('log:pick'),
  },
  env: { onUpdate: on('env:update') },
  clipboard: { write: (text) => ipcRenderer.invoke('clipboard:write', text) },
  files: {
    saveCsv: (fileName, content) => ipcRenderer.invoke('csv:save', { fileName, content }),
    openExports: () => ipcRenderer.invoke('shell:openExports'),
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  },
  obs: {
    status: () => ipcRenderer.invoke('obs:status'),
    onAppView: on('obs:app-view'),
    onAppSnapshot: on('obs:app-snapshot'),
    appEvent: (payload) => ipcRenderer.send('obs:app-event', payload),
  },
  update: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    install: () => ipcRenderer.invoke('update:install'),
    onStatus: on('update:status'),
  },
  macros: {
    onShow: on('macros:show'),
    run: (i) => ipcRenderer.send('macros:run', i),
    close: () => ipcRenderer.send('macros:close'),
    size: (h) => ipcRenderer.send('macros:size', h),
  },
  layouts: {
    onShow: on('layouts:show'),
    onArea: on('layouts:area'),
    size: (w, h) => ipcRenderer.send('layouts:size', w, h),
    close: () => ipcRenderer.send('layouts:close'),
    dragStart: () => ipcRenderer.send('layouts:drag-start'),
    dragEnd: () => ipcRenderer.send('layouts:drag-end'),
    pin: (pinned) => ipcRenderer.send('layouts:pin', !!pinned),
    resetPosition: () => ipcRenderer.send('layouts:reset-position'),
  },
  regex: {
    onShow: on('regex:show'),
    onKey: on('regex:key'),
    pick: (id, variant) => ipcRenderer.send('regex:pick', id, variant),
    close: () => ipcRenderer.send('regex:close'),
    size: (h) => ipcRenderer.send('regex:size', h),
  },
  item: {
    onShow: on('item:show'),
    size: (h) => ipcRenderer.send('item:size', h),
    hide: () => ipcRenderer.send('item:hide'),
    interactive: (on) => ipcRenderer.send('item:interactive', !!on),
    craftOfExile: (text) => ipcRenderer.send('item:craft', String(text ?? '')),
  },
  compare: {
    onState: on('compare:state'),
    size: (h) => ipcRenderer.send('compare:size', h),
    close: () => ipcRenderer.send('compare:close'),
    dragStart: () => ipcRenderer.send('compare:drag-start'),
    dragEnd: () => ipcRenderer.send('compare:drag-end'),
    pin: (pinned) => ipcRenderer.send('compare:pin', !!pinned),
    openFromItem: (text, againstGuide) => ipcRenderer.send('compare:open-from-item', String(text ?? ''), againstGuide === true),
    translated: (seq, text) => ipcRenderer.send('compare:translated', Number(seq), text == null ? null : String(text)),
  },
  pob: {
    status: () => ipcRenderer.invoke('pob:status'),
    onStatus: on('pob:status'),
    onCharacterLevel: on('pob:character-level'),
    discover: (savedPath) => ipcRenderer.invoke('pob:discover', savedPath),
    validate: (pobPath) => ipcRenderer.invoke('pob:validate', pobPath),
    pickFolder: () => ipcRenderer.invoke('pob:pick-folder'),
    pickXml: () => ipcRenderer.invoke('pob:pick-xml'),
    readMobalyticsGuide: (input) => ipcRenderer.invoke('pob:read-mobalytics-guide', input),
    openSavedBuild: (profileId) => ipcRenderer.invoke('pob:open-saved-build', profileId),
    evaluateGuide: (target, itemRaw) => ipcRenderer.invoke('pob:evaluate-guide', target, itemRaw),
    savedBuildCode: (profileId) => ipcRenderer.invoke('pob:saved-build-code', profileId),
    exportMobalyticsVariant: (profileId, index, format) => ipcRenderer.invoke('pob:export-mobalytics-variant', profileId, index, format),
    importCode: (input, profileId) => ipcRenderer.invoke('pob:import-code', input, profileId),
    loadBuild: (opts) => ipcRenderer.invoke('pob:load-build', opts),
    listPresets: () => ipcRenderer.invoke('pob:list-presets'),
    setPreset: (opts) => ipcRenderer.invoke('pob:set-preset', opts),
    evaluate: (opts) => ipcRenderer.invoke('pob:evaluate', opts),
    deleteXml: (filePath) => ipcRenderer.invoke('pob:delete-xml', filePath),
    buildData: (profileId) => ipcRenderer.invoke('pob:build-data', profileId),
    overlayBuildData: () => ipcRenderer.invoke('pob:overlay-build-data'),
  },
  pob2: {
    tree: (version) => ipcRenderer.invoke('pob2:tree', version),
    anoints: () => ipcRenderer.invoke('pob2:anoints'),
    gems: () => ipcRenderer.invoke('pob2:gems'),
  },

  // Keep the blank lines between slots.
  // --- slot: anoints ---
  anoints: {
    searchInGame: (text) => ipcRenderer.invoke('anoints:search', text),
  },

  // --- slot: gems ---
  gems: {
    onShow: on('gems:show'),
    onKey: on('gems:key'),
    size: (w, h, token) => ipcRenderer.send('gems:size', w, h, token),
    pick: (search) => ipcRenderer.send('gems:pick', String(search ?? '')),
    itemInfo: (token) => ipcRenderer.send('gems:item-info', token),
    close: () => ipcRenderer.send('gems:close'),
    dragStart: () => ipcRenderer.send('gems:drag-start'),
    dragEnd: () => ipcRenderer.send('gems:drag-end'),
    pin: (pinned) => ipcRenderer.send('gems:pin', !!pinned),
    resetPosition: () => ipcRenderer.send('gems:reset-position'),
  },

  // --- slot: tree ---
  tree: {
    onShow: on('tree:show'),
    onKey: on('tree:key'),
    onPan: on('tree:pan'),
    setRects: (rects) => ipcRenderer.send('tree:rects', rects),
    saveView: (v) => ipcRenderer.send('tree:view', v),
    close: () => ipcRenderer.send('tree:close'),
    resetPosition: () => ipcRenderer.send('tree:reset-position'),
  },

  // --- slot: stash ---
  stash: {
    onShow: on('stash:show'),
    rects: (rects) => ipcRenderer.send('stash:rects', rects),
    setTab: (tab) => ipcRenderer.send('stash:tab', String(tab ?? '')),
  },

  // --- slot: runes ---
  runes: {
    onShow: on('runes:show'),
    size: (w, h) => ipcRenderer.send('runes:size', w, h),
    close: () => ipcRenderer.send('runes:close'),
    dragStart: () => ipcRenderer.send('runes:drag-start'),
    dragEnd: () => ipcRenderer.send('runes:drag-end'),
    pin: (pinned) => ipcRenderer.send('runes:pin', !!pinned),
    resetPosition: () => ipcRenderer.send('runes:reset-position'),
    focus: () => ipcRenderer.invoke('runes:focus'),
    blur: () => ipcRenderer.send('runes:blur'),
  },

  lootfilter: {
    status: () => ipcRenderer.invoke('lootfilter:status'),
    pickFolder: () => ipcRenderer.invoke('lootfilter:pick-folder'),
    select: (file) => ipcRenderer.invoke('lootfilter:select', String(file ?? '')),
    view: () => ipcRenderer.invoke('lootfilter:view'),
    edit: (intent) => ipcRenderer.invoke('lootfilter:edit', intent),
    undo: (index) => ipcRenderer.invoke('lootfilter:undo', index),
    reset: (categories) => ipcRenderer.invoke('lootfilter:reset', categories),
    apply: () => ipcRenderer.invoke('lootfilter:apply'),
    fetchUpdate: () => ipcRenderer.invoke('lootfilter:fetch-update'),
    onUpdate: on('lootfilter:update'),
  },
  pobTrader: {
    getMeta: (opts) => ipcRenderer.invoke('pob-trader:meta', opts),
    detectSlot: (opts) => ipcRenderer.invoke('pob-trader:detect-slot', opts),
    listSlotMods: (opts) => ipcRenderer.invoke('pob-trader:slot-mods', opts),
    searchUpgrades: (opts) => ipcRenderer.invoke('pob-trader:search-upgrades', opts),
    evaluateUrl: (opts) => ipcRenderer.invoke('pob-trader:evaluate-url', opts),
    onProgress: on('pob-trader:progress'),
    openFromItem: (text) => ipcRenderer.send('pob-trader:open-from-item', String(text ?? '')),
    onOpenFromItem: on('pob-trader:open-from-item'),
  },
  price: {
    onShow: on('price:show'),
    size: (h) => ipcRenderer.send('price:size', h),
    close: () => ipcRenderer.send('price:close'),
    dragStart: () => ipcRenderer.send('price:drag-start'),
    dragEnd: () => ipcRenderer.send('price:drag-end'),
    pin: (on) => ipcRenderer.send('price:pin', on),
    tip: (item, rowTop) => ipcRenderer.send('price:tip', item, rowTop),
    onTip: on('price:tip'),
    tipSize: (h) => ipcRenderer.send('price:tip-size', h),
    focus: () => ipcRenderer.send('price:focus'),
    blur: () => ipcRenderer.send('price:blur'),
    leagues: (force) => ipcRenderer.invoke('price:leagues', force),
    data: () => ipcRenderer.invoke('price:data'),
    statsPt: () => ipcRenderer.invoke('price:stats-pt'),
    search: (league, query) => ipcRenderer.invoke('price:search', league, query),
    fetch: (ids, queryId) => ipcRenderer.invoke('price:fetch', ids, queryId),
    exchange: (league, query) => ipcRenderer.invoke('price:exchange', league, query),
    ninja: (league, type, force) => ipcRenderer.invoke('price:ninja', league, type, force),
    authStatus: (force) => ipcRenderer.invoke('trade:auth-status', force),
    login: () => ipcRenderer.invoke('trade:auth-login'),
    logout: () => ipcRenderer.invoke('trade:auth-logout'),
    whisper: (text) => ipcRenderer.send('price:whisper', text),
    logUnmatched: (list) => ipcRenderer.send('price:log-unmatched', list),
  },
  widgets: {
    sendState: (s) => ipcRenderer.send('widgets:state', s),
    onState: on('widgets:state'),
    ready: () => ipcRenderer.send('widgets:ready'),
    onRequestState: on('widgets:request-state'),
    command: (cmd) => ipcRenderer.send('widgets:command', cmd),
    onCommand: on('widgets:command'),
    size: (kind, h) => ipcRenderer.send('widget:size', kind, h),
    dragStart: (kind) => ipcRenderer.send('widget:drag-start', kind),
    dragEnd: (kind) => ipcRenderer.send('widget:drag-end', kind),
    resetPosition: (kind) => ipcRenderer.send('widget:reset-position', kind),
  },
  hud: {
    sendState: (snapshot) => ipcRenderer.send('hud:state', snapshot),
    onState: on('hud:state'),
    ready: () => ipcRenderer.send('hud:ready'),
    onRequestState: on('hud:request-state'),
    command: (cmd) => ipcRenderer.send('hud:command', cmd),
    onCommand: on('hud:command'),
    setRects: (rects) => ipcRenderer.send('hud:rects', rects),
    dragStart: () => ipcRenderer.send('hud:drag-start'),
    dragEnd: () => ipcRenderer.send('hud:drag-end'),
    resetPosition: () => ipcRenderer.send('hud:reset-position'),
  },
});
