import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, untracked } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { bridge } from '../background/bridge';
import { HelpService } from '../background/help.service';
import { PobService } from '../background/pob.service';
import { characterKey, findCharacterProfile } from '../background/pob-character';
import { HudSyncService } from '../leveling/hud-sync.service';
import { I18n, TPipe } from '../i18n/i18n';
import { LevelService } from '../leveling/level.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { TimerService } from '../leveling/timer.service';
import { MapTrackerService } from '../map-check/map-tracker.service';
import { LootfilterNoticeService } from '../lootfilter/lootfilter-notice.service';
import { ToolsService } from '../tools/tools.service';
import { UpdateService } from '../background/update.service';
import { WidgetSyncService } from '../tools/widget-sync.service';
import { IconComponent } from '../ui/icon.component';
import { EmblemComponent } from '../ui/emblem.component';
import { HelpDialogComponent } from '../ui/help-dialog.component';
import { IntroComponent } from '../ui/intro.component';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TPipe, IconComponent, EmblemComponent, IntroComponent, HelpDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
})
export class ShellComponent {
  protected log = inject(LogWatcherService);
  protected timer = inject(TimerService);
  protected level = inject(LevelService);
  protected updates = inject(UpdateService);
  protected i18n = inject(I18n);
  protected help = inject(HelpService);
  private router = inject(Router);

  protected readonly problem = computed(() => {
    const e = this.log.env();
    if (e.gameElevated) return 'alert.admin';
    if (e.hotkeyConflicts?.length) return 'alert.hotkeys';
    if (e.gameMissing) return 'alert.nogame';
    return '';
  });

  protected openProblem(): void {
    void this.router.navigateByUrl('/configuracoes?s=hotkeys');
  }
  // Injected here so alarms keep counting and ringing without opening the tab.
  private readonly tools = inject(ToolsService);
  private readonly widgetSync = inject(WidgetSyncService);
  // Records map runs even without opening the tab.
  private readonly mapTracker = inject(MapTrackerService);
  protected readonly lootfilterNotice = inject(LootfilterNoticeService);

  protected readonly nav = [
    { path: '/campanha', icon: 'map', label: 'nav.campaign' },
    { path: '/regex', icon: 'search', label: 'nav.regex' },
    { path: '/filtro', icon: 'layers', label: 'nav.lootfilter' },
    { path: '/upgrader', icon: 'swords', label: 'nav.upgrader' },
    { path: '/economia', icon: 'coins', label: 'nav.economy' },
    { path: '/guias', icon: 'book', label: 'nav.guides' },
    { path: '/builds', icon: 'swords', label: 'nav.builds' },
    { path: '/ferramentas', icon: 'sliders', label: 'nav.tools' },
  ];

  constructor() {
    inject(HudSyncService).init(() => void this.router.navigateByUrl('/campanha'));
    this.lootfilterNotice.init();
    const pob = inject(PobService);
    let lastAutoCharacter = '';
    effect(() => {
      const name = this.log.liveCharacter();
      const key = characterKey(name);
      if (!key) {
        lastAutoCharacter = '';
        return;
      }
      const env = this.log.env();
      if (key === lastAutoCharacter || !env.focusDetection || !env.poeFocused || pob.busy()) return;
      const profile = findCharacterProfile(pob.characterProfiles(), name);
      if (!profile) return;
      lastAutoCharacter = key;
      untracked(() => void pob.selectProfile(profile.id));
    });
    const unsub = bridge.pobTrader.onOpenFromItem((payload) => {
      if (!payload?.raw) return;
      pob.requestTradeUpgradeFromItem(payload.raw, payload.at);
      void this.router.navigateByUrl('/upgrader?sub=upgrade');
    });
    inject(DestroyRef).onDestroy(unsub);
  }

  protected openRelease(url?: string): void {
    if (url) void bridge.files.openExternal(url);
  }

  protected timerReason(): string {
    const r = this.timer.pauseReason();
    return r ? this.i18n.t('timer.reason.' + r) : '';
  }
}
