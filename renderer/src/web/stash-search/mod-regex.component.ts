import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, input, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { I18n, TPipe } from '../i18n/i18n';
import type { SavedString } from '../background/models';
import { IconComponent } from '../ui/icon.component';
import { PageHeadComponent, PageHeadTab } from '../ui/page-head.component';
import { SelectComponent, SelectOption } from '../ui/select.component';
import { CLASS_ICON, SEARCH_LIMIT } from './regex';
import { RegexSumBarComponent, SumChip } from './regex-sum-bar.component';
import { RegexBase, StatLine, buildModSearch, hasMin, matchingBases, modTokens, numberAtLeast, statLines } from './mod-regex';
import { ModKind, ModRegexStore, emptySelection } from './mod-regex.store';
import { ModRegexSavedComponent } from './mod-regex-saved.component';
import { VENDOR_GROUPS, optPattern } from './vendor-regex';
import { BASE_CLASSES } from './base-classes';

const ATTRS = ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int'];
const RARITIES: Record<ModKind, string[]> = { tablet: ['rare', 'magic', 'normal'], relic: [], base: ['rare', 'magic', 'normal'] };

// Like the other builders it only copies the search to the clipboard.
@Component({
  selector: 'app-mod-regex',
  imports: [TPipe, IconComponent, SelectComponent, ModRegexSavedComponent, PageHeadComponent, RegexSumBarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mod-regex.component.html',
  styleUrls: ['./regex-common.scss', './mod-regex.component.scss'],
})
export class ModRegexComponent implements OnInit {
  readonly kind = input.required<ModKind>();

  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  private state = inject(ModRegexStore);

  protected readonly limit = SEARCH_LIMIT;
  protected readonly attrs = ATTRS;
  protected readonly tab = signal<'create' | 'saved'>('create');
  protected readonly tabs: readonly PageHeadTab[] = [
    { id: 'saved', label: 'regex.tab.mine' },
    { id: 'create', label: 'regex.tab.create' },
  ];

  ngOnInit(): void {
    if (this.state.openCreate() !== this.kind() && this.cfg.config().regex.saved.some((s) => s.kind === this.kind())) this.tab.set('saved');
  }

  constructor() {
    effect(() => {
      if (this.state.openCreate() !== this.kind()) return;
      this.state.openCreate.set(null);
      this.saveName.set(this.state.fromSaved()?.name ?? '');
      this.tab.set('create');
    });
  }

  protected readonly sel = computed(() => this.state.selections()[this.kind()]);
  private readonly lang = computed<'en' | 'pt'>(() => (this.cfg.config().ui?.gameNames === 'pt' ? 'pt' : 'en'));
  private readonly fileId = computed(() => (this.kind() === 'base' ? this.sel().cls : this.kind()));
  protected readonly data = computed(() => this.state.data(this.fileId()));

  protected readonly classOptions = computed<SelectOption[]>(() =>
    BASE_CLASSES.map((c) => ({ value: c.id, label: this.lang() === 'pt' ? c.pt : c.en })),
  );

  protected readonly rarities = computed(() => {
    const group = VENDOR_GROUPS.find((g) => g.id === 'rarity');
    return RARITIES[this.kind()].map((id) => group!.options.find((o) => o.id === id)!);
  });

  protected readonly baseIcon = computed(() => (this.kind() === 'base' ? CLASS_ICON[this.sel().cls] || 'bag' : this.kind() === 'tablet' ? 'layers' : 'gem'));

  protected name(o: { en: string; pt: string }): string {
    return this.lang() === 'pt' ? o.pt : o.en;
  }

  protected typeName(b: RegexBase): string {
    return this.name(b)
      .replace(/^Relíquia: |^Tábua (de |do |da )?| (Tablet|Relic)$/g, '')
      .replace(/^./, (c) => c.toUpperCase());
  }

  protected readonly baseQuery = signal('');
  protected readonly hasAttrs = computed(() => this.kind() === 'base' && !!this.data()?.bases.some((b) => b.sub));
  protected readonly usedAttrs = computed(() => ATTRS.filter((a) => this.data()?.bases.some((b) => b.sub === a)));
  protected readonly baseList = computed(() => {
    const q = this.baseQuery().trim().toLowerCase();
    const attr = this.sel().attr;
    return (this.data()?.bases ?? []).filter((b) => (!attr || b.sub === attr) && (!q || this.name(b).toLowerCase().includes(q)));
  });
  private readonly chosenBases = computed(() => {
    const { attr, bases } = this.sel();
    return bases.length ? matchingBases(this.data()?.bases ?? [], bases, attr) : [];
  });

  protected readonly modQuery = signal('');
  private readonly lines = computed(() => {
    const d = this.data();
    return d ? statLines(d) : [];
  });
  private readonly possible = computed(() => {
    const subs = new Set(this.chosenBases().map((b) => b.sub).filter(Boolean));
    if (!subs.size && this.sel().attr) subs.add(this.sel().attr);
    return this.lines().filter((l) => !subs.size || !l.subs.length || l.subs.some((s) => subs.has(s)));
  });
  protected readonly groups = computed(() => {
    const q = this.modQuery().trim().toLowerCase();
    const list = this.possible()
      .filter((l) => !q || l.en.toLowerCase().includes(q) || l.pt.toLowerCase().includes(q))
      .sort((a, b) => this.statName(a).localeCompare(this.statName(b), this.lang()));
    return [1, 2].map((gen) => ({ gen, list: list.filter((l) => l.gen === gen) })).filter((g) => g.list.length);
  });
  protected readonly picked = computed(() => this.possible().filter((l) => l.key in this.sel().mods));

  protected statName(l: StatLine): string {
    return this.name(l);
  }
  protected readonly canMin = hasMin;

  protected readonly needBoth = computed(() => {
    const picked = this.picked();
    return this.sel().mode === 'affix' && picked.length > 0 && !(picked.some((l) => l.gen === 1) && picked.some((l) => l.gen === 2));
  });
  protected readonly failed = computed(() => this.state.failed(this.fileId()));
  protected retry(): void {
    this.state.retry(this.fileId());
  }

  private readonly tokens = computed(() => {
    const d = this.data();
    return d ? modTokens(d, this.lang()) : null;
  });

  protected readonly result = computed(() => {
    const tokens = this.tokens();
    const s = this.sel();
    const kind = this.kind();
    if (!tokens) return { text: '', over: false };
    const lang = this.lang();
    const required: string[] = [];
    const bases = matchingBases(this.data()?.bases ?? [], s.bases, s.attr);
    // An invalid or stale base filter must not degrade into a class-wide search.
    if ((s.attr || s.bases.length) && !bases.length) return { text: '', over: false };
    if (bases.length) {
      const group = s.attr ? tokens.baseGroup(bases) : bases.map((b) => tokens.base(b.en)).join('|');
      if (!group) return { text: '', over: false };
      required.push(group);
    }
    // A base token is only unique inside its class ("gold" is also in other items), so the class always goes along.
    if (kind === 'base') {
      const cls = BASE_CLASSES.find((c) => c.id === s.cls);
      if (cls) required.push(optPattern(cls, lang));
    }
    required.push(this.rarities().filter((r) => s.rarity.includes(r.id)).map((r) => optPattern(r, lang)).join('|'));
    if (kind === 'tablet' && s.minUses > 0) {
      required.push(lang === 'pt' ? `restam ${numberAtLeast(s.minUses)} util` : `${numberAtLeast(s.minUses)} uses rem`);
    }
    if (kind === 'base' && s.minItemLevel > 0) {
      required.push(`${lang === 'pt' ? 'do item: ' : 'm level: '}${numberAtLeast(s.minItemLevel)}`);
    }
    const picked = this.picked().map((l) => ({ key: l.key, gen: l.gen, min: s.mods[l.key] }));
    // "1 of each" needs both sides: with only one, the search would be a plain "any of these".
    if (this.needBoth()) return { text: '', over: false };
    // A class alone (nothing chosen) is not worth a search.
    const something = picked.length || bases.length || s.rarity.length || s.minUses || s.minItemLevel;
    return something ? buildModSearch({ required, picked, mode: s.mode }, tokens) : { text: '', over: false };
  });

  protected setClass(cls: string): void {
    this.state.patch('base', emptySelection(cls));
    this.baseQuery.set('');
    this.modQuery.set('');
  }

  protected toggle(field: 'bases' | 'rarity', id: string): void {
    const list = this.sel()[field];
    this.state.patch(this.kind(), { [field]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] });
  }

  protected setAttr(attr: string): void {
    this.state.patch(this.kind(), { attr, bases: [] });
  }

  protected toggleMod(key: string): void {
    const mods = { ...this.sel().mods };
    if (key in mods) delete mods[key];
    else mods[key] = 0;
    this.state.patch(this.kind(), { mods });
  }

  protected groupOn(list: StatLine[]): boolean {
    return list.length > 0 && list.every((l) => l.key in this.sel().mods);
  }

  // Keeps the minimums already typed.
  protected toggleGroup(list: StatLine[]): void {
    const mods = { ...this.sel().mods };
    if (this.groupOn(list)) list.forEach((l) => delete mods[l.key]);
    else list.forEach((l) => (mods[l.key] ??= 0));
    this.state.patch(this.kind(), { mods });
  }

  protected setMin(key: string, value: string): void {
    this.state.patch(this.kind(), { mods: { ...this.sel().mods, [key]: this.num(value, 9999) } });
  }

  protected setMode(mode: 'any' | 'all' | 'affix'): void {
    this.state.patch(this.kind(), { mode });
  }

  protected setNumber(field: 'minUses' | 'minItemLevel', value: string): void {
    this.state.patch(this.kind(), { [field]: this.num(value, 100) });
  }

  private num(v: string, max: number): number {
    return Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  }

  protected readonly hasSelection = computed(() => {
    const s = this.sel();
    return !!(s.bases.length || s.rarity.length || Object.keys(s.mods).length || s.minUses || s.minItemLevel || s.attr);
  });

  protected reset(): void {
    this.state.patch(this.kind(), emptySelection(this.sel().cls));
    if (this.state.fromSaved()?.kind === this.kind()) this.state.fromSaved.set(null);
    this.saveName.set('');
  }

  protected readonly done = signal<'' | 'copy' | 'save' | 'star'>('');
  protected readonly saveName = signal('');

  private readonly category = computed(() => this.i18n.t('regex.cat.' + this.kind()));

  protected readonly suggestedName = computed(() => {
    const head = this.chosenBases().map((b) => (this.kind() === 'base' ? this.name(b) : this.typeName(b)));
    if (!head.length && this.kind() === 'base') head.push(this.classOptions().find((c) => c.value === this.sel().cls)?.label ?? '');
    if (this.sel().attr && !this.chosenBases().length) head.push(this.i18n.t('regex.mod.attr.' + this.sel().attr));
    const mods = this.picked().map((l) => this.statName(l));
    const short = (l: string[], sep: string) => (l.length > 2 ? `${l.slice(0, 2).join(sep)} +${l.length - 2}` : l.join(sep));
    return [short(head, ', '), short(mods, ' + ')].filter(Boolean).join(' — ').slice(0, 80) || this.category();
  });

  protected readonly chips = computed<SumChip[]>(() => {
    const s = this.sel();
    const min = this.i18n.t('regex.mod.min');
    return [
      ...(s.attr ? [{ id: 'attr', name: this.i18n.t('regex.mod.attr.' + s.attr), eq: true }] : []),
      ...this.chosenBases().map((b) => ({ id: `b:${b.en}`, name: this.kind() === 'base' ? this.name(b) : this.typeName(b), eq: true })),
      ...this.rarities().filter((r) => s.rarity.includes(r.id)).map((r) => ({ id: `r:${r.id}`, name: this.name(r) })),
      ...(s.minUses ? [{ id: 'uses', name: this.i18n.t('regex.sum.uses', { n: s.minUses }) }] : []),
      ...(s.minItemLevel ? [{ id: 'ilvl', name: this.i18n.t('regex.explain.ilvl', { n: s.minItemLevel }) }] : []),
      ...this.picked().map((l) => ({ id: `m:${l.key}`, name: s.mods[l.key] ? `${this.statName(l)} (${min} ${s.mods[l.key]})` : this.statName(l) })),
    ];
  });

  protected readonly countText = computed(() => this.i18n.t('regex.sum.mods', { m: this.picked().length }));

  protected removeChip(id: string): void {
    const [type, ...rest] = id.split(':');
    const key = rest.join(':');
    if (type === 'b') this.toggle('bases', key);
    else if (type === 'r') this.toggle('rarity', key);
    else if (type === 'm') this.toggleMod(key);
    else if (id === 'attr') this.state.patch(this.kind(), { attr: '' });
    else if (id === 'uses') this.state.patch(this.kind(), { minUses: 0 });
    else if (id === 'ilvl') this.state.patch(this.kind(), { minItemLevel: 0 });
  }

  private confirm(which: 'copy' | 'save' | 'star'): void {
    this.done.set(which);
    setTimeout(() => this.done.update((d) => (d === which ? '' : d)), 1800);
  }

  protected async copyNow(): Promise<void> {
    // Over the game limit the search would be cut in the middle of a term and match the wrong items.
    if (!this.result().text || this.result().over) return;
    if (!(await bridge.clipboard.write(this.result().text).catch(() => false))) return;
    this.confirm('copy');
  }

  protected save(fav: boolean): void {
    const text = this.result().text;
    if (!text || this.result().over) return;
    const name = this.saveName().trim() || this.suggestedName();
    const sel = { ...this.sel() };
    // Opened with "Customize": update that search (keeping its star unless "Save and favorite").
    const from = this.state.fromSaved();
    const prev = from?.kind === this.kind() ? this.cfg.config().regex.saved.find((s) => s.id === from.id) : undefined;
    // Saving the same search again updates it; a different one after a save is new (only "Customize" updates whatever changed).
    const fromId = prev && (prev.id !== this.state.justSavedId || prev.variants[0] === text) ? prev.id : null;
    const id = fromId ?? crypto.randomUUID();
    this.cfg.update((c) => {
      const old = c.regex.saved.find((s) => s.id === fromId);
      const item: SavedString = old
        ? { ...old, name, variants: [text], fav: fav || !!old.fav, sel }
        : { id, kind: this.kind(), name, category: this.category(), variants: [text], fav, sel };
      const saved = old ? c.regex.saved.map((s) => (s.id === old.id ? item : s)) : [item, ...c.regex.saved];
      return { ...c, regex: { ...c.regex, saved } };
    });
    this.state.fromSaved.set({ kind: this.kind(), id, name });
    this.state.justSavedId = id;
    this.confirm(fav ? 'star' : 'save');
  }
}
