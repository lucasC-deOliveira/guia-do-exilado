// Access to window.exilado, with a fallback for running in a plain browser. Types: ipc/types.ts.
import type { ExiladoBridge } from '../../../../ipc/types';
import type { AppConfig } from './models';

export type * from '../../../../ipc/types';

function browserFallback(): ExiladoBridge {
  const noop = () => () => {};
  const read = <T>(k: string): T | null => {
    try {
      return JSON.parse(localStorage.getItem(k) || 'null') as T;
    } catch {
      return null;
    }
  };
  const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
  // HUD preview in the browser: the main tab sends its snapshot to a #/hud tab of the same site (dev only).
  const hudChan = typeof BroadcastChannel === 'function' ? new BroadcastChannel('gde-hud') : null;
  const hudOn = (type: string, cb: (data: never) => void) => {
    const fn = (e: MessageEvent) => e.data?.type === type && cb(e.data.data as never);
    hudChan?.addEventListener('message', fn);
    return () => hudChan?.removeEventListener('message', fn);
  };
  const hudPost = (type: string, data: unknown = null) => hudChan?.postMessage({ type, data });
  const appOnly = () =>
    (read<AppConfig>('gde-config')?.ui?.lang ?? navigator.language).startsWith('en')
      ? 'Only available in the app.'
      : 'Disponível só no aplicativo.';
  return {
    isElectron: false,
    config: {
      get: async () => read('gde-config'),
      set: async (c) => (write('gde-config', c), true),
      onChanged: noop,
    },
    state: {
      get: async () => read('gde-state'),
      set: async (s) => (write('gde-state', s), true),
    },
    log: {
      onEvent: noop,
      status: async () => ({ file: null }),
      restart: async () => ({ file: null }),
      candidates: async () => [],
      pick: async () => null,
    },
    env: { onUpdate: noop },
    clipboard: { write: async (t) => (await navigator.clipboard?.writeText(t), true) },
    files: {
      saveCsv: async (name) => name,
      openExports: async () => '',
      openExternal: async (url) => (window.open(url, '_blank'), true),
    },
    obs: {
      status: async () => ({ running: false, port: 0, error: '' }),
      onAppView: noop,
      onAppSnapshot: noop,
      appEvent: () => {},
    },
    update: {
      get: async () => null,
      check: async () => ({ state: 'none', current: '0.0.0', kind: 'dev' }),
      install: async () => {},
      onStatus: noop,
    },
    macros: { onShow: noop, run: () => {}, close: () => {}, size: () => {} },
    // Browser test only: #/layouts?area=g1_5 shows that area (in the app the area comes from Client.txt).
    layouts: {
      onShow: (cb) => {
        const m = /[?&]area=([^&]+)/.exec(location.hash);
        if (m) setTimeout(() => cb({ areaId: decodeURIComponent(m[1]), seed: 'browser' }), 0);
        return () => {};
      },
      onArea: noop,
      size: () => {},
      close: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      pin: () => {},
      resetPosition: () => {},
    },
    regex: { onShow: noop, onKey: noop, pick: () => {}, close: () => {}, size: () => {} },
    item: {
      onShow: noop,
      size: () => {},
      hide: () => {},
      interactive: () => {},
      craftOfExile: () => {},
    },
    compare: { onState: noop, size: () => {}, close: () => {}, pin: () => {}, dragStart: () => {}, dragEnd: () => {}, openFromItem: () => {}, translated: () => {} },
    pob: {
      status: async () => ({ state: 'idle', running: false, pid: null, pobPath: '', buildPath: '', lastError: '' }),
      onStatus: noop,
      onCharacterLevel: noop,
      discover: async () => ({ ok: false, error: appOnly() }),
      validate: async () => ({ ok: false, error: appOnly() }),
      pickFolder: async () => null,
      pickXml: async () => null,
      readMobalyticsGuide: async () => ({ ok: false, error: appOnly() }),
      openSavedBuild: async () => ({ ok: false, error: appOnly() }),
      evaluateGuide: async () => ({ ok: false, error: appOnly() }),
      savedBuildCode: async () => ({ ok: false, error: appOnly() }),
      exportMobalyticsVariant: async () => ({ ok: false, error: appOnly() }),
      importCode: async () => ({ ok: false, error: appOnly() }),
      loadBuild: async () => ({ ok: false, error: appOnly() }),
      listPresets: async () => ({ ok: false, error: appOnly() }),
      setPreset: async () => ({ ok: false, error: appOnly() }),
      evaluate: async () => ({ ok: false, error: appOnly() }),
      deleteXml: async () => false,
      buildData: async () => ({ ok: false, error: appOnly(), code: 'APP_ONLY' }),
      overlayBuildData: async () => ({ ok: false, error: appOnly(), code: 'APP_ONLY' }),
    },
    pob2: {
      tree: async () => ({ ok: false, error: appOnly(), code: 'APP_ONLY' }),
      anoints: async () => ({ ok: false, error: appOnly(), code: 'APP_ONLY' }),
      gems: async () => ({ ok: false, error: appOnly(), code: 'APP_ONLY' }),
    },

    // --- slot: anoints ---
    anoints: {
      searchInGame: async () => ({ ok: false, reason: 'app-only' as const }),
    },

    // --- slot: gems ---
    // Browser test: #/gems?demo=1 or #/gems?demo=1&mode=uncut&type=spirit.
    gems: {
      onShow: (cb) => {
        const q = new URLSearchParams(location.hash.split('?')[1] || '');
        if (q.get('demo') !== '1') return () => {};
        const type = (['skill', 'support', 'spirit'] as const).find((t) => t === q.get('type')) ?? 'skill';
        const payload =
          q.get('mode') === 'uncut'
            ? { mode: 'uncut' as const, uncut: { type, level: 18, lang: 'en' as const }, token: 1 }
            : { mode: 'gem' as const, gem: { name: q.get('gem') || 'Rapid Attacks II', support: true, level: 5, lang: 'en' as const }, token: 1 };
        setTimeout(() => cb(payload), 0);
        return () => {};
      },
      onKey: noop,
      size: () => {},
      pick: (search) => void navigator.clipboard?.writeText(search).catch(() => undefined),
      itemInfo: () => {},
      close: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      pin: () => {},
      resetPosition: () => {},
    },

    // --- slot: tree ---
    // Browser test: #/tree?demo=1.
    tree: {
      onShow: (cb) => {
        const fire = () => cb({ zoom: 1, gameHeight: window.innerHeight });
        const t = setTimeout(fire, 0);
        window.addEventListener('resize', fire);
        return () => (clearTimeout(t), window.removeEventListener('resize', fire));
      },
      onKey: (cb) => {
        const keys: Record<string, import('../../../../ipc/types').TreeKey> = { q: 'prev', e: 'next', '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
        const fn = (ev: KeyboardEvent) => {
          const k = keys[ev.key.length === 1 ? ev.key.toLowerCase() : ev.key];
          if (k) cb(ev.shiftKey && /^(up|down|left|right)$/.test(k) ? (`${k}Fast` as import('../../../../ipc/types').TreeKey) : k);
        };
        window.addEventListener('keydown', fn);
        return () => window.removeEventListener('keydown', fn);
      },
      onPan: () => () => {},
      setRects: () => {},
      saveView: () => {},
      close: () => {},
      resetPosition: () => {},
    },

    // --- slot: stash ---
    // Browser test: #/stash-prices?demo=1 draws sample prices over a 1920x1080 frame.
    stash: {
      onShow: (cb) => {
        if (/[?&]demo=1/.test(location.hash)) setTimeout(() => cb({ clientW: 1920, clientH: 1080, game: false }), 0);
        return () => {};
      },
      rects: () => {},
      setTab: () => {},
    },

    // --- slot: runes ---
    // Browser test: #/runes?demo=1 uses sample prices.
    runes: {
      onShow: (cb) => {
        setTimeout(() => cb(null), 0);
        return () => {};
      },
      size: () => {},
      close: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      pin: () => {},
      resetPosition: () => {},
      focus: async () => true,
      blur: () => {},
    },

    lootfilter: {
      status: async () => ({ error: 'no-game-folder' as const }),
      pickFolder: async () => ({ error: 'no-game-folder' as const }),
      select: async () => ({ error: 'no-game-folder' as const }),
      view: async () => ({ error: 'no-game-folder' as const }),
      edit: async () => ({ error: 'no-game-folder' as const }),
      undo: async () => ({ error: 'no-game-folder' as const }),
      reset: async () => ({ error: 'no-game-folder' as const }),
      apply: async () => ({ error: 'no-game-folder' as const }),
      fetchUpdate: async () => ({ error: 'no-game-folder' as const }),
      onUpdate: noop,
    },
    pobTrader: {
      getMeta: async () => ({ ok: false, error: appOnly() }),
      detectSlot: async () => ({ ok: false, error: appOnly() }),
      listSlotMods: async () => ({ ok: false, error: appOnly() }),
      searchUpgrades: async () => ({ ok: false, error: appOnly() }),
      evaluateUrl: async () => ({ ok: false, error: appOnly() }),
      onProgress: noop,
      openFromItem: () => {},
      onOpenFromItem: noop,
    },
    price: {
      onShow: noop,
      size: () => {},
      close: () => {},
      pin: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      tip: () => {},
      onTip: noop,
      tipSize: () => {},
      focus: () => {},
      blur: () => {},
      leagues: async () => ({ ok: false, error: appOnly() }),
      data: async () => ({ ok: false, error: appOnly() }),
      statsPt: async () => ({ ok: false, error: appOnly() }),
      search: async () => ({ ok: false, error: appOnly() }),
      fetch: async () => ({ ok: false, error: appOnly() }),
      exchange: async () => ({ ok: false, error: appOnly() }),
      ninja: async () => ({ ok: false, error: appOnly() }),
      authStatus: async () => ({ ok: true, data: { loggedIn: false, account: '' } }),
      login: async () => ({ ok: false, error: appOnly() }),
      logout: async () => ({ ok: false, error: appOnly() }),
      whisper: () => {},
      logUnmatched: (list) => console.warn('waystone trade: mods sem id no site', list),
    },
    widgets: {
      sendState: () => {},
      onState: noop,
      ready: () => {},
      onRequestState: noop,
      command: () => {},
      onCommand: noop,
      size: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      resetPosition: () => {},
    },
    hud: {
      sendState: (s) => hudPost('state', s),
      onState: (cb) => hudOn('state', cb),
      ready: () => hudPost('ready'),
      onRequestState: (cb) => hudOn('ready', cb),
      command: (c) => hudPost('command', c),
      onCommand: (cb) => hudOn('command', cb),
      setRects: () => {},
      dragStart: () => {},
      dragEnd: () => {},
      resetPosition: () => {},
    },
  };
}

declare global {
  interface Window {
    exilado?: ExiladoBridge;
  }
}

export const bridge: ExiladoBridge = window.exilado ?? browserFallback();
