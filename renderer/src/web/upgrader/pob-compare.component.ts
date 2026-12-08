import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { CompareSlotEntry, PobEvaluateData, PobGuideTarget } from '../background/bridge';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { PobService } from '../background/pob.service';
import { CompareResultComponent } from '../compare/compare-result.component';
import { itemTitle, slotLabel } from '../compare/compare-text';
import { readItemText, slotIcon } from '../compare/item-text';
import { I18n, TPipe } from '../i18n/i18n';
import { IconComponent } from '../ui/icon.component';
import { ItemLangService } from '../item-check/item-lang.service';
import { SelectComponent, type SelectOption } from '../ui/select.component';

@Component({
  selector: 'app-pob-compare',
  imports: [TPipe, IconComponent, FormsModule, SelectComponent, CompareResultComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pob-compare.component.html',
  styleUrl: './pob-compare.component.scss',
})
export class PobCompareComponent {
  // `at` makes the same item sent twice count again.
  readonly incoming = input<{ raw: string; at: number } | null>(null);
  readonly consumed = output<void>();

  protected readonly pob = inject(PobService);
  private readonly cfg = inject(ConfigService);
  private readonly i18n = inject(I18n);
  private readonly lang = inject(ItemLangService);

  protected readonly raw = signal('');
  private readonly evaluation = signal<{ data: PobEvaluateData; raw: string; profileKey: string } | null>(null);
  private readonly profileKey = computed(() => {
    const profile = this.pob.activeProfile();
    return profile ? JSON.stringify([profile.id, profile.xmlPath, profile.context, profile.itemSetId, profile.treeSetId, profile.loadoutId]) : '';
  });
  protected readonly evaluated = computed(() => {
    const result = this.evaluation();
    return result?.profileKey === this.profileKey() ? result : null;
  });
  protected readonly result = computed(() => this.evaluated()?.data ?? null);
  protected readonly slot = signal('');
  protected readonly editOpen = signal(false);
  protected readonly modsOpen = signal(false);
  protected readonly clipError = signal(false);

  protected readonly hotkey = computed(() => this.cfg.config().hotkeys.pobCompare || '');
  private runId = 0;

  protected readonly linkedGuide = computed(() => {
    const id = this.pob.activeProfile()?.guideProfileId;
    return this.pob.guideProfiles().find((guide) => guide.id === id && guide.xmlPath);
  });
  protected readonly mobalyticsVariant = computed(() => {
    const guide = this.pob.mobalyticsGuide();
    return guide?.variantIndex === undefined ? undefined : guide.variants?.[guide.variantIndex];
  });
  protected readonly desiredBuild = computed<{ name: string; target: PobGuideTarget } | null>(() => {
    const source = this.pob.mobalyticsGuide();
    const variant = this.mobalyticsVariant();
    if (source && variant && source.variantIndex !== undefined) {
      return { name: variant.name, target: { kind: 'mobalytics', url: source.url, variantIndex: source.variantIndex } };
    }
    const guide = this.linkedGuide();
    return guide ? { name: guide.name, target: { kind: 'pob', id: guide.id } } : null;
  });
  private readonly guideResult = signal<PobEvaluateData | null>(null);
  protected readonly guideLoading = signal(false);
  protected readonly guideError = signal<'restart' | 'treeMissing' | 'failed' | null>(null);

  protected readonly targetSlot = computed(() =>
    this.guideResult()?.slots.find((candidate) => candidate.pob_slot === this.activeSlot()?.pob_slot),
  );
  protected readonly targetResult = computed(() => {
    const guide = this.guideResult();
    const slot = this.targetSlot();
    return guide && slot ? { ...guide, presentation: slot.presentation, slots: [slot] } : null;
  });

  protected readonly activeSlot = computed<CompareSlotEntry | null>(() => {
    const slots = this.result()?.slots ?? [];
    return slots.find((s) => s.pob_slot === this.slot()) ?? slots.find((s) => s.is_recommended) ?? slots[0] ?? null;
  });

  protected readonly slotOptions = computed<SelectOption[]>(() =>
    (this.result()?.slots ?? []).map((s) => ({ value: s.pob_slot, label: (s.is_recommended ? '★ ' : '') + slotLabel(this.i18n, s.label) })),
  );

  protected readonly slotText = computed(() => {
    const s = this.activeSlot();
    return s ? this.i18n.t('pob.cmp.auto', { slot: slotLabel(this.i18n, s.label) }) : this.i18n.t('pob.cmp.waitSlot');
  });

  protected readonly item = computed(() => readItemText(this.evaluated()?.raw ?? this.raw()));

  // Name and base only: PoB does not send its modifiers.
  protected readonly current = computed(() => {
    const p = this.activeSlot()?.presentation ?? this.result()?.presentation;
    const against = p?.compared_against;
    if (!p || !against?.name) return null;
    return itemTitle({ ...p, item_name: against.name, base_type: against.base_type || '' });
  });

  // The icon looks for English words in the base ("Bow", not "Arco").
  protected readonly itemIcon = computed(() => {
    const en = readItemText(this.lang.translate(this.evaluated()?.raw ?? this.raw()));
    return slotIcon(this.activeSlot()?.pob_slot ?? '', en?.base || en?.name || '');
  });
  protected readonly currentIcon = computed(() => slotIcon(this.activeSlot()?.pob_slot ?? '', this.current()?.base ?? ''));

  constructor() {
    effect(() => {
      const inc = this.incoming();
      if (!inc) return;
      untracked(() => {
        this.raw.set(inc.raw);
        this.consumed.emit();
        void this.run();
      });
    });
    // Another build, Map/Boss or set: the comparison on screen is worked out again.
    let first = true;
    effect(() => {
      this.pob.loadedBuild();
      if (first) {
        first = false;
        return;
      }
      untracked(() => {
        if (this.evaluation()) void this.run();
      });
    });
    effect((onCleanup) => {
      const candidate = this.evaluated();
      const desired = this.desiredBuild();
      this.guideResult.set(null);
      this.guideLoading.set(false);
      this.guideError.set(null);
      if (!candidate || !desired) return;
      const evaluate = bridge.pob.evaluateGuide;
      if (typeof evaluate !== 'function') {
        this.guideError.set('restart');
        return;
      }
      let canceled = false;
      onCleanup(() => { canceled = true; });
      this.guideLoading.set(true);
      void evaluate(desired.target, untracked(() => this.lang.translate(candidate.raw))).then((response) => {
        if (canceled) return;
        if (response.ok) this.guideResult.set(response.data);
        else this.guideError.set(response.code === 'MOBALYTICS_TREE_MISSING' ? 'treeMissing' : 'failed');
      }).catch((error) => {
        if (canceled) return;
        const message = error instanceof Error ? error.message : String(error);
        this.guideError.set(/no handler registered.*evaluate-guide/i.test(message) ? 'restart' : 'failed');
      }).finally(() => {
        if (!canceled) this.guideLoading.set(false);
      });
    });
  }

  protected async pasteAndRun(): Promise<void> {
    this.clipError.set(false);
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // Clipboard not available: the text box is still there.
    }
    if (!readItemText(text)) {
      this.clipError.set(true);
      this.editOpen.set(true);
      return;
    }
    this.raw.set(text);
    await this.run();
  }

  protected async run(): Promise<void> {
    const raw = this.raw().trim();
    const profileKey = this.profileKey();
    if (!raw || !profileKey) return;
    const id = ++this.runId;
    this.clipError.set(false);
    const res = await this.pob.evaluateText(raw);
    if (id !== this.runId || profileKey !== this.profileKey()) return;
    if (!res.ok) {
      this.evaluation.set(null);
      return;
    }
    this.evaluation.set({ data: res.data, raw, profileKey });
    this.slot.set(res.data.recommended_slot || res.data.slots[0]?.pob_slot || '');
    this.modsOpen.set(false);
  }

  protected isBadFlag(flag: string): boolean {
    return /corrupt|sanctif|corromp|santific/i.test(flag);
  }

  protected rarityClass(rarity: string | undefined): string {
    return 'r-' + String(rarity || 'normal').toLowerCase();
  }
}
