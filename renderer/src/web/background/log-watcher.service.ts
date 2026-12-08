import { Injectable, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { bridge } from './bridge';
import { ConfigService } from './config.service';
import type { EnvInfo, LogAreaEvent, LogEvent, LogLevelEvent } from './models';

const LEVEL_KEY = 'gde.lastLevel';

interface SavedLevel {
  character: string;
  className: string;
  level: number;
}

function readSavedLevel(): SavedLevel | null {
  try {
    const v = JSON.parse(localStorage.getItem(LEVEL_KEY) ?? 'null') as Partial<SavedLevel> | null;
    if (!v || typeof v.character !== 'string' || !v.character || typeof v.level !== 'number') return null;
    if (!Number.isInteger(v.level) || v.level < 1 || v.level > 100) return null;
    return { character: v.character, className: typeof v.className === 'string' ? v.className : '', level: v.level };
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class LogWatcherService {
  readonly areaId = signal<string | null>(null);
  readonly areaLevel = signal<number | null>(null);
  readonly character = signal<string>('');
  readonly liveCharacter = signal('');
  readonly className = signal<string>('');
  readonly level = signal<number | null>(null);
  readonly file = signal<string | null>(null);
  readonly status = signal<'waiting' | 'ok' | 'not-found' | 'error'>('waiting');
  readonly env = signal<EnvInfo>({ focusDetection: false, poeFocused: true, appFocused: true, idleSec: 0 });

  // Live only (excludes the initial history read).
  readonly areaEntered$ = new Subject<LogAreaEvent>();
  readonly levelUp$ = new Subject<LogLevelEvent>();
  readonly area$ = new Subject<LogAreaEvent>();
  readonly login$ = new Subject<void>();
  // The next area is the respawn, not a route advance.
  readonly death$ = new Subject<void>();

  private started = false;
  private seeded = false;
  private cfg = inject(ConfigService);

  start(): void {
    if (this.started) return;
    this.started = true;
    this.seedLevel();
    bridge.log.onEvent((ev) => this.handle(ev));
    bridge.env.onUpdate((env) => this.env.set(env));
    void bridge.log.restart().then((s) => {
      this.file.set(s.file);
      if (!bridge.isElectron) this.status.set('waiting');
    });
  }

  private handle(ev: LogEvent): void {
    switch (ev.type) {
      case 'status':
        this.file.set(ev.file);
        this.status.set(ev.ok ? 'ok' : ev.error === 'not-found' ? 'not-found' : 'error');
        break;
      case 'area':
        this.areaId.set(ev.areaId);
        this.areaLevel.set(ev.areaLevel);
        this.area$.next(ev);
        if (!ev.initial) this.areaEntered$.next(ev);
        break;
      case 'level':
        // No character set: follow the first seen and ignore party; a new one (level ≤ 2) takes over; a seeded level never blocks a real one.
        if (!this.seeded && !this.cfg.config().log.character && this.character() && ev.character !== this.character() && ev.level > 2 && !ev.initial) break;
        this.seeded = false;
        this.character.set(ev.character);
        this.className.set(ev.className);
        this.level.set(ev.level);
        this.saveLevel(ev);
        if (!ev.initial) {
          this.liveCharacter.set(ev.character);
          this.levelUp$.next(ev);
        }
        break;
      case 'death':
        // Ignores deaths of other characters (party) once we know which one is ours.
        if (!ev.initial && (this.seeded || !this.character() || ev.character === this.character())) this.death$.next();
        break;
      case 'login':
        if (!ev.initial) this.liveCharacter.set('');
        this.login$.next();
        break;
    }
  }

  // The log only has level lines on level-up, so show the last known level until it does.
  private seedLevel(): void {
    if (this.level() != null) return;
    const saved = readSavedLevel();
    if (!saved) return;
    const wanted = (this.cfg.config().log.character ?? '').trim().toLowerCase();
    if (wanted && saved.character.toLowerCase() !== wanted) return;
    this.seeded = true;
    this.character.set(saved.character);
    this.className.set(saved.className);
    this.level.set(saved.level);
  }

  private saveLevel(ev: LogLevelEvent): void {
    const saved: SavedLevel = { character: ev.character, className: ev.className, level: ev.level };
    try {
      localStorage.setItem(LEVEL_KEY, JSON.stringify(saved));
    } catch {
      /* storage full or blocked: the level just is not remembered */
    }
  }
}
