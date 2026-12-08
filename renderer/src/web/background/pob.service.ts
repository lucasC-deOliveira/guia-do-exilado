import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import {
  bridge,
  type AnointRecipe,
  type Pob2GemInfo,
  type Pob2Tree,
  type PobBuildData,
  type PobDiscoveryData,
  type PobEvaluateData,
  type PobLoadBuildData,
  type PobPresetsData,
  type PobReply,
  type PobValidationData,
  type PobWorkerStatus,
} from './bridge';
import { ConfigService } from './config.service';
import { withGuideLink } from './guide-link';
import { characterKey, cleanCharacterName, findCharacterProfile, saveCharacterSnapshot } from './pob-character';
import { I18n } from '../i18n/i18n';
import { ItemLangService } from '../item-check/item-lang.service';
import type { MobalyticsGuide, PobBuildProfile, PobContext } from './models';

@Injectable({ providedIn: 'root' })
export class PobService implements OnDestroy {
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  private lang = inject(ItemLangService);
  private unsubStatus: (() => void) | null = null;
  private unsubLevel: (() => void) | null = null;
  private readonly characterLevels = signal<ReadonlyMap<string, number>>(new Map());

  readonly workerStatus = signal<PobWorkerStatus>({
    state: 'idle',
    running: false,
    pid: null,
    pobPath: '',
    buildPath: '',
    lastError: '',
  });
  readonly discovery = signal<PobDiscoveryData | null>(null);
  readonly validation = signal<PobValidationData | null>(null);
  readonly loadedBuild = signal<PobLoadBuildData | null>(null);
  readonly presets = signal<PobPresetsData | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly errorCode = signal('');
  readonly errorDetail = signal('');

  readonly pobConfig = computed(() => this.cfg.config().pob);
  readonly profiles = computed(() => this.pobConfig().profiles ?? []);
  readonly characterProfiles = computed(() => this.profiles().filter((p) => p.role !== 'guide'));
  readonly guideProfiles = computed(() => this.profiles().filter((p) => p.role === 'guide'));
  readonly activeProfile = computed<PobBuildProfile | null>(() => {
    const list = this.characterProfiles();
    if (!list.length) return null;
    const id = this.pobConfig().activeProfileId;
    return list.find((p) => p.id === id && p.xmlPath) ?? list.find((p) => p.xmlPath) ?? list[0] ?? null;
  });
  readonly ready = computed(
    () => !!this.pobConfig().pobPath && !!this.activeProfile()?.xmlPath && this.validation()?.valid !== false,
  );
  readonly mobalyticsGuide = computed(() => this.activeProfile()?.mobalyticsGuide);
  readonly mobalyticsVariantOptions = computed(() =>
    (this.mobalyticsGuide()?.variants ?? []).map((variant, index) => ({ value: index, label: variant.name })),
  );

  constructor() {
    if (bridge.isElectron) {
      this.unsubStatus = bridge.pob.onStatus((st) => this.workerStatus.set(st));
      this.unsubLevel = bridge.pob.onCharacterLevel?.(({ character, level }) => {
        this.characterLevels.update((levels) => new Map(levels).set(characterKey(character), level));
      }) ?? null;
      void bridge.pob.status().then((st) => this.workerStatus.set(st));
    }
    let lastReload = '';
    effect(() => {
      const profile = this.activeProfile();
      const level = this.characterLevels().get(characterKey(profile?.characterName));
      const build = this.loadedBuild();
      if (!profile || !level || !build || this.busy() || build.build.level === level) return;
      const reloadKey = JSON.stringify([profile.id, profile.xmlPath, level]);
      if (reloadKey === lastReload) return;
      lastReload = reloadKey;
      untracked(() => void this.loadActiveProfile());
    });
  }

  ngOnDestroy(): void {
    this.unsubStatus?.();
    this.unsubLevel?.();
  }

  profileLevel(profile: PobBuildProfile): string | number | undefined {
    const loaded = profile.id === this.activeProfile()?.id ? this.loadedBuild()?.build.level : undefined;
    return (profile.role === 'guide' ? undefined : this.characterLevels().get(characterKey(profile.characterName))) ?? loaded ?? profile.meta?.level;
  }

  clearError(): void {
    this.error.set('');
    this.errorCode.set('');
    this.errorDetail.set('');
  }

  // Picked up and cleared by the upgrade search.
  readonly pendingTradeItem = signal<{ raw: string; at: number } | null>(null);

  requestTradeUpgradeFromItem(raw: string, at = Date.now()): void {
    this.pendingTradeItem.set({ raw: String(raw || ''), at });
  }

  clearPendingTradeItem(): void {
    this.pendingTradeItem.set(null);
  }

  private setErr(res: { error?: string; code?: string }, kind: 'import' | 'item' | 'build' = 'build'): void {
    const code = String(res.code || '');
    const key = ERROR_KEYS[code] ?? (kind === 'import' ? 'pob.err.import' : kind === 'item' ? 'pob.err.item' : 'pob.err.generic');
    // Messages the main process already writes for the player (e.g. an invalid search link) are kept as they are.
    this.error.set(code === 'INVALID_URL' && res.error ? res.error : this.i18n.t(key));
    this.errorCode.set(code);
    this.errorDetail.set(String(res.error || ''));
  }

  async discover(autoSelect = true): Promise<PobDiscoveryData | null> {
    if (!bridge.isElectron) return null;
    this.busy.set(true);
    this.clearError();
    try {
      const res = await bridge.pob.discover(this.pobConfig().pobPath);
      if (!res.ok) {
        this.setErr(res);
        return null;
      }
      this.discovery.set(res.data);
      if (autoSelect && !this.pobConfig().pobPath && res.data.selected) {
        this.cfg.patch('pob', { pobPath: res.data.selected.path });
        this.validation.set({
          valid: true,
          path: res.data.selected.path,
          version: res.data.selected.version,
          layout: res.data.selected.layout,
          status: res.data.selected.identity_status,
        });
      }
      return res.data;
    } finally {
      this.busy.set(false);
    }
  }

  async validatePath(pobPath?: string): Promise<PobValidationData | null> {
    if (!bridge.isElectron) return null;
    const target = (pobPath ?? this.pobConfig().pobPath ?? '').trim();
    if (!target) {
      this.validation.set(null);
      return null;
    }
    this.busy.set(true);
    this.clearError();
    try {
      const res = await bridge.pob.validate(target);
      if (!res.ok) {
        this.setErr(res);
        return null;
      }
      this.validation.set(res.data);
      if (!res.data.valid) {
        this.error.set(this.i18n.t('pob.err.path'));
        this.errorCode.set(res.data.code || 'POB_PATH_INVALID');
        this.errorDetail.set(res.data.message || '');
      }
      return res.data;
    } finally {
      this.busy.set(false);
    }
  }

  async pickPobFolder(): Promise<boolean> {
    if (!bridge.isElectron) return false;
    const picked = await bridge.pob.pickFolder();
    if (!picked) return false;
    return this.setPobPath(picked);
  }

  async setPobPath(pobPath: string): Promise<boolean> {
    const clean = pobPath.trim();
    if (!clean) return false;
    const val = await this.validatePath(clean);
    if (!val?.valid) return false;
    this.cfg.patch('pob', { pobPath: val.path || clean });
    if (this.activeProfile()) {
      await this.loadActiveProfile();
    }
    return true;
  }

  async addProfileFromXml(guideFor?: string, characterName = ''): Promise<PobBuildProfile | null> {
    if (!bridge.isElectron) return null;
    this.clearError();
    const previous = this.activeProfile();
    const xmlPath = await bridge.pob.pickXml();
    if (!xmlPath) return null;
    const base = xmlPath.split(/[\\/]/).pop() || 'Build PoB2';
    const name = base.replace(/\.xml$/i, '').slice(0, 50) || 'Build PoB2';
    const profile: PobBuildProfile = {
      id: `pob-${crypto.randomUUID()}`,
      name,
      sourceKind: 'xml',
      xmlPath,
      context: 'MAP',
      updatedAt: Date.now(),
    };
    return this.saveImportedProfile(profile, guideFor, previous, characterName);
  }

  private defaultName(meta?: { className?: string; ascendClassName?: string; level?: string }): string {
    const asc = meta?.ascendClassName && meta.ascendClassName.toLowerCase() !== 'none' ? meta.ascendClassName : meta?.className;
    return [asc, meta?.level ? `${this.i18n.t('level.char')} ${meta.level}` : ''].filter(Boolean).join(' · ');
  }

  async addProfileFromCode(input: string, customName = '', guideFor?: string, characterName = ''): Promise<PobBuildProfile | null> {
    if (!bridge.isElectron) return null;
    const clean = input.trim();
    if (!clean) return null;
    this.busy.set(true);
    this.clearError();
    const previous = this.activeProfile();
    const id = `pob-${crypto.randomUUID()}`;
    let profile: PobBuildProfile;
    try {
      const res = await bridge.pob.importCode(clean, id);
      if (!res.ok) {
        this.setErr(res, 'import');
        return null;
      }
      const name = (customName.trim() || this.defaultName(res.data.meta) || 'Build PoB2').slice(0, 50);
      profile = {
        id,
        name,
        sourceKind: res.data.source_kind,
        xmlPath: res.data.xml_path,
        sourceRef: res.data.source_kind === 'pobbin' ? clean : undefined,
        context: 'MAP',
        meta: res.data.meta,
        updatedAt: Date.now(),
      };
    } finally {
      this.busy.set(false);
    }
    return this.saveImportedProfile(profile, guideFor, previous, characterName);
  }

  private async saveImportedProfile(
    profile: PobBuildProfile,
    guideFor: string | undefined,
    previous: PobBuildProfile | null,
    characterName: string,
  ): Promise<PobBuildProfile> {
    let saved = profile;
    await this.cfg.update((c) => {
      const profiles = c.pob.profiles ?? [];
      if (guideFor) {
        saved = { ...profile, role: 'guide' };
        return {
          ...c,
          pob: {
            ...c.pob,
            profiles: [...profiles.map((p) => p.id === guideFor ? withGuideLink(p, { kind: 'pob', id: saved.id }) : p), saved],
          },
        };
      }
      const snapshot = saveCharacterSnapshot(profiles, profile, characterName, previous?.id);
      saved = snapshot.profile;
      return {
        ...c,
        pob: {
          ...c.pob,
          enabled: profiles.length ? c.pob.enabled : true,
          activeProfileId: saved.id,
          profiles: snapshot.profiles,
        },
      };
    });
    if (!guideFor && this.activeProfile()?.id === saved.id) await this.loadActiveProfile();
    return saved;
  }

  async selectProfile(id: string): Promise<void> {
    if (this.pobConfig().activeProfileId === id || !this.characterProfiles().some((p) => p.id === id && p.xmlPath)) return;
    await this.cfg.patch('pob', { activeProfileId: id });
    if (this.activeProfile()?.id === id) await this.loadActiveProfile();
  }

  setCharacterName(id: string, input: string): boolean {
    const name = cleanCharacterName(input);
    const profiles = this.characterProfiles();
    if (!name || !profiles.some((p) => p.id === id)) return false;
    const existing = findCharacterProfile(profiles, name);
    if (existing && existing.id !== id) return false;
    void this.cfg.patch('pob', {
      profiles: this.profiles().map((p) => p.id === id ? { ...p, characterName: name } : p),
    });
    return true;
  }

  setMobalyticsGuide(id: string, guide?: MobalyticsGuide): Promise<boolean> {
    return this.cfg.patch('pob', {
      profiles: this.profiles().map((p) =>
        p.id === id && p.role !== 'guide' && (guide || p.mobalyticsGuide)
          ? withGuideLink(p, guide ? { kind: 'mobalytics', guide } : null)
          : p,
      ),
    });
  }

  chooseMobalyticsVariant(value: string | number): void {
    const current = this.activeProfile();
    const guide = current?.mobalyticsGuide;
    if (typeof value === 'string' && !/^[0-9]+$/.test(value)) return;
    const index = Number(value);
    if (current && guide?.variants?.[index] && guide.variantIndex !== index) {
      this.setMobalyticsGuide(current.id, { ...guide, variantIndex: index });
    }
  }

  updateGuide(id: string, guideId: string): void {
    const profiles = this.profiles();
    if (!this.characterProfiles().some((p) => p.id === id)) return;
    if (guideId && !this.guideProfiles().some((p) => p.id === guideId && p.xmlPath)) return;
    this.cfg.patch('pob', {
      profiles: profiles.map((p) => p.id === id ? withGuideLink(p, guideId ? { kind: 'pob', id: guideId } : null) : p),
    });
  }

  renameProfile(id: string, name: string): void {
    const clean = name.trim().slice(0, 50);
    if (!clean) return;
    this.cfg.update((c) => ({
      ...c,
      pob: {
        ...c.pob,
        profiles: (c.pob.profiles ?? []).map((p) => (p.id === id ? { ...p, name: clean, updatedAt: Date.now() } : p)),
      },
    }));
  }

  async deleteProfile(id: string): Promise<void> {
    const current = this.profiles();
    const target = current.find((p) => p.id === id);
    if (!target) return;
    if (target.sourceKind !== 'xml' && target.xmlPath && bridge.isElectron) {
      await bridge.pob.deleteXml(target.xmlPath);
    }
    const remaining = this.profiles()
      .filter((p) => p.id !== id)
      .map((p) => p.guideProfileId === id ? { ...p, guideProfileId: undefined } : p);
    const previousActive = this.activeProfile()?.id;
    const nextActive = previousActive === id
      ? remaining.find((p) => p.role !== 'guide' && p.xmlPath)?.id ?? ''
      : previousActive ?? '';
    this.cfg.patch('pob', { activeProfileId: nextActive, profiles: remaining });
    if (nextActive) {
      await this.loadActiveProfile();
    } else {
      this.loadSeq++;
      this.busy.set(false);
      this.loadedBuild.set(null);
      this.presets.set(null);
    }
  }

  private loadSeq = 0;

  async loadActiveProfile(): Promise<boolean> {
    if (!bridge.isElectron) return false;
    const prof = this.activeProfile();
    if (!prof || !prof.xmlPath) {
      this.loadedBuild.set(null);
      this.presets.set(null);
      return false;
    }
    this.busy.set(true);
    this.clearError();
    const seq = ++this.loadSeq;
    try {
      const res = await bridge.pob.loadBuild({
        pobPath: this.pobConfig().pobPath || undefined,
        buildPath: prof.xmlPath,
        context: prof.context || 'MAP',
        itemSet: prof.itemSetId || '',
        treeSet: prof.treeSetId || '',
        loadout: prof.loadoutId || '',
      });
      // A build chosen meanwhile has its own load: this older answer is dropped.
      if (seq !== this.loadSeq) return false;
      if (!res.ok) {
        this.setErr(res);
        return false;
      }
      this.loadedBuild.set(res.data);
      this.presets.set(res.data.presets);
      return true;
    } finally {
      if (seq === this.loadSeq) this.busy.set(false);
    }
  }

  async updatePreset(patch: {
    context?: PobContext;
    itemSetId?: string;
    treeSetId?: string;
    loadoutId?: string;
  }): Promise<boolean> {
    const prof = this.activeProfile();
    if (!prof) return false;
    this.cfg.update((c) => ({
      ...c,
      pob: {
        ...c.pob,
        profiles: (c.pob.profiles ?? []).map((p) =>
          p.id === prof.id ? { ...p, ...patch, updatedAt: Date.now() } : p,
        ),
      },
    }));
    if (!bridge.isElectron) return true;
    this.busy.set(true);
    this.clearError();
    try {
      if (!this.loadedBuild()) {
        return await this.loadActiveProfile();
      }
      const res = await bridge.pob.setPreset({
        context: patch.context,
        itemSet: patch.itemSetId,
        treeSet: patch.treeSetId,
        loadout: patch.loadoutId,
      });
      if (!res.ok) {
        if (res.code === 'NO_BUILD_LOADED') {
          return await this.loadActiveProfile();
        }
        this.setErr(res);
        return false;
      }
      this.loadedBuild.set(res.data);
      this.presets.set(res.data.presets);
      return true;
    } finally {
      this.busy.set(false);
    }
  }

  async evaluateText(itemRaw: string): Promise<PobReply<PobEvaluateData>> {
    const prof = this.activeProfile();
    if (!prof || !prof.xmlPath) {
      return { ok: false, error: 'No PoB2 build profile selected.', code: 'NO_BUILD_LOADED' };
    }
    this.busy.set(true);
    this.clearError();
    try {
      // PoB2 only reads English.
      const langErr = this.lang.isPt(itemRaw) ? await this.lang.load() : null;
      if (langErr) {
        const fail = { ok: false as const, error: langErr, code: 'TRANSLATION_FAILED' };
        this.setErr(fail, 'item');
        return fail;
      }
      const res = await bridge.pob.evaluate({
        itemRaw: this.lang.translate(itemRaw),
        buildPath: prof.xmlPath,
        pobPath: this.pobConfig().pobPath || undefined,
        context: prof.context || 'MAP',
        itemSet: prof.itemSetId || '',
        treeSet: prof.treeSetId || '',
        loadout: prof.loadoutId || '',
      });
      if (!res.ok) this.setErr(res, 'item');
      return res;
    } finally {
      this.busy.set(false);
    }
  }

  // These calls do not touch the Upgrader's busy/error signals: each feature shows its own message.

  // Missing id = active build.
  buildData(profileId?: string): Promise<PobReply<PobBuildData>> {
    return bridge.pob.buildData(profileId);
  }

  pob2Tree(version?: string): Promise<PobReply<Pob2Tree>> {
    return bridge.pob2.tree(version);
  }

  anointRecipes(): Promise<PobReply<{ version: string; recipes: AnointRecipe[] }>> {
    return bridge.pob2.anoints();
  }

  gemsInfo(): Promise<PobReply<Record<string, Pob2GemInfo>>> {
    return bridge.pob2.gems();
  }

  pob2ErrorText(res: { code?: string }): string {
    const key = { POB2_MISSING: 'pob2.missing', NO_BUILD: 'pob2.noBuild', APP_ONLY: 'pob2.appOnly' }[String(res.code || '')] ?? 'pob2.readFailed';
    return this.i18n.t(key);
  }
}

const ERROR_KEYS: Record<string, string> = {
  UNSUPPORTED_GAME_LANGUAGE: 'pob.err.lang',
  TRANSLATION_FAILED: 'pob.err.translate',
  ITEM_PARSE_FAILED: 'pob.err.item',
  ITEM_UNSUPPORTED: 'pob.err.item',
  ITEM_INCOMPATIBLE: 'pob.err.slot',
  SLOT_INVALID: 'pob.err.slot',
  WORKER_UNHEALTHY: 'pob.err.worker',
  POB_PATH_INVALID: 'pob.err.path',
  BUILD_NOT_FOUND: 'pob.err.build',
  BUILD_PARSE_FAILED: 'pob.err.build',
  NO_BUILD_LOADED: 'pob.err.noBuild',
};
