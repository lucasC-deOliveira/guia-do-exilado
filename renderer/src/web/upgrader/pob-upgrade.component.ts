import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, effect, inject, output, signal } from '@angular/core';
import { tradeSiteUrl } from '../background/trade-site';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  bridge,
  type PobBuildData,
  type PobTraderResultItem,
  type PobTraderSearchResult,
  type PobTraderSlotInfo,
  type PobTraderItemSummary,
  type PobTraderMetaData,
  type TradeAuthState,
} from '../background/bridge';
import { DataService } from '../background/data.service';
import { PobService } from '../background/pob.service';
import type { MobalyticsVariant, PobBuildProfile } from '../background/models';
import { slotLabel } from '../compare/compare-text';
import { groupPobLines, pobLines } from '../compare/compare-view';
import { I18n, TPipe } from '../i18n/i18n';
import { WaystoneTradeService } from '../map-check/waystone-trade.service';
import { DEFAULT_WEIGHTS, MAX_PAGES, PobUpgradeStore } from './pob-upgrade.store';
import { guideSimilarity } from './guide-similarity';
import { gemProgression, mobalyticsGemGroups, pobGemGroups, type GemStep } from './gem-progression';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';

interface GearDifference {
  slot: PobTraderSlotInfo;
  target: PobTraderItemSummary;
  priority: number;
  modifiers?: string[];
}

// Same limit as PoB2.
const MAX_CONSTRAINTS = 5;
const NOTICE_MS = 2200;
const GROUP_ICON: Record<string, string> = { offense: 'swords', defense: 'shield', cost: 'drop' };

@Component({
  selector: 'app-pob-upgrade',
  imports: [TPipe, IconComponent, FormsModule, NgTemplateOutlet, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pob-upgrade.component.html',
  styleUrl: './pob-upgrade.component.scss',
})
export class PobUpgradeComponent implements OnInit, OnDestroy {
  readonly testItem = output<string>();
  protected readonly maxConstraints = MAX_CONSTRAINTS;
  protected readonly groupIcon = GROUP_ICON;

  // Lives in a service, so the search stays when the sub-tab or the tab changes.
  private readonly store = inject(PobUpgradeStore);
  protected readonly pob = inject(PobService);
  protected readonly trade = inject(WaystoneTradeService);
  private readonly data = inject(DataService);
  private readonly i18n = inject(I18n);

  protected readonly guideOptions = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('pob.up.guide.none') },
    ...this.guideCandidates().map((p) => ({ value: p.id, label: p.name })),
  ]);
  protected readonly guideCandidates = computed(() => {
    const current = this.pob.activeProfile();
    return this.pob.guideProfiles().filter((p) => p.xmlPath && p.xmlPath !== current?.xmlPath);
  });
  protected readonly guideId = computed(() => {
    const id = this.pob.activeProfile()?.guideProfileId;
    return id && this.guideCandidates().some((p) => p.id === id) ? id : '';
  });
  protected readonly checkingGuide = signal(false);
  private readonly guideCheck = signal<{ profileId: string; candidateIds: string[]; suggestedId?: string; failed?: boolean } | null>(null);
  protected readonly guideCheckResult = computed(() => {
    const check = this.guideCheck();
    const ids = this.guideCandidates().map((p) => p.id);
    if (check && check.profileId === this.pob.activeProfile()?.id &&
        check.candidateIds.length === ids.length && ids.every((id) => check.candidateIds.includes(id))) {
      return check;
    }
    return null;
  });
  protected readonly suggestedGuide = computed(() =>
    this.guideCandidates().find((p) => p.id === this.guideCheckResult()?.suggestedId),
  );

  protected setGuide(value: string | number): void {
    const current = this.pob.activeProfile();
    if (!current) return;
    this.pob.updateGuide(current.id, String(value));
    this.guideCheck.set(null);
  }

  protected async suggestGuide(): Promise<void> {
    const current = this.pob.activeProfile();
    const candidates = this.guideCandidates();
    if (!current || !candidates.length || this.checkingGuide()) return;
    const candidateIds = candidates.map((p) => p.id);
    this.checkingGuide.set(true);
    this.guideCheck.set(null);
    try {
      const build = await this.pob.buildData(current.id);
      if (!build.ok || build.data.profileId !== current.id) throw new Error('Could not read current build');
      const matches: { id: string; score: number }[] = [];
      let failed = false;
      for (const candidate of candidates) {
        const guide = await this.pob.buildData(candidate.id);
        if (!guide.ok || guide.data.profileId !== candidate.id) {
          failed = true;
          continue;
        }
        const score = guideSimilarity(build.data, guide.data);
        if (score > 0) matches.push({ id: candidate.id, score });
      }
      matches.sort((a, b) => b.score - a.score);
      const [best, next] = matches;
      const suggestedId = best && (!next || best.score - next.score >= 0.1) ? best.id : undefined;
      this.guideCheck.set({ profileId: current.id, candidateIds, suggestedId, failed });
    } catch {
      this.guideCheck.set({ profileId: current.id, candidateIds, failed: true });
    } finally {
      this.checkingGuide.set(false);
    }
  }

  protected readonly comparingGear = signal(false);
  private readonly gearComparison = signal<{
    key: string;
    slots: GearDifference[];
    missingGems?: string[];
    gemSteps?: GemStep[];
    missingPassives?: number;
    failed?: boolean;
  } | null>(null);
  protected readonly currentGearComparison = computed(() => {
    const comparison = this.gearComparison();
    return comparison?.key === this.gearKey() ? comparison : null;
  });
  protected readonly gearDifferences = computed(() => this.currentGearComparison()?.slots ?? []);
  protected readonly mobalyticsVariant = computed(() => {
    const source = this.pob.activeProfile()?.mobalyticsGuide;
    return source?.variantIndex === undefined ? undefined : source.variants?.[source.variantIndex];
  });

  private gearKey(): string {
    const guide = this.guideCandidates().find((p) => p.id === this.guideId());
    const mobalytics = this.pob.activeProfile()?.mobalyticsGuide;
    if (this.mobalyticsVariant()) return JSON.stringify([this.profileKey(), mobalytics]);
    return guide ? JSON.stringify([this.profileKey(), guide.id, guide.xmlPath, guide.itemSetId, guide.treeSetId, guide.loadoutId]) : '';
  }

  protected async compareGuideGear(): Promise<void> {
    const guide = this.guideCandidates().find((p) => p.id === this.guideId());
    const current = this.pob.activeProfile();
    const variant = this.mobalyticsVariant();
    if (!current || (!guide && !variant) || this.comparingGear() || this.searching()) return;
    const key = this.gearKey();
    const currentOpts = this.buildOpts(current);
    this.comparingGear.set(true);
    this.gearComparison.set(null);
    try {
      if (variant) {
        await this.compareMobalytics(current, variant, key);
        return;
      }
      if (!guide) return;
      const target = await bridge.pobTrader.getMeta(this.buildOpts(guide));
      if (key !== this.gearKey()) return;
      const actual = await bridge.pobTrader.getMeta(currentOpts);
      if (key !== this.gearKey()) return;
      if (!target.ok || !actual.ok) {
        this.gearComparison.set({ key, slots: [], failed: true });
        return;
      }
      const slots = this.compareGear(actual.data, target.data);
      const profiles = await Promise.allSettled([this.pob.buildData(current.id), this.pob.buildData(guide.id)]);
      if (key !== this.gearKey()) return;
      const [currentData, guideData] = profiles.map((result) =>
        result.status === 'fulfilled' && result.value.ok ? result.value.data : undefined,
      );
      const progression = currentData?.profileId === current.id && guideData?.profileId === guide.id
        ? this.compareProgression(currentData, guideData, actual.data.build_meta, target.data.build_meta)
        : {};
      this.gearComparison.set({ key, slots, ...progression });
    } catch {
      this.gearComparison.set({ key, slots: [], failed: true });
    } finally {
      this.comparingGear.set(false);
    }
  }

  private async compareMobalytics(current: PobBuildProfile, variant: MobalyticsVariant, key: string): Promise<void> {
    const actual = await bridge.pobTrader.getMeta(this.buildOpts(current));
    if (!actual.ok) {
      if (key === this.gearKey()) this.gearComparison.set({ key, slots: [], failed: true });
      return;
    }
    const targets = variant.items.flatMap((item) => {
      if (/^Flask /.test(item.slot)) return [];
      const slot = actual.data.slots.find((entry) => entry.slot_name === item.slot && !entry.is_jewel);
      if (!slot) return [];
      const target: PobTraderItemSummary = {
        name: item.uniqueName, title: item.uniqueName, base_name: item.baseName,
        rarity: item.uniqueName ? 'UNIQUE' : 'RARE', raw: '', type: '',
      };
      const equipped = slot.equipped;
      if (equipped?.rarity === 'UNIQUE' && item.uniqueName === this.guideItemName(equipped)) return [];
      const priority = !equipped ? 0 : item.uniqueName ? 1 : equipped.base_name !== item.baseName ? 2 : 3;
      return [{ slot, target, priority, modifiers: item.modifiers }];
    });
    const slots = [...new Map(targets.map((item) => [item.slot.slot_name, item])).values()]
      .sort((first, second) => first.priority - second.priority);
    const [build, gemInfo] = await Promise.all([this.pob.buildData(current.id), this.pob.gemsInfo()]);
    if (key !== this.gearKey()) return;
    let missingGems: string[] | undefined;
    let gemSteps: GemStep[] | undefined;
    if (build.ok && build.data.profileId === current.id && gemInfo.ok) {
      const id = actual.data.build_meta.active_skill_set_id;
      const set = build.data.skillSets.find((entry) => id === undefined ? entry.active : entry.id === id);
      const groups = pobGemGroups(set);
      if (groups) gemSteps = gemProgression(groups, mobalyticsGemGroups(variant, gemInfo.data), actual.data.build_meta.main_skill);
      if (set && !variant.skillGroups?.length) {
        const names = new Map(Object.entries(gemInfo.data).map(([name, gem]) => [this.gemKey(gem.gameId || ''), name]));
        const equipped = new Set(set.groups.filter((group) => group.enabled).flatMap((group) =>
          group.gems.filter((gem) => gem.enabled).flatMap((gem) => [gem.name, this.gemKey(gem.gemId)]),
        ));
        missingGems = [...new Set(variant.gems.flatMap((gem) => {
          const id = this.gemKey(gem);
          const name = names.get(id);
          return name && gemInfo.data[name].support && !equipped.has(id) && !equipped.has(name) ? [name] : [];
        }))];
      }
    }
    this.gearComparison.set({ key, slots, missingGems, gemSteps });
  }

  private gemKey(id: string): string {
    return id.split('/').pop() ?? '';
  }

  private compareProgression(
    current: PobBuildData,
    guide: PobBuildData,
    currentMeta: PobTraderMetaData['build_meta'],
    guideMeta: PobTraderMetaData['build_meta'],
  ): { gemSteps?: GemStep[]; missingPassives?: number } {
    const activeGems = (build: PobBuildData, id?: number) =>
      pobGemGroups(build.skillSets.find((entry) => id === undefined ? entry.active : entry.id === id));
    const currentGems = activeGems(current, currentMeta.active_skill_set_id);
    const guideGems = activeGems(guide, guideMeta.active_skill_set_id);
    const gemSteps = currentGems && guideGems
      ? gemProgression(currentGems, guideGems, guideMeta.main_skill || currentMeta.main_skill)
      : undefined;

    const activeTree = (build: PobBuildData, id?: number) =>
      build.treeSpecs.find((tree) => id === undefined ? tree.active : tree.id === id);
    const currentTree = activeTree(current, currentMeta.active_tree_set_id);
    const guideTree = activeTree(guide, guideMeta.active_tree_set_id);
    const allocated = new Set(currentTree?.nodes);
    const compatibleTree = currentTree?.treeVersion && guideTree?.treeVersion === currentTree.treeVersion
      && guideTree.classId === currentTree.classId;
    const missingPassives = compatibleTree ? guideTree.nodes.filter((node) => !allocated.has(node)).length : undefined;
    return { gemSteps, missingPassives };
  }

  private compareGear(current: PobTraderMetaData, guide: PobTraderMetaData): GearDifference[] {
    const actualSlots = new Map(current.slots.filter((slot) => !slot.is_jewel).map((slot) => [slot.slot_name, slot]));
    const differences: GearDifference[] = [];
    for (const guideSlot of guide.slots) {
      const slot = actualSlots.get(guideSlot.slot_name);
      const target = guideSlot.equipped;
      if (guideSlot.is_jewel || !slot || !target?.base_name ||
          (target.rarity === 'UNIQUE' && !(target.name || target.title))) continue;
      const equipped = slot.equipped;
      if (equipped?.raw && equipped.raw === target.raw) continue;
      const unique = target.rarity === 'UNIQUE';
      const sameUnique = unique && equipped?.rarity === 'UNIQUE' &&
        this.guideItemName(equipped) === this.guideItemName(target);
      if (sameUnique) continue;
      const priority = !equipped ? 0 : unique ? 1 : equipped.base_name !== target.base_name ? 2 : 3;
      differences.push({ slot, target, priority });
    }
    return differences.sort((a, b) => a.priority - b.priority);
  }

  protected guideItemName(item: PobTraderItemSummary): string {
    return item.rarity === 'UNIQUE' ? item.name || item.title : item.base_name;
  }

  protected async searchGuideItem(difference: GearDifference): Promise<void> {
    if (this.comparingGear() || this.searching()) return;
    if (this.slotValue() !== difference.slot.slot_name) this.onSlotChange(difference.slot.slot_name);
    else this.clearTempBaseline();
    await this.runSearch(difference);
  }

  private handlingIncoming = false;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly auth = signal<TradeAuthState>({ loggedIn: false, account: '' });
  protected readonly authBusy = signal(false);
  protected readonly meta = this.store.meta;
  protected readonly slotMods = this.store.slotMods;
  protected readonly loadingMeta = this.store.loadingMeta;
  protected readonly searching = this.store.searching;
  protected readonly progress = this.store.progress;
  protected readonly error = this.store.error;
  protected readonly notice = signal('');
  readonly openBuilds = output<void>();

  // Memory only: the build file is never changed.
  protected readonly tempBaselineRaw = this.store.tempBaselineRaw;
  protected readonly tempBaselineLabel = this.store.tempBaselineLabel;
  protected readonly itemNotice = this.store.itemNotice;
  protected readonly detectedNotice = this.store.detectedNotice;

  protected readonly selectedSlot = this.store.selectedSlot;
  protected readonly selectedNodeId = this.store.selectedNodeId;
  protected readonly leagueChoice = this.store.leagueChoice;
  protected readonly tradeType = this.store.tradeType;
  protected readonly fetchPages = this.store.fetchPages;
  protected readonly sortMode = this.store.sortMode;
  protected readonly maxPrice = this.store.maxPrice;
  protected readonly maxPriceType = this.store.maxPriceType;

  protected readonly advancedOpen = this.store.advancedOpen;
  protected readonly weightsOpen = this.store.weightsOpen;
  protected readonly statWeights = this.store.statWeights;
  protected readonly addStatKey = signal('');
  protected readonly minWeight = this.store.minWeight;
  protected readonly maxLevel = this.store.maxLevel;
  protected readonly minSockets = this.store.minSockets;
  protected readonly includeCorrupted = this.store.includeCorrupted;
  protected readonly includeMirrored = this.store.includeMirrored;
  protected readonly augmentBehaviour = this.store.augmentBehaviour;
  protected readonly anointBehaviour = this.store.anointBehaviour;
  protected readonly jewelType = this.store.jewelType;

  protected readonly modCandidate = signal('');
  protected readonly modMin = signal<number | null>(null);
  protected readonly requiredMods = this.store.requiredMods;
  protected readonly blockedMods = this.store.blockedMods;
  protected readonly pasteUrl = this.store.pasteUrl;

  protected readonly result = this.store.result;
  protected readonly selectedId = this.store.selectedId;

  protected readonly league = computed(() => this.leagueChoice() || this.trade.league());

  protected readonly activeSlot = computed<PobTraderSlotInfo | null>(() => {
    const slots = this.meta()?.slots ?? [];
    const nid = this.selectedNodeId();
    if (nid !== null) return slots.find((s) => s.node_id === nid) ?? null;
    const name = this.selectedSlot();
    return slots.find((s) => s.slot_name === name && !s.node_id) ?? slots.find((s) => s.supported) ?? null;
  });

  protected readonly slotOptions = computed<SelectOption[]>(() =>
    (this.meta()?.slots ?? [])
      .filter((s) => s.supported)
      .map((s) => {
        const eq = this.itemName(s.equipped?.name || s.equipped?.base_name || '');
        const label = this.slotName(s);
        return { value: s.node_id ? `node:${s.node_id}` : s.slot_name, label: eq ? `${label} — ${eq}` : label };
      }),
  );

  protected readonly slotValue = computed(() => {
    const nid = this.selectedNodeId();
    return nid !== null ? `node:${nid}` : this.activeSlot()?.slot_name || this.selectedSlot();
  });

  protected readonly leagueOptions = computed<SelectOption[]>(() => {
    const cur = this.league();
    const opts = this.trade.leagues().map((l) => ({ value: l.id, label: l.text }));
    return opts.some((o) => o.value === cur) ? opts : [{ value: cur, label: cur }, ...opts];
  });

  protected readonly tradeTypeOptions = computed<SelectOption[]>(() =>
    (['securable', 'available', 'online', 'any'] as const).map((v) => ({ value: v, label: this.i18n.t('price.listing.' + v) })),
  );

  protected readonly sortOptions = computed<SelectOption[]>(() =>
    (['statValue', 'statValuePrice', 'price', 'dps', 'ehp', 'weight'] as const).map((v) => ({ value: v, label: this.i18n.t('pob.up.sort.' + v) })),
  );

  // Empty = the site's default (any currency).
  protected readonly currencyOptions = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('pob.up.anyCurrency') },
    ...this.trade.currencies().map((c) => ({ value: c.id, label: this.data.gameName(c.text), image: this.trade.currencyImage(c) })),
  ]);

  protected readonly behaviourOptions = computed<SelectOption[]>(() =>
    (['Keep', 'Copy Current', 'Remove'] as const).map((v) => ({ value: v, label: this.i18n.t('pob.up.beh.' + v.split(' ')[0].toLowerCase()) })),
  );

  protected readonly jewelTypeOptions = computed<SelectOption[]>(() => [
    { value: 'Base', label: this.i18n.t('pob.up.jewel.base') },
    { value: 'Radius', label: this.i18n.t('pob.up.jewel.radius') },
  ]);

  protected readonly statOptions = computed<SelectOption[]>(() => {
    const used = new Set(this.statWeights().map((s) => s.stat));
    return (this.meta()?.power_stats ?? []).filter((s) => !used.has(s.stat)).map((s) => ({ value: s.stat, label: this.statLabel(s.stat, s.label) }));
  });

  protected readonly modOptions = computed<SelectOption[]>(() =>
    this.slotMods().map((m) => ({ value: m.id, label: m.mod_type !== 'Explicit' ? `${m.text} (${this.modTypeLabel(m.mod_type)})` : m.text })),
  );

  protected readonly items = computed<PobTraderResultItem[]>(() => {
    const list = [...(this.result()?.items ?? [])];
    switch (this.sortMode()) {
      case 'weight':
        return list;
      case 'dps':
        return list.sort((a, b) => b.dps_pct - a.dps_pct || b.stat_value - a.stat_value);
      case 'ehp':
        return list.sort((a, b) => b.ehp_pct - a.ehp_pct || b.stat_value - a.stat_value);
      case 'price':
        return list.sort((a, b) => (a.price_div ?? Infinity) - (b.price_div ?? Infinity) || b.stat_value - a.stat_value);
      case 'statValuePrice': {
        // PoB2's "value for money": a small penalty per order of magnitude of the price in Divine.
        const score = (x: PobTraderResultItem) => (x.price_div && x.price_div > 0 ? x.stat_value - 0.1 * Math.log10(Math.max(x.price_div, 1e-4)) : x.stat_value - 10);
        return list.sort((a, b) => score(b) - score(a));
      }
      default:
        return list.sort((a, b) => b.stat_value - a.stat_value);
    }
  });

  protected readonly active = computed<PobTraderResultItem | null>(() => {
    const list = this.items();
    return list.find((x) => x.id === this.selectedId()) ?? list[0] ?? null;
  });

  protected readonly activeGroups = computed(() => {
    const item = this.active();
    return item ? groupPobLines(pobLines(item.compare_lines, this.i18n.locale())) : [];
  });

  protected readonly activeTone = computed(() => {
    const s = this.active()?.score_percent ?? 0;
    if (s > 0.05) return 'good';
    if (s < -0.05) return 'bad';
    return 'mid';
  });

  protected readonly progressText = computed(() => {
    const p = this.progress();
    if (p?.stage === 'fetching') return this.i18n.t('pob.up.prog.fetching', { page: p.page ?? 1, pages: p.pages ?? 1 });
    if (p?.stage === 'evaluating') return this.i18n.t('pob.up.prog.evaluating', { n: p.count ?? 0 });
    if (p?.stage === 'searching') return this.i18n.t('pob.up.prog.searching');
    return this.i18n.t('pob.up.prog.weights');
  });

  protected readonly progressRatio = computed(() => {
    const p = this.progress();
    if (!p) return 0;
    if (p.stage === 'weights') return 0.08;
    if (p.stage === 'searching') return 0.2;
    if (p.stage === 'fetching') return 0.2 + 0.7 * ((p.page ?? 1) / Math.max(1, p.pages ?? 1));
    return 0.95;
  });

  constructor() {
    effect(() => {
      if (this.result()?.guideTarget && this.store.resultGuideKey !== this.gearKey()) {
        this.result.set(null);
      }
    });
    effect(() => {
      const prof = this.pob.activeProfile();
      const loaded = this.pob.loadedBuild();
      if (!prof?.xmlPath || !loaded || this.handlingIncoming) return;
      const key = this.profileKey();
      if (key !== this.store.lastMetaKey) {
        this.store.lastMetaKey = key;
        this.result.set(null);
        void this.loadMeta();
      }
    });
    effect(() => {
      const pending = this.pob.pendingTradeItem();
      if (!pending) return;
      this.pob.clearPendingTradeItem();
      void this.handleIncomingItem(pending.raw);
    });
  }

  ngOnInit(): void {
    void this.trade.load();
    void this.loadAuth(false);
  }

  ngOnDestroy(): void {
    clearTimeout(this.noticeTimer);
  }

  protected slotName(s: PobTraderSlotInfo | null): string {
    return s ? slotLabel(this.i18n, s.label || s.slot_name) : '';
  }

  protected resultSlotName(slot: string): string {
    return slotLabel(this.i18n, slot);
  }

  protected statLabel(stat: string, fallback: string): string {
    const key = 'pob.up.stat.' + stat;
    const t = this.i18n.t(key);
    return t === key ? fallback : t;
  }

  protected itemName(en: string): string {
    return en ? this.data.gameName(en) : '';
  }

  protected modTypeLabel(type: string): string {
    const key = 'pob.up.modType.' + type.toLowerCase();
    const t = this.i18n.t(key);
    return t === key ? type : t;
  }

  protected fmtPct(v: number): string {
    if (!Number.isFinite(v)) return '0%';
    const n = Math.abs(v).toLocaleString(this.i18n.locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return `${v > 0 ? '+' : v < 0 ? '−' : ''}${n}%`;
  }

  protected fmtNum(v: number, digits = 2): string {
    return Number.isFinite(v) ? v.toLocaleString(this.i18n.locale(), { maximumFractionDigits: digits }) : '0';
  }

  // The PoB2 engine answers in English, so known codes get the interface text; TRADER_ERROR messages are already localized.
  private errorText(res: { error: string; code?: string }): string {
    const code = res.code || '';
    if (code === 'TRADER_ERROR') return res.error;
    for (const key of [`pob.up.err.${code}`, `compare.err.${code}.body`]) {
      const t = this.i18n.t(key);
      if (code && t !== key) return t;
    }
    return this.i18n.t('pob.up.err.generic', { msg: res.error });
  }

  private failed(err: unknown): void {
    this.error.set(this.errorText({ error: err instanceof Error ? err.message : String(err) }));
  }

  protected pricePart(it: PobTraderResultItem): { amount: string; img: string; name: string } | null {
    if (it.price_amount === null || !it.price_currency) return null;
    const cur = this.trade.currencies().find((c) => c.id === it.price_currency);
    return {
      amount: this.fmtNum(it.price_amount),
      img: cur ? this.trade.currencyImage(cur) : '',
      name: cur ? this.data.gameName(cur.text) : it.price_currency,
    };
  }

  protected readonly weightsSummary = computed(() =>
    this.statWeights()
      .map((w) => `${this.statLabel(w.stat, w.label)} ${this.fmtNum(w.weightMult)}`)
      .join(' · '),
  );

  private async loadAuth(force: boolean): Promise<void> {
    const r = await bridge.price.authStatus(force).catch(() => null);
    if (r?.ok) this.auth.set(r.data);
  }

  protected async login(): Promise<void> {
    this.authBusy.set(true);
    try {
      const r = await bridge.price.login();
      if (r.ok) this.auth.set(r.data);
      else this.error.set(r.error);
    } catch (err) {
      this.failed(err);
    } finally {
      this.authBusy.set(false);
    }
  }

  private profileKey(): string {
    const p = this.pob.activeProfile();
    return p ? `${p.id}|${p.xmlPath}|${p.context}|${p.itemSetId ?? ''}|${p.treeSetId ?? ''}|${p.loadoutId ?? ''}|${this.pob.loadedBuild()?.build.level ?? ''}` : '';
  }

  private buildOpts(prof: PobBuildProfile | null = this.pob.activeProfile()) {
    return {
      buildPath: prof?.xmlPath,
      pobPath: this.pob.pobConfig().pobPath || undefined,
      context: prof?.context,
      itemSet: prof?.itemSetId || '',
      treeSet: prof?.treeSetId || '',
      loadout: prof?.loadoutId || '',
    };
  }

  protected async loadMeta(): Promise<void> {
    if (!this.pob.activeProfile()?.xmlPath) return;
    this.loadingMeta.set(true);
    this.error.set('');
    const forKey = this.profileKey();
    try {
      const res = await bridge.pobTrader.getMeta(this.buildOpts());
      // Another build was chosen while this one loaded: its own request fills the screen.
      if (forKey !== this.profileKey()) return;
      if (!res.ok) {
        this.error.set(this.errorText(res));
        return;
      }
      this.meta.set(res.data);
      const cur = this.activeSlot();
      if (!cur?.supported) {
        const supported = res.data.slots.filter((s) => s.supported);
        const first = supported.find((s) => s.slot_name.startsWith('Weapon 1')) ?? supported[0];
        if (first) {
          this.selectedSlot.set(first.slot_name);
          this.selectedNodeId.set(first.node_id ?? null);
        }
      }
      this.store.lastModsKey = '';
      if (this.advancedOpen()) void this.loadSlotMods();
    } catch (err) {
      this.failed(err);
    } finally {
      this.loadingMeta.set(false);
    }
  }

  private async loadSlotMods(): Promise<void> {
    const slot = this.activeSlot();
    if (!this.pob.activeProfile()?.xmlPath || !slot) return;
    const baseline = this.tempBaselineRaw();
    const key = `${slot.slot_name}|${slot.node_id ?? ''}|${this.jewelType()}|${baseline.length}`;
    if (key === this.store.lastModsKey) return;
    this.store.lastModsKey = key;
    const o = this.buildOpts();
    const res = await bridge.pobTrader
      .listSlotMods({
        buildPath: o.buildPath,
        pobPath: o.pobPath,
        slotName: slot.slot_name,
        nodeId: slot.node_id ?? undefined,
        jewelType: this.jewelType(),
        baselineItemRaw: baseline || undefined,
      })
      .catch((err: unknown) => ({ ok: false as const, error: String(err) }));
    if (key !== this.store.lastModsKey) return;
    if (res.ok) this.slotMods.set(res.data.mods);
    else this.store.lastModsKey = '';
  }

  private async handleIncomingItem(raw: string): Promise<void> {
    this.error.set('');
    this.itemNotice.set('');
    this.detectedNotice.set('');
    if (!this.pob.activeProfile()?.xmlPath) {
      this.itemNotice.set(this.i18n.t('pob.up.fromItem.noBuild'));
      return;
    }
    this.handlingIncoming = true;
    this.loadingMeta.set(true);
    try {
      if (!this.pob.loadedBuild()) await this.pob.loadActiveProfile();
      if (!this.meta() || this.store.lastMetaKey !== this.profileKey()) {
        this.store.lastMetaKey = this.profileKey();
        await this.loadMeta();
      }
      const det = await bridge.pobTrader.detectSlot({ ...this.buildOpts(), itemRaw: raw });
      if (!det.ok) {
        this.error.set(this.errorText(det));
        return;
      }
      const d = det.data;
      if (!d.matched || !d.slot_name) {
        const label = this.itemName(d.item?.name || d.item?.base_name || d.item_name || '') || d.item_class || '—';
        this.itemNotice.set(this.i18n.t('pob.up.fromItem.notEquippable', { item: label }));
        return;
      }
      this.selectedSlot.set(d.slot_name);
      this.selectedNodeId.set(d.node_id ?? null);
      this.jewelType.set(d.jewel_type || 'Base');
      this.requiredMods.set([]);
      this.blockedMods.set([]);
      this.store.lastModsKey = '';
      const name = this.itemName(d.item?.name || '');
      const base = this.itemName(d.item?.base_name || '');
      this.tempBaselineRaw.set(d.needs_temp_baseline && d.item ? raw : '');
      this.tempBaselineLabel.set(d.needs_temp_baseline && d.item ? (name && base && name !== base ? `${name}, ${base}` : name || base) : '');
      this.detectedNotice.set(this.i18n.t('pob.up.fromItem.detected', { slot: this.slotName(this.activeSlot()) || d.slot_label || d.slot_name }));
      if (this.advancedOpen()) void this.loadSlotMods();
    } catch (err) {
      this.failed(err);
      return;
    } finally {
      this.loadingMeta.set(false);
      this.handlingIncoming = false;
    }
    await this.runSearch();
  }

  protected clearTempBaseline(): void {
    this.tempBaselineRaw.set('');
    this.tempBaselineLabel.set('');
    this.detectedNotice.set('');
    this.store.lastModsKey = '';
    if (this.advancedOpen()) void this.loadSlotMods();
  }

  protected onSlotChange(val: string): void {
    if (val.startsWith('node:')) {
      const nid = Number(val.slice(5));
      const found = this.meta()?.slots.find((s) => s.node_id === nid);
      this.selectedNodeId.set(nid);
      if (found) this.selectedSlot.set(found.slot_name);
    } else {
      this.selectedNodeId.set(null);
      this.selectedSlot.set(val);
    }
    this.tempBaselineRaw.set('');
    this.tempBaselineLabel.set('');
    this.itemNotice.set('');
    this.detectedNotice.set('');
    this.requiredMods.set([]);
    this.blockedMods.set([]);
    this.store.lastModsKey = '';
    if (this.advancedOpen()) void this.loadSlotMods();
  }

  protected toggleAdvanced(): void {
    this.advancedOpen.update((v) => !v);
    if (this.advancedOpen()) void this.loadSlotMods();
  }

  protected setJewelType(val: 'Base' | 'Radius'): void {
    this.jewelType.set(val);
    this.store.lastModsKey = '';
    void this.loadSlotMods();
  }

  protected setPages(v: unknown): void {
    this.fetchPages.set(Math.max(1, Math.min(MAX_PAGES, Math.round(Number(v)) || MAX_PAGES)));
  }

  protected numOrNull(v: unknown): number | null {
    const n = Number(v);
    return v === '' || v === null || v === undefined || !Number.isFinite(n) ? null : n;
  }

  protected setWeight(stat: string, v: unknown): void {
    const val = Math.max(0, Math.min(5, Number(v) || 0));
    this.statWeights.update((list) => list.map((s) => (s.stat === stat ? { ...s, weightMult: val } : s)));
  }

  protected removeWeight(stat: string): void {
    this.statWeights.update((list) => (list.length > 1 ? list.filter((s) => s.stat !== stat) : list));
  }

  protected addWeight(): void {
    const def = this.meta()?.power_stats.find((s) => s.stat === this.addStatKey());
    if (!def) return;
    this.statWeights.update((list) => [...list, { stat: def.stat, label: def.label, weightMult: 0.5 }]);
    this.addStatKey.set('');
  }

  protected resetWeights(): void {
    this.statWeights.set(DEFAULT_WEIGHTS);
  }

  protected useBuildLevel(): void {
    const lvl = this.meta()?.build_meta?.level;
    if (lvl && lvl > 0) this.maxLevel.set(lvl);
  }

  protected addConstraint(kind: 'required' | 'blocked'): void {
    const id = this.modCandidate();
    const target = kind === 'required' ? this.requiredMods : this.blockedMods;
    if (!id || target().length >= MAX_CONSTRAINTS || target().some((m) => m.id === id)) return;
    const mod = this.slotMods().find((m) => m.id === id);
    target.update((list) => [...list, { id, text: mod?.text || id, min: this.modMin() }]);
    this.modCandidate.set('');
    this.modMin.set(null);
  }

  protected removeConstraint(kind: 'required' | 'blocked', id: string): void {
    (kind === 'required' ? this.requiredMods : this.blockedMods).update((list) => list.filter((m) => m.id !== id));
  }

  protected async runSearch(difference?: GearDifference): Promise<void> {
    const slot = difference?.slot ?? this.activeSlot();
    if (!this.pob.activeProfile()?.xmlPath || !slot || this.searching() || this.comparingGear()) return;
    const target = difference?.target;
    const guideTarget = target ? {
      baseName: target.base_name,
      uniqueName: target.rarity === 'UNIQUE' ? this.guideItemName(target) : undefined,
    } : undefined;
    const positive = (v: number | null) => (v && v > 0 ? v : null);
    await this.run(() =>
      bridge.pobTrader.searchUpgrades({
        ...this.buildOpts(),
        slotName: slot.slot_name,
        nodeId: slot.node_id ?? undefined,
        jewelType: this.jewelType(),
        league: this.league(),
        tradeType: this.tradeType(),
        fetchPages: this.fetchPages(),
        adjustWeight: true,
        guideTarget,
        statWeights: this.statWeights(),
        includeCorrupted: this.includeCorrupted(),
        includeMirrored: this.includeMirrored(),
        includeRunes: this.augmentBehaviour() === 'Keep',
        augmentBehaviour: this.augmentBehaviour(),
        anointBehaviour: this.anointBehaviour(),
        maxPrice: positive(this.maxPrice()),
        maxPriceType: this.maxPriceType() || null,
        maxLevel: positive(this.maxLevel()),
        sockets: positive(this.minSockets()),
        minWeight: this.minWeight(),
        requiredMods: this.requiredMods(),
        blockedMods: this.blockedMods(),
        baselineItemRaw: guideTarget ? undefined : this.tempBaselineRaw() || undefined,
      }),
      guideTarget ? this.gearKey() : undefined,
    );
  }

  protected async runUrlSearch(): Promise<void> {
    const slot = this.activeSlot();
    const url = this.pasteUrl().trim();
    if (!this.pob.activeProfile()?.xmlPath || !slot || !url || this.searching() || this.comparingGear()) return;
    if (!/^https:\/\/(www\.|br\.)?pathofexile\.com\/trade2\/search\//i.test(url)) {
      this.error.set(this.i18n.t('pob.up.url.invalid'));
      return;
    }
    await this.run(() =>
      bridge.pobTrader.evaluateUrl({
        ...this.buildOpts(),
        url,
        league: this.league(),
        fetchPages: this.fetchPages(),
        slotName: slot.slot_name,
        nodeId: slot.node_id ?? undefined,
        statWeights: this.statWeights(),
        augmentBehaviour: this.augmentBehaviour(),
        anointBehaviour: this.anointBehaviour(),
        baselineItemRaw: this.tempBaselineRaw() || undefined,
      }),
    );
  }

  private async run(
    call: () => Promise<{ ok: true; data: PobTraderSearchResult } | { ok: false; error: string }>,
    guideKey?: string,
  ): Promise<void> {
    this.searching.set(true);
    this.error.set('');
    this.progress.set({ stage: 'weights' });
    const startedFor = this.profileKey();
    try {
      const res = await call();
      // The player switched build or set while searching: this result belongs to the old one.
      if (this.profileKey() !== startedFor || (guideKey && guideKey !== this.gearKey())) return;
      if (!res.ok) {
        this.error.set(this.errorText(res));
        return;
      }
      if (res.data.sessionExpired) void this.loadAuth(true);
      this.store.resultGuideKey = guideKey;
      this.result.set(res.data);
      this.selectedId.set(this.items()[0]?.id ?? '');
    } catch (err) {
      this.failed(err);
    } finally {
      this.searching.set(false);
      this.progress.set(null);
    }
  }

  protected openListing(it: PobTraderResultItem): void {
    const url = it.exact_search_url || this.result()?.fullTradeUrl;
    if (url) void bridge.files.openExternal(tradeSiteUrl(url, this.data.namesMode()));
  }

  protected copyWhisper(it: PobTraderResultItem): void {
    if (!it.whisper) return;
    void bridge.clipboard.write(it.whisper);
    this.flash(this.i18n.t('pob.up.copied.whisper'));
  }

  protected copyItem(it: PobTraderResultItem): void {
    if (!it.item_raw) return;
    void bridge.clipboard.write(it.item_raw);
    this.flash(this.i18n.t('pob.up.copied.item'));
  }

  protected openFullSearch(): void {
    const url = this.result()?.fullTradeUrl;
    if (url) void bridge.files.openExternal(tradeSiteUrl(url, this.data.namesMode()));
  }

  protected copyFullSearch(): void {
    const url = this.result()?.fullTradeUrl;
    if (!url) return;
    void bridge.clipboard.write(url);
    this.flash(this.i18n.t('pob.up.copied.link'));
  }

  private flash(msg: string): void {
    this.notice.set(msg);
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => this.notice.set(''), NOTICE_MS);
  }
}
