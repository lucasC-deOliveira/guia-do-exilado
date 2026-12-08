import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DataService } from '../background/data.service';
import { PobService } from '../background/pob.service';
import { slotLabel } from '../compare/compare-text';
import { I18n, TPipe } from '../i18n/i18n';
import { keyLabel } from '../ui/key-label';
import { SelectComponent } from '../ui/select.component';
import { BASE_CLASSES } from './base-classes';
import { guideBaseRegex, guideUniqueRegex } from './guide-regex';
import { ModRegexStore } from './mod-regex.store';
import { optPattern } from './vendor-regex';

interface GuideItem {
  slot: string;
  baseName: string;
  uniqueName: string;
  modifiers: string[];
}

@Component({
  selector: 'app-guide-regex',
  imports: [TPipe, SelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./regex-common.scss'],
  styles: `
    :host { display: block; height: 100%; }
    .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .controls app-select { flex: 0 1 380px; }
    .result { display: grid; gap: 10px; margin-top: 18px; }
    .result + .result { border-top: 1px solid var(--line); padding-top: 18px; }
    .result h3 { margin: 0; }
    fieldset { display: grid; gap: 8px; margin: 0; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; }
    fieldset label { display: flex; align-items: baseline; gap: 8px; cursor: pointer; }
    .mod-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
    .mod-row input[type='number'] { width: 6rem; }
    code { overflow-wrap: anywhere; padding: 12px; border: 1px solid var(--line); border-radius: 8px; user-select: all; }
  `,
  template: `
    <div class="page">
      <h2>{{ 'regex.guide.title' | t }}</h2>
      @if (source(); as guide) {
        <p>{{ guide.label }}</p>
        @if (loading()) {
          <p role="status">{{ 'regex.guide.loading' | t }}</p>
        } @else if (failed()) {
          <p role="status">{{ 'regex.guide.failed' | t }}</p>
          <div><button class="btn" (click)="retry()">{{ 'regex.guide.retry' | t }}</button></div>
        } @else if (items().length) {
          <div class="controls">
            @if (!wholeBuild()) {
              <app-select [options]="options()" [value]="selected()" [label]="'regex.guide.item' | t" [placeholder]="'regex.guide.item' | t" [sort]="false" (valueChange)="select($event)" />
            }
            <button class="btn" (click)="showWholeBuild()">{{ (wholeBuild() ? 'regex.guide.single' : 'regex.guide.whole') | t }}</button>
          </div>
          @for (row of results(); track row.index) {
            <section class="result">
              @if (wholeBuild()) { <h3>{{ row.label }}</h3> }
              @if (row.search; as search) {
                <div class="controls">
                  <button class="btn primary" [disabled]="search.over" (click)="copy(row.index, search.text)">{{ 'regex.copy' | t }}</button>
                  <button class="btn" [disabled]="search.over" (click)="favorite(row.index)">
                    {{ (quickKey() ? 'regex.saved.addF6' : 'regex.saveAndFav') | t: { key: quickKey() } }}
                  </button>
                  @if (notice(); as status) {
                    @if (status.index === row.index) { <span role="status">{{ status.message | t }}</span> }
                  }
                </div>
                <code>{{ search.text }}</code>
                @if (search.over) {
                  <p class="hint" role="status">{{ 'regex.tooLong' | t }}</p>
                }
                @if (search.options.length) {
                  <fieldset>
                    <legend>{{ 'regex.guide.mods' | t }}</legend>
                    @for (mod of search.options; track mod.key) {
                      <div class="mod-row">
                        <label><input type="checkbox" [checked]="mod.included" (change)="toggleMod(row.index, search.options, mod.key)" /> {{ mod.label }}</label>
                        @if (mod.included && mod.canMin) {
                          <label>{{ 'regex.mod.min' | t }}
                            <input type="number" min="0" max="9999" step="1" placeholder="—" [attr.aria-label]="('regex.mod.min' | t) + ' ' + mod.label" [value]="mod.min || ''" (input)="setMinimum(row.index, mod.key, $any($event.target).value)" />
                          </label>
                        }
                      </div>
                    }
                  </fieldset>
                } @else if (!row.unique) {
                  <p class="hint">{{ 'regex.guide.baseOnly' | t }}</p>
                }
              } @else {
                <p class="hint" role="status">{{ (catalogLoading() ? 'regex.guide.loading' : 'regex.guide.unsupported') | t }}</p>
              }
            </section>
          }
        } @else if (guide.pickVariant) {
          <p>{{ 'regex.guide.pickVariant' | t }}</p>
        } @else {
          <p>{{ 'regex.guide.empty' | t }}</p>
        }
      } @else {
        <p>{{ 'regex.guide.missing' | t }}</p>
      }
    </div>
  `,
})
export class GuideRegexComponent {
  private readonly pob = inject(PobService);
  private readonly cfg = inject(ConfigService);
  private readonly data = inject(DataService);
  private readonly store = inject(ModRegexStore);
  private readonly i18n = inject(I18n);
  private readonly revision = signal(0);
  private readonly modSelections = signal<ReadonlyMap<number, ReadonlySet<string>>>(new Map());
  private readonly minimums = signal<ReadonlyMap<number, ReadonlyMap<string, number>>>(new Map());
  private readonly pobPath = computed(() => this.pob.pobConfig().pobPath);

  protected readonly source = computed(() => {
    const current = this.pob.activeProfile();
    if (current?.mobalyticsGuide) {
      const guide = current.mobalyticsGuide;
      const variant = guide.variantIndex === undefined ? undefined : guide.variants?.[guide.variantIndex];
      return {
        key: [current.id, guide.url, guide.variantIndex],
        label: variant ? `${guide.name} · ${variant.name}` : guide.name,
        items: variant?.items ?? [],
        pickVariant: !variant && !!guide.variants?.length,
      };
    }
    const profile = this.pob.guideProfiles().find((guide) => guide.id === current?.guideProfileId && guide.xmlPath);
    if (!profile) return null;
    return {
      key: [current?.id, profile.id, profile.itemSetId, profile.loadoutId],
      label: profile.name,
      buildOptions: {
        buildPath: profile.xmlPath,
        pobPath: this.pobPath() || undefined,
        context: profile.context,
        itemSet: profile.itemSetId || '',
        treeSet: profile.treeSetId || '',
        loadout: profile.loadoutId || '',
      },
    };
    // Saving a favorite clones the config, including unchanged profiles and variants.
  }, { equal: (previous, next) => JSON.stringify(previous) === JSON.stringify(next) });

  protected readonly items = signal<GuideItem[]>([]);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);
  protected readonly selected = signal<number | null>(null);
  protected readonly notice = signal<{ index: number; message: string } | null>(null);
  protected readonly wholeBuild = signal(false);
  protected readonly quickKey = computed(() => keyLabel(this.cfg.config().hotkeys.regexMenu));

  protected readonly options = computed(() => this.items().map((item, index) => ({
    value: index,
    label: `${slotLabel(this.i18n, item.slot)} · ${this.data.gameName(item.uniqueName || item.baseName)}`,
  })));

  private readonly visibleOptions = computed(() => this.wholeBuild() ? this.options() : this.options().filter((option) => option.value === this.selected()));

  private readonly catalog = computed(() => {
    if (!this.visibleOptions().some(({ value }) => !this.items()[value].uniqueName)) return [];
    return BASE_CLASSES.map((cls) => ({ cls, data: this.store.data(cls.id) }));
  });
  protected readonly catalogLoading = computed(() => this.catalog().some(({ cls, data }) => !data && !this.store.failed(cls.id)));
  protected readonly results = computed(() => this.visibleOptions().map(({ value, label }) => {
    const item = this.items()[value];
    return { index: value, label, unique: !!item.uniqueName, search: this.buildSearch(item, value) };
  }));

  private buildSearch(item: GuideItem, index: number) {
    const lang = this.data.namesMode();
    if (item.uniqueName) return guideUniqueRegex(this.data.gameName(item.uniqueName, 'uniques'), lang);
    const matches = this.catalog().flatMap(({ cls, data }) => {
      if (!data) return [];
      const base = data.bases.find((base) => base.en.toLowerCase() === item.baseName.trim().toLowerCase());
      return base ? [{ cls, data, base }] : [];
    });
    if (this.catalogLoading() || matches.length !== 1) return null;
    const { cls, data, base } = matches[0];
    return guideBaseRegex(data, lang, base, optPattern(cls, lang), item.modifiers, this.modSelections().get(index), this.minimums().get(index));
  }

  constructor() {
    effect((onCleanup) => {
      const source = this.source();
      this.revision();
      this.select(null);
      this.wholeBuild.set(false);
      this.modSelections.set(new Map());
      this.minimums.set(new Map());
      this.loading.set(false);
      this.failed.set(false);
      this.items.set((source?.items ?? []).filter((item) => item.uniqueName || item.baseName));
      if (!source?.buildOptions) return;
      let current = true;
      onCleanup(() => { current = false; });
      this.loading.set(true);
      void bridge.pobTrader.getMeta(source.buildOptions).then((result) => {
        if (!current) return;
        if (!result.ok) {
          this.failed.set(true);
          return;
        }
        this.items.set(result.data.slots.flatMap((slot) => {
          const item = slot.equipped;
          if (!item) return [];
          const uniqueName = item.rarity.toUpperCase() === 'UNIQUE' ? item.name || item.title : '';
          if (!uniqueName && !item.base_name) return [];
          return [{ slot: slot.slot_name, baseName: item.base_name, uniqueName, modifiers: (item.raw ?? '').split(/\r?\n/) }];
        }));
      }).catch(() => {
        if (current) this.failed.set(true);
      }).finally(() => {
        if (current) this.loading.set(false);
      });
    });
  }

  protected retry(): void {
    this.revision.update((revision) => revision + 1);
  }

  protected select(index: string | number | null): void {
    this.selected.set(typeof index === 'number' ? index : null);
    this.notice.set(null);
  }

  protected showWholeBuild(): void {
    this.wholeBuild.update((value) => !value);
    this.notice.set(null);
  }

  protected toggleMod(index: number, options: readonly { key: string; included: boolean }[], key: string): void {
    const selected = new Set(options.filter((mod) => mod.included).map((mod) => mod.key));
    if (selected.has(key)) selected.delete(key);
    else selected.add(key);
    this.modSelections.update((selections) => new Map(selections).set(index, selected));
    this.notice.set(null);
  }

  protected setMinimum(index: number, key: string, value: string): void {
    const minimum = Math.min(9999, Math.max(0, Math.trunc(Number(value)) || 0));
    const search = this.results().find((item) => item.index === index)?.search;
    if (!search) return;
    const selected = new Set(search.options.filter((mod) => mod.included).map((mod) => mod.key));
    this.modSelections.update((selections) => new Map(selections).set(index, selected));
    this.minimums.update((values) => new Map(values).set(index, new Map(values.get(index)).set(key, minimum)));
    this.notice.set(null);
  }

  protected async copy(index: number, text: string): Promise<void> {
    const items = this.items();
    const copied = await bridge.clipboard.write(text).catch(() => false);
    if (this.items() === items && this.results().some((row) => row.index === index && row.search?.text === text)) {
      this.notice.set({ index, message: copied ? 'regex.copied' : 'regex.copyFail' });
    }
  }

  protected async favorite(index: number): Promise<void> {
    const source = this.source();
    const items = this.items();
    const row = this.results().find((result) => result.index === index);
    const search = row?.search;
    if (!source || !row || !search?.text || search.over) return;
    const item = items[index];
    const id = `guide:${JSON.stringify([...source.key, item.slot, item.uniqueName || item.baseName, index, this.data.namesMode()])}`;
    const category = this.i18n.t('regex.guide.title');
    const saved = await this.cfg.update((config) => {
      const old = config.regex.saved.find((entry) => entry.id === id);
      const favorite = { ...old, id, name: old?.name || row.label, category: old?.category || category, variants: [search.text], fav: true };
      return { ...config, regex: { ...config.regex, saved: [favorite, ...config.regex.saved.filter((entry) => entry.id !== id)] } };
    }).catch(() => false);
    if (this.items() === items && this.results().some((result) => result.index === index && result.search?.text === search.text)) {
      this.notice.set({ index, message: saved ? 'regex.guide.favorited' : 'regex.guide.favoriteFailed' });
    }
  }
}
