import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, inject, signal } from '@angular/core';
import { bridge, type CompareOverlayState } from '../background/bridge';
import { I18n, TPipe } from '../i18n/i18n';
import { ItemLangService } from '../item-check/item-lang.service';
import { untranslatedMods } from '../../parser/item-lang';
import { IconComponent } from '../ui/icon.component';
import { overlayContentHeight } from '../ui/overlay-content-size';
import { CompareResultComponent } from './compare-result.component';

const KNOWN_ERRORS = new Set([
  'UNSUPPORTED_GAME_LANGUAGE',
  'ITEM_UNSUPPORTED',
  'ITEM_PARSE_FAILED',
  'WORKER_UNHEALTHY',
  'POB_PATH_INVALID',
  'POB_BOOT_FAILED',
  'BUILD_NOT_FOUND',
  'TRANSLATION_FAILED',
  'NO_GUIDE',
  'MOBALYTICS_TREE_MISSING',
]);

@Component({
  selector: 'app-compare-overlay',
  imports: [TPipe, IconComponent, CompareResultComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './compare-overlay.component.html',
  styleUrl: './compare-overlay.component.scss',
})
export class CompareOverlayComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private i18n = inject(I18n);
  private lang = inject(ItemLangService);
  private unsub: (() => void) | null = null;
  private ro: ResizeObserver | null = null;
  private lastSeq = -1;
  private translatedSeq = -1;

  protected readonly state = signal<CompareOverlayState | null>(null);
  protected readonly selectedSlot = signal('');
  // Kept from one item to the next.
  protected readonly expanded = signal(false);
  protected readonly dragging = signal(false);
  // Modifiers PoB2 received still in Portuguese: it ignores them.
  protected readonly untranslated = signal(0);

  private readonly errorCode = computed(() => {
    const code = String(this.state()?.code || '');
    return KNOWN_ERRORS.has(code) ? code : '';
  });

  protected readonly errorTitle = computed(() =>
    this.i18n.t(this.errorCode() ? `compare.err.${this.errorCode()}.title` : this.state()?.againstGuide ? 'pob.cmp.guideResult' : 'compare.err.generic.title'),
  );

  // The engine's own message is English and may hold folder paths.
  protected readonly errorBody = computed(() =>
    this.i18n.t(this.errorCode() ? `compare.err.${this.errorCode()}.body` : this.state()?.againstGuide ? 'pob.cmp.guideFailed' : 'compare.err.generic.body'),
  );

  constructor() {
    document.body.classList.add('hud-mode');
    this.unsub = bridge.compare.onState((next) => {
      if (next.seq !== undefined && next.seq !== this.lastSeq) {
        this.lastSeq = next.seq ?? -1;
        this.selectedSlot.set(next.data?.recommended_slot || '');
        this.untranslated.set(0);
      }
      this.state.set(next);
      if (next.translate && next.seq !== undefined && next.seq !== this.translatedSeq) {
        this.translatedSeq = next.seq;
        void this.translate(next.seq, next.raw);
      }
    });
  }

  private async translate(seq: number, raw: string): Promise<void> {
    try {
      const err = await this.lang.load();
      if (err) return bridge.compare.translated(seq, null);
      const text = this.lang.translate(raw);
      bridge.compare.translated(seq, text);
      if (seq === this.lastSeq) this.untranslated.set(this.countUntranslated(raw, text));
    } catch {
      bridge.compare.translated(seq, null);
    }
  }

  private countUntranslated(raw: string, text: string): number {
    try {
      return untranslatedMods(raw, text);
    } catch {
      return 0;
    }
  }

  ngAfterViewInit(): void {
    const panel = this.host.nativeElement as HTMLElement;
    this.ro = new ResizeObserver(() => {
      const el = panel.querySelector('.card') as HTMLElement | null;
      if (el) bridge.compare.size(overlayContentHeight(el));
    });
    this.ro.observe(panel);
  }

  ngOnDestroy(): void {
    this.unsub?.();
    this.ro?.disconnect();
  }

  protected togglePin(): void {
    bridge.compare.pin(!this.state()?.pinned);
  }

  protected close(): void {
    bridge.compare.close();
  }

  // A click without moving is still a click.
  protected barDown(e: MouseEvent): void {
    const t = e.target as HTMLElement | null;
    if (e.button !== 0 || t?.closest('.tb-btn')) return;
    e.preventDefault();
    const onUp = () => {
      window.removeEventListener('mouseup', onUp, true);
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('blur', onUp);
      this.dragging.set(false);
      bridge.compare.dragEnd();
    };
    // A release the card did not see also ends the drag.
    const onMove = (m: MouseEvent) => {
      if ((m.buttons & 1) === 0) onUp();
    };
    window.addEventListener('mouseup', onUp, true);
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('blur', onUp);
    this.dragging.set(true);
    bridge.compare.dragStart();
  }
}
