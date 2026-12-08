import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, inject } from '@angular/core';
import { bridge } from '../background/bridge';
import { ItemInfoState } from './item-info.state';
import { ItemLangService } from './item-lang.service';
import { ItemTilesComponent } from './item-tiles.component';
import { ItemVerdictComponent } from './item-verdict.component';
import { TPipe } from '../i18n/i18n';
import { overlayContentHeight } from '../ui/overlay-content-size';

// Only reads the clipboard.
@Component({
  selector: 'app-item-info',
  imports: [ItemVerdictComponent, ItemTilesComponent, TPipe],
  providers: [ItemInfoState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './item-info.component.html',
  styleUrl: './item-info.component.scss',
})
export class ItemInfoComponent implements AfterViewInit, OnDestroy {
  private host = inject(ElementRef<HTMLElement>);
  private lang = inject(ItemLangService);
  protected readonly state = inject(ItemInfoState);

  constructor() {
    document.body.classList.add('hud-mode');
    this.state.unsub = bridge.item.onShow((text) => {
      this.state.expanded.set(false);
      this.state.raw.set(text);
      this.state.langError.set('');
      // Without the dictionaries the item would be read as English (wrong result), so a failure is shown instead.
      if (this.lang.isPt(text)) {
        void this.lang.load().then((err) => {
          if (err && this.state.raw() === text) this.state.langError.set(err);
        });
      }
    });
  }

  ngAfterViewInit(): void {
    const panel = this.host.nativeElement as HTMLElement;
    this.state.ro = new ResizeObserver(() => {
      const el = panel.querySelector('.card') as HTMLElement | null;
      if (el) bridge.item.size(overlayContentHeight(el));
    });
    this.state.ro.observe(panel);
  }

  ngOnDestroy(): void {
    this.state.unsub?.();
    this.state.ro?.disconnect();
  }
}
