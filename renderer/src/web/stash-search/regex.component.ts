import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TPipe } from '../i18n/i18n';
import { MapsComponent } from '../map-check/maps.component';
import { PageHeadComponent, PageHeadTab } from '../ui/page-head.component';
import { IconComponent } from '../ui/icon.component';
import { SideNavComponent, SideNavItem } from '../ui/side-nav.component';
import { ModRegexComponent } from './mod-regex.component';
import { GuideRegexComponent } from './guide-regex.component';
import { ModRegexStore, RegexCategory } from './mod-regex.store';
import { RegexLibraryComponent } from './regex-library.component';
import { RegexSavedComponent } from './regex-saved.component';
import { RegexVendorEquipComponent } from './regex-vendor-equip.component';
import { RegexVendorModsComponent } from './regex-vendor-mods.component';
import { RegexVendorSummaryComponent } from './regex-vendor-summary.component';
import { RegexState } from './regex.state';

const CATEGORIES: (SideNavItem & { id: RegexCategory })[] = [
  { id: 'vendor', icon: 'swords', label: 'regex.cat.vendor' },
  { id: 'maps', icon: 'map', label: 'regex.cat.maps' },
  { id: 'tablet', icon: 'layers', label: 'regex.cat.tablet' },
  { id: 'relic', icon: 'gem', label: 'regex.cat.relic' },
  { id: 'base', icon: 'shield', label: 'regex.cat.base' },
  { id: 'guide', icon: 'target', label: 'regex.guide.title' },
];

// Only copies to the clipboard: the player pastes in game, no key is sent to the game.
@Component({
  selector: 'app-regex',
  imports: [TPipe, IconComponent, SideNavComponent, PageHeadComponent, MapsComponent, ModRegexComponent, GuideRegexComponent, RegexVendorEquipComponent, RegexVendorModsComponent, RegexVendorSummaryComponent, RegexLibraryComponent, RegexSavedComponent],
  providers: [RegexState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './regex.component.html',
  styleUrls: ['./regex-common.scss', './regex.component.scss'],
})
export class RegexComponent {
  protected readonly category = inject(ModRegexStore).category;
  protected readonly state = inject(RegexState);

  protected readonly categoryList = CATEGORIES;
  protected readonly vendorTabs: readonly PageHeadTab[] = [
    { id: 'saved', label: 'regex.tab.mine' },
    { id: 'vendor', label: 'regex.tab.create' },
    { id: 'library', label: 'regex.tab.library' },
  ];
  protected openCategory(id: RegexCategory): void {
    this.category.set(id);
  }

  constructor() {
    // Accepts #/regex?type=maps|tablet|relic|base (links, the old Maps address and tests).
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((q) => {
        const type = CATEGORIES.find((c) => c.id === q.get('type'));
        // A link to a tab without a type (the Campaign favorites) means the vendor page.
        if (type) this.openCategory(type.id);
        else if (q.has('tab')) this.openCategory('vendor');
      });
    if (this.state.libAll().some((e) => e.fav)) this.state.libSection.set('favs');
  }
}
