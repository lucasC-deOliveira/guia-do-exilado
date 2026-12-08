import { ChangeDetectionStrategy, Component, HostListener, computed, effect, inject, viewChild, type ElementRef } from '@angular/core';
import { Router } from '@angular/router';
import { bridge } from '../background/bridge';
import { ConfigService } from '../background/config.service';
import { DOCS_URL, GITHUB_URL, ISSUES_URL } from '../background/project-links';
import { HelpService } from '../background/help.service';
import { I18n, TPipe } from '../i18n/i18n';
import type { AppConfig } from '../background/models';
import { UpdateService } from '../background/update.service';
import { IconComponent } from './icon.component';

type Hk = keyof AppConfig['hotkeys'];

interface Row {
  label: string;
  keys: string;
  state: 'on' | 'off' | 'unset';
}

interface Group {
  title: string;
  rows: Row[];
}

const pretty = (k: string): string => (k.toLowerCase() === 'capslock' ? 'Caps Lock' : k);

// Shows the hotkeys the player actually configured, never fixed keys in code.
@Component({
  selector: 'app-help-dialog',
  imports: [TPipe, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (help.open()) {
      <div class="backdrop" (click)="help.close()">
        <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="help-title" (click)="$event.stopPropagation()">
          <header>
            <h2 id="help-title"><app-icon name="help" [size]="26" /> {{ 'help.title' | t }}</h2>
            <button #closeBtn class="x" type="button" (click)="help.close()" [attr.aria-label]="'help.close' | t">×</button>
          </header>

          <div class="cols">
            <div class="col">
              <h3><app-icon name="keyboard" [size]="20" /> {{ 'help.shortcuts' | t }}</h3>
              @for (g of groups(); track g.title) {
                <span class="gt">{{ g.title }}</span>
                @for (r of g.rows; track r.label) {
                  <div class="row">
                    <span>{{ r.label }}</span>
                    @if (r.state === 'on') {
                      <kbd>{{ r.keys }}</kbd>
                    } @else {
                      <em class="off">{{ (r.state === 'off' ? 'help.off' : 'help.unset') | t }}</em>
                    }
                  </div>
                }
              }
              <button class="more" type="button" (click)="customize()"><app-icon name="gear" [size]="16" /> {{ 'help.customize' | t }} →</button>
            </div>

            <div class="col">
              <h3><app-icon name="chat" [size]="20" /> {{ 'help.need' | t }}</h3>
              <button class="link" type="button" (click)="url(issues)"><app-icon name="chat" [size]="18" /><span><b>{{ 'help.issues' | t }}</b></span><i>↗</i></button>
              <button class="link" type="button" (click)="url(docs)"><app-icon name="book" [size]="18" /><span><b>{{ 'help.docs' | t }}</b></span><i>↗</i></button>
              <button class="link" type="button" (click)="url(github)"><app-icon name="branch" [size]="18" /><span><b>{{ 'help.github' | t }}</b></span><i>↗</i></button>
            </div>
          </div>

          <footer>
            <span>{{ 'help.version' | t: { v: version() } }}</span>
            <span>{{ 'help.esc' | t }}</span>
          </footer>
        </section>
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 50;
      display: grid;
      place-items: center;
      padding: 24px;
      background: rgba(6, 5, 4, 0.72);
      backdrop-filter: blur(3px);
    }
    .dialog {
      display: flex;
      flex-direction: column;
      width: min(920px, 100%);
      max-height: 100%;
      overflow: hidden;
      padding: 18px 28px 14px;
      border: 1px solid var(--copper-dim);
      border-radius: 18px;
      background: var(--panel-2);
      box-shadow: 0 24px 80px rgba(0, 0, 0, 0.6);
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--line);
      h2 {
        display: flex;
        align-items: center;
        gap: 12px;
        margin: 0;
        font-family: var(--font-body);
        font-size: var(--fs-2xl);
        font-weight: 600;
        color: #f4ebde;
      }
    }
    .x {
      border: none;
      background: transparent;
      color: var(--muted);
      font-size: 1.8rem;
      line-height: 1;
      cursor: pointer;
      &:hover {
        color: var(--text);
      }
    }
    .cols {
      flex: 1;
      min-height: 0;
      overflow: auto;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 36px;
      padding: 14px 0;
      @media (max-width: 760px) {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    h3 {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 0 0 12px;
      font-family: var(--font-body);
      font-size: var(--fs-2xl);
      font-weight: 600;
      color: #e6c690;
    }
    .gt {
      display: block;
      margin: 10px 0 2px;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 3px 0;
      color: var(--text);
    }
    kbd {
      min-width: 3.2rem;
      padding: 4px 12px;
      border: 1px solid var(--copper-dim);
      border-radius: 8px;
      background: #2a1f15;
      color: #f0dcb4;
      font: inherit;
      font-size: var(--fs-sm);
      text-align: center;
      white-space: nowrap;
    }
    .off {
      font-style: normal;
      font-size: var(--fs-sm);
      color: var(--muted);
    }
    .more {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-top: 18px;
      padding-top: 14px;
      border: none;
      border-top: 1px solid var(--line);
      /* stays visible at the end of the column even in short windows */
      position: sticky;
      bottom: 0;
      background: var(--panel-2);
      color: var(--copper-2);
      font: inherit;
      cursor: pointer;
      width: 100%;
      &:hover {
        color: #ffd2a4;
      }
    }
    .link {
      display: flex;
      align-items: center;
      gap: 14px;
      width: 100%;
      margin-bottom: 8px;
      padding: 10px 16px;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: #1c1611;
      color: var(--text);
      font: inherit;
      text-align: left;
      cursor: pointer;
      span {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      small {
        color: var(--muted);
        font-size: var(--fs-xs);
      }
      i {
        font-style: normal;
        color: var(--muted);
      }
      &:hover {
        border-color: var(--copper);
      }
    }
    footer {
      display: flex;
      justify-content: space-between;
      padding-top: 12px;
      border-top: 1px solid var(--line);
      color: var(--muted);
      font-size: var(--fs-sm);
    }
  `,
})
export class HelpDialogComponent {
  protected help = inject(HelpService);
  private cfg = inject(ConfigService);
  private i18n = inject(I18n);
  private router = inject(Router);
  private updates = inject(UpdateService);
  private readonly closeBtn = viewChild<ElementRef<HTMLButtonElement>>('closeBtn');

  protected readonly docs = DOCS_URL;
  protected readonly issues = ISSUES_URL;
  protected readonly github = GITHUB_URL;

  protected readonly version = computed(() => this.updates.status()?.current || '—');

  protected readonly groups = computed<Group[]>(() => {
    const c = this.cfg.config();
    const t = (k: string): string => this.i18n.t(k);
    const hk = (key: Hk, label: string, enabled = true): Row => {
      const keys = pretty(c.hotkeys[key] ?? '');
      return { label: t(label), keys, state: !enabled ? 'off' : keys ? 'on' : 'unset' };
    };
    return [
      { title: t('help.g.general'), rows: [{ label: t('help.k.openGuide'), keys: t('help.holdEsc'), state: c.window.escMenu ? 'on' : 'off' }] },
      {
        title: t('help.g.campaign'),
        rows: [
          hk('regexMenu', 'help.k.regex'),
          hk('zoneLayouts', 'help.k.layouts', c.layouts?.enabled !== false),
          hk('passiveTree', 'help.k.tree', c.tree?.enabled !== false),
          hk('stashPrices', 'help.k.stash', c.stash?.enabled !== false),
          hk('runeshape', 'help.k.runes', c.runes?.enabled !== false),
          hk('omnikey', 'help.k.omnikey', c.itemInfo.enabled && c.itemInfo.omnikey),
          hk('next', 'help.k.next'),
          hk('prev', 'help.k.prev'),
          hk('pause', 'help.k.pause'),
          hk('toggleHud', 'help.k.hud'),
        ],
      },
      { title: t('help.g.price'), rows: [hk('priceCheck', 'help.k.priceAuto', c.price.enabled), hk('priceLocked', 'help.k.priceLocked', c.price.enabled)] },
      { title: t('help.g.chat'), rows: [hk('macroMenu', 'help.k.macros'), hk('hideout', 'help.k.hideout')] },
    ];
  });

  constructor() {
    // The version comes from the updater; makes sure it is running when help opens.
    effect(() => {
      if (this.help.open()) {
        this.updates.start();
        queueMicrotask(() => this.closeBtn()?.nativeElement.focus());
      }
    });
  }

  @HostListener('document:keydown.escape')
  onEsc(): void {
    if (this.help.open()) this.help.close();
  }

  protected customize(): void {
    this.help.close();
    void this.router.navigateByUrl('/configuracoes?s=hotkeys');
  }

  protected url(u: string): void {
    void bridge.files.openExternal(u);
  }
}
