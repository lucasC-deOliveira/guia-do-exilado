import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TPipe } from '../i18n/i18n';
import { GUIDE_LEVELS, type GuideLevel } from './guide-types';
import { GuidesState } from './guides.state';

@Component({
  selector: 'app-guide-filters',
  host: { style: 'display: contents' },
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guide-filters.component.html',
  styleUrl: './guide-filters.component.scss',
})
export class GuideFiltersComponent {
  protected readonly state = inject(GuidesState);
  protected readonly levels = GUIDE_LEVELS;
  protected readonly creators = computed(() =>
    [...new Set(this.state.all().map((g) => g.creator))]
      .filter((id): id is string => !!id)
      .map((id) => ({ id, name: this.state.creator(id)?.name ?? id }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  protected readonly hasFilter = computed(
    () => !!this.state.query().trim() || this.state.cat() !== 'all' || !!this.state.level() || !!this.state.creatorId() || this.state.view() !== 'all',
  );

  protected clearFilters(): void {
    this.state.query.set('');
    this.state.cat.set('all');
    this.state.level.set(null);
    this.state.creatorId.set('');
    this.state.view.set('all');
  }

  protected setLevel(l: GuideLevel): void {
    this.state.level.set(this.state.level() === l ? null : l);
  }

  protected setCreator(id: string): void {
    this.state.creatorId.set(this.state.creatorId() === id ? '' : id);
  }
}
