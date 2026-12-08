import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, effect, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { bridge } from '../background/bridge';
import { PobService } from '../background/pob.service';
import { LogWatcherService } from '../background/log-watcher.service';
import { characterKey } from '../background/pob-character';
import { I18n, TPipe } from '../i18n/i18n';
import { pobInstallState, pobInstallText } from '../background/pob-install';
import { IconComponent } from '../ui/icon.component';
import { SelectComponent, type SelectOption } from '../ui/select.component';
import { PobBuildBarComponent } from './pob-build-bar.component';
import { PobCompareComponent } from './pob-compare.component';
import { sheetResists, sheetStats } from './pob-sheet';
import { PobHelpComponent } from './pob-help.component';
import { PobUpgradeComponent } from './pob-upgrade.component';

type View = 'builds' | 'compare' | 'upgrade' | 'help';

const VIEWS: { id: View; icon: string }[] = [
  { id: 'builds', icon: 'library' },
  { id: 'compare', icon: 'swords' },
  { id: 'upgrade', icon: 'search' },
  { id: 'help', icon: 'help' },
];

@Component({
  selector: 'app-pob-builds',
  imports: [TPipe, IconComponent, FormsModule, NgTemplateOutlet, SelectComponent, PobBuildBarComponent, PobCompareComponent, PobUpgradeComponent, PobHelpComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pob-builds.component.html',
  styleUrl: './pob-builds.component.scss',
})
export class PobBuildsComponent implements OnInit {
  protected pob = inject(PobService);
  protected readonly log = inject(LogWatcherService);
  private router = inject(Router);
  private i18n = inject(I18n);
  protected readonly views = VIEWS;
  protected readonly view = signal<View>('builds');
  protected readonly importRole = signal<'character' | 'guide' | null>(null);
  protected readonly characterNameDraft = signal<string | null>(null);
  protected readonly characterName = computed(() => this.characterNameDraft() ?? this.pob.activeProfile()?.characterName ?? '');
  protected readonly characterNameError = signal(false);
  private readonly characterProfileId = computed(() => this.pob.activeProfile()?.id ?? '');
  protected readonly importing = signal(false);
  protected readonly importError = signal<{ key: string; detail?: string } | null>(null);
  protected readonly openingMobalytics = signal(false);
  protected readonly canAssignCharacterName = computed(() => {
    const name = characterKey(this.characterName());
    return !!name && name !== characterKey(this.pob.activeProfile()?.characterName);
  });

  protected editCharacterName(name: string): void {
    this.characterNameDraft.set(name);
    this.characterNameError.set(false);
  }

  protected assignCharacterName(profileId: string): void {
    const assigned = this.pob.setCharacterName(profileId, this.characterName());
    this.characterNameError.set(!assigned);
    if (assigned) this.characterNameDraft.set(null);
  }
  protected readonly exportingGuide = signal(false);
  protected readonly guideExportStatus = signal<{ key: string; detail?: string } | null>(null);
  protected readonly openingSavedBuild = signal(false);
  protected readonly savedBuildExport = signal<{ name: string; code: string; opened: boolean } | null>(null);
  protected readonly savedBuildExportStatus = signal<{ key: string; detail?: string } | null>(null);
  protected readonly showSavedBuildCode = signal(false);
  protected readonly showGuideCode = signal(false);
  protected readonly linkedPobGuide = computed(() => {
    const id = this.pob.activeProfile()?.guideProfileId;
    return this.pob.guideProfiles().find((profile) => profile.id === id && profile.xmlPath);
  });
  protected readonly profileGroups = computed(() => [
    { role: 'character', title: 'pob.list.characters', profiles: this.pob.characterProfiles() },
    { role: 'guide', title: 'pob.list.guides', profiles: this.pob.guideProfiles() },
  ].filter((group) => group.profiles.length > 0));
  private readonly pobCode = signal<{
    profileId: string;
    url: string;
    index: number;
    code: string;
    opened?: boolean;
    summary?: { items: number; passives: number; missingPassives: number };
  } | null>(null);
  protected readonly currentPobExport = computed(() => {
    const exported = this.pobCode();
    const profile = this.pob.activeProfile();
    const guide = profile?.mobalyticsGuide;
    return exported && exported.profileId === profile?.id && exported.url === guide?.url
      && exported.index === guide.variantIndex ? exported : null;
  });

  protected closePobCode(): void {
    this.pobCode.set(null);
    this.guideExportStatus.set(null);
    this.showGuideCode.set(false);
  }

  protected async copyPobCode(code: string, savedBuild = false): Promise<void> {
    if (!code) return;
    let copied: boolean;
    try {
      copied = await bridge.clipboard.write(code);
    } catch {
      copied = false;
    }
    if (savedBuild && code === this.savedBuildExport()?.code) {
      this.savedBuildExportStatus.set({ key: copied ? 'pob.role.exportCopied' : 'pob.role.exportCopyFailed' });
    } else if (!savedBuild && code === this.currentPobExport()?.code) {
      this.guideExportStatus.set({ key: copied ? 'pob.role.exportCopied' : 'pob.role.exportCopyFailed' });
    }
  }

  protected async exportSavedPob(profileId: string, name: string, action: 'open' | 'code'): Promise<void> {
    if (this.openingSavedBuild()) return;
    this.openingSavedBuild.set(true);
    this.savedBuildExport.set(null);
    this.savedBuildExportStatus.set(null);
    this.showSavedBuildCode.set(false);
    try {
      const exportBuild = action === 'open' ? bridge.pob.openSavedBuild : bridge.pob.savedBuildCode;
      if (typeof exportBuild !== 'function') {
        this.savedBuildExportStatus.set({ key: 'pob.role.openPobRestart' });
        return;
      }
      const result = await exportBuild(profileId);
      if (!result.ok) {
        this.savedBuildExportStatus.set({ key: 'pob.role.exportFailed', detail: result.error });
      } else {
        this.savedBuildExport.set({ name, ...result.data });
        if (result.data.openError) {
          this.savedBuildExportStatus.set({ key: 'pob.role.openPobFailed', detail: result.data.openError });
        }
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const key = /no handler registered.*(?:open-saved-build|saved-build-code)/i.test(detail)
        ? 'pob.role.openPobRestart' : 'pob.role.exportFailed';
      this.savedBuildExportStatus.set({ key, detail });
    } finally {
      this.openingSavedBuild.set(false);
    }
  }

  protected closeSavedPobCode(): void {
    this.savedBuildExport.set(null);
    this.savedBuildExportStatus.set(null);
    this.showSavedBuildCode.set(false);
  }

  protected async exportGuide(format: 'xml' | 'open' | 'code'): Promise<void> {
    const profile = this.pob.activeProfile();
    const guide = profile?.mobalyticsGuide;
    let index = guide?.variantIndex;
    if (!profile || !guide || index === undefined || !guide.variants?.[index] || this.exportingGuide()) return;
    const selected = guide.variants[index];
    this.exportingGuide.set(true);
    this.guideExportStatus.set(null);
    if (format !== 'xml') {
      this.pobCode.set(null);
      this.showGuideCode.set(false);
    }
    try {
      const exportVariant = bridge.pob.exportMobalyticsVariant;
      if (typeof exportVariant !== 'function') {
        this.guideExportStatus.set({ key: 'pob.role.mobaRestart' });
        return;
      }
      if (selected.passiveCount > 0 && !selected.passives?.length) {
        const readGuide = bridge.pob.readMobalyticsGuide;
        if (typeof readGuide !== 'function') {
          this.guideExportStatus.set({ key: 'pob.role.mobaRestart' });
          return;
        }
        this.openingMobalytics.set(true);
        const refreshed = await readGuide(guide.url);
        this.openingMobalytics.set(false);
        if (!refreshed.ok) {
          this.guideExportStatus.set({ key: 'pob.role.mobaReadFailed', detail: refreshed.error });
          return;
        }
        const active = this.pob.activeProfile();
        if (active?.id !== profile.id || active.mobalyticsGuide?.url !== guide.url
            || active.mobalyticsGuide.variantIndex !== index) return;
        const variants = refreshed.data.variants ?? [];
        const matches = variants.map((entry, i) => entry.name === selected.name ? i : -1).filter((i) => i >= 0);
        const refreshedIndex = matches.length === 1 ? matches[0] : -1;
        if (!variants[refreshedIndex]?.passives?.length) {
          this.guideExportStatus.set({ key: 'pob.role.exportMissingTree' });
          return;
        }
        index = refreshedIndex;
        if (!await this.pob.setMobalyticsGuide(profile.id, { ...refreshed.data, variantIndex: index })) {
          this.guideExportStatus.set({ key: 'pob.role.exportFailed' });
          return;
        }
      }
      const result = await exportVariant(profile.id, index, format);
      if (!result.ok) {
        this.guideExportStatus.set({ key: 'pob.role.exportFailed', detail: result.error });
      } else if (format !== 'xml' && result.data.code) {
        const active = this.pob.activeProfile();
        if (active?.id === profile.id && active.mobalyticsGuide?.url === guide.url
            && active.mobalyticsGuide.variantIndex === index) {
          this.pobCode.set({
            profileId: profile.id, url: guide.url, index, code: result.data.code,
            opened: result.data.opened, summary: result.data.summary,
          });
          if (result.data.openError) {
            this.guideExportStatus.set({ key: 'pob.role.openPobFailed', detail: result.data.openError });
          }
        }
      } else if (result.data.saved) {
        this.guideExportStatus.set({ key: 'pob.role.exportSaved' });
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const key = /no handler registered.*export-mobalytics-variant/i.test(detail)
        ? 'pob.role.mobaRestart' : 'pob.role.exportFailed';
      this.guideExportStatus.set({ key, detail });
    } finally {
      this.openingMobalytics.set(false);
      this.exportingGuide.set(false);
    }
  }

  protected openMobalytics(url: string): void {
    void bridge.files.openExternal(url);
  }
  protected readonly guideOptions = computed<SelectOption[]>(() => {
    const mobalytics = this.pob.mobalyticsGuide();
    return [
      { value: '', label: this.i18n.t('pob.up.guide.none') },
      ...(mobalytics ? [{ value: 'mobalytics', label: mobalytics.name }] : []),
      ...this.pob.guideProfiles().filter((p) => p.xmlPath).map((p) => ({ value: p.id, label: p.name })),
    ];
  });

  protected setGuide(value: string | number): void {
    const current = this.pob.activeProfile();
    if (current && value !== 'mobalytics') this.pob.updateGuide(current.id, String(value));
  }

  protected toggleImport(role: 'character' | 'guide'): void {
    if (this.importing()) return;
    this.importCode.set('');
    this.importName.set('');
    this.importError.set(null);
    this.importRole.set(this.importRole() === role ? null : role);
  }
  protected readonly importName = signal('');
  protected readonly importCode = signal('');
  protected readonly editingId = signal('');
  protected readonly editingName = signal('');
  protected readonly incoming = signal<{ raw: string; at: number } | null>(null);

  constructor() {
    effect(() => {
      this.characterProfileId();
      this.characterNameDraft.set(null);
      this.characterNameError.set(false);
    });
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((p) => {
        const sub = p.get('sub');
        if (VIEWS.some((v) => v.id === sub)) this.view.set(sub as View);
      });
    effect(() => {
      if (this.pob.pendingTradeItem()) this.view.set('upgrade');
    });
  }

  protected readonly itemSetOptions = computed<SelectOption[]>(() => {
    const sets = this.pob.presets()?.item_sets?.item_sets ?? [];
    return sets.map((s) => ({ value: String(s.id), label: String(s.title || s.name || s.id) }));
  });

  protected readonly treeSetOptions = computed<SelectOption[]>(() => {
    const sets = this.pob.presets()?.tree_sets?.tree_sets ?? [];
    return sets.map((s) => ({ value: String(s.id), label: String(s.title || s.name || s.id) }));
  });

  protected readonly loadoutOptions = computed<SelectOption[]>(() => {
    const raw = this.pob.presets()?.loadouts?.loadouts ?? [];
    const out: SelectOption[] = [];
    for (const entry of raw) {
      if (typeof entry === 'string' && entry) {
        out.push({ value: entry, label: entry });
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const val = String(obj['id'] ?? obj['name'] ?? obj['title'] ?? '');
        const label = String(obj['name'] ?? obj['title'] ?? val);
        if (val) out.push({ value: val, label });
      }
    }
    return out;
  });

  // PoB sends ids as numbers while the select works with strings.
  protected readonly itemSetValue = computed(() =>
    String(this.pob.activeProfile()?.itemSetId || this.pob.presets()?.item_sets?.active_id || this.itemSetOptions()[0]?.value || ''),
  );

  protected readonly treeSetValue = computed(() =>
    String(this.pob.activeProfile()?.treeSetId || this.pob.presets()?.tree_sets?.active_id || this.treeSetOptions()[0]?.value || ''),
  );

  protected readonly loadoutValue = computed(() =>
    String(this.pob.activeProfile()?.loadoutId || this.pob.presets()?.loadouts?.active || this.loadoutOptions()[0]?.value || ''),
  );

  protected readonly installState = computed(() => pobInstallState(this.pob));
  protected readonly installText = computed(() => pobInstallText(this.pob, this.i18n));

  protected readonly sheet = computed(() => sheetStats(this.pob.loadedBuild(), this.i18n));
  protected readonly resTiles = computed(() => sheetResists(this.pob.loadedBuild(), this.i18n));

  protected readonly buildLine = computed(() => {
    const prof = this.pob.activeProfile();
    const meta = prof?.meta;
    const cls = meta?.ascendClassName && meta.ascendClassName !== 'None' ? meta.ascendClassName : meta?.className;
    const characterLevel = prof ? this.pob.profileLevel(prof) : undefined;
    const level = characterLevel ? `${this.i18n.t('level.char')} ${characterLevel}` : '';
    const ctx = prof ? `${this.i18n.t('pob.presets.context')}: ${this.i18n.t(prof.context === 'BOSS' ? 'pob.presets.boss' : 'pob.presets.map')}` : '';
    return [cls, level, ctx].filter(Boolean).join(' · ');
  });

  ngOnInit(): void {
    if (!this.pob.pobConfig().pobPath) {
      void this.pob.discover(true).then(() => {
        if (this.pob.activeProfile() && !this.pob.loadedBuild()) void this.pob.loadActiveProfile();
      });
      return;
    }
    if (!this.pob.validation()) void this.pob.validatePath();
    if (this.pob.activeProfile() && !this.pob.loadedBuild()) void this.pob.loadActiveProfile();
  }

  protected openSettings(): void {
    void this.router.navigateByUrl('/configuracoes?s=game');
  }

  protected async importBuild(role: 'character' | 'guide', source: 'xml' | 'code'): Promise<void> {
    if (this.importing() || this.pob.busy()) return;
    const guideFor = role === 'guide' ? this.pob.activeProfile()?.id : undefined;
    const characterName = role === 'character' ? this.characterName() : '';
    if (role === 'guide' && !guideFor) return;
    this.importing.set(true);
    this.importError.set(null);
    try {
      const input = this.importCode().trim();
      if (guideFor && source === 'code' && /^https?:\/\/(?:www\.)?mobalytics\.gg(?:[/:?#]|$)/i.test(input)) {
        const readGuide = bridge.pob.readMobalyticsGuide;
        if (typeof readGuide !== 'function') {
          this.importError.set({ key: 'pob.role.mobaRestart' });
          return;
        }
        this.openingMobalytics.set(true);
        const result = await readGuide(input);
        if (!result.ok) {
          this.importError.set({ key: 'pob.role.mobaReadFailed', detail: result.error });
          return;
        }
        this.pob.setMobalyticsGuide(guideFor, result.data);
        this.importCode.set('');
        this.importName.set('');
        this.importRole.set(null);
        return;
      }
      const profile = source === 'xml'
        ? await this.pob.addProfileFromXml(guideFor, characterName)
        : await this.pob.addProfileFromCode(this.importCode(), this.importName(), guideFor, characterName);
      if (profile) {
        if (role === 'character') this.characterNameDraft.set(null);
        this.importCode.set('');
        this.importName.set('');
        this.importRole.set(null);
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const key = /no handler registered.*read-mobalytics-guide/i.test(detail)
        ? 'pob.role.mobaRestart'
        : this.openingMobalytics() ? 'pob.role.mobaReadFailed' : 'pob.err.import';
      this.importError.set({ key, detail });
    } finally {
      this.openingMobalytics.set(false);
      this.importing.set(false);
    }
  }

  protected startRename(id: string, currentName: string): void {
    this.editingId.set(id);
    this.editingName.set(currentName);
  }

  protected saveRename(id: string): void {
    this.pob.renameProfile(id, this.editingName());
    this.editingId.set('');
  }

  protected changePreset(patch: Parameters<PobService['updatePreset']>[0]): void {
    void this.pob.updatePreset(patch);
  }

  protected testFromTrade(raw: string): void {
    this.incoming.set({ raw, at: Date.now() });
    this.view.set('compare');
  }
}
