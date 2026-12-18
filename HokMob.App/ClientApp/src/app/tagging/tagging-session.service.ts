import {Injectable, NgZone, OnDestroy} from '@angular/core';
import {Play} from "@shared/models/nhl-web-api/play-by-play.model";
import {SyncResolution} from "@shared/models/tagging/game-clock-sync.model";
import {
  ExportedTag,
  Tag,
  TaggingExport,
  TaggingIndexEntry,
  TaggingSession
} from "@shared/models/tagging/tagging-session.model";
import {TaggingClockUtils} from "@shared/utils/tagging-clock-utils";

/** The game a session is opened for, from its play-by-play. */
export type TaggingGameInfo = Pick<TaggingSession, 'gameId' | 'season' | 'gameType' | 'gameDate' | 'awayTeamId' |
    'homeTeamId'>;

/** A message between tabs about which one has a game open. */
interface TabMessage {
  type: 'hello' | 'here' | 'bye';
  gameId: number;
  tabId: string;
  openedAt: number;
}

/**
 * Keeps the tagging page's session in localStorage, one key per game (`hokmob.tagging.{gameId}`) plus an index of the
 * tagged games: saved about 300 ms after each change and once more on pagehide. Two tabs on one game are told apart
 * over a BroadcastChannel: the one opened later is read-only until the first closes. Also builds the export file and
 * reads it back. See "Saving and export" in docs/tagging-page-plan.md.
 */
@Injectable({providedIn: 'root'})
export class TaggingSessionService implements OnDestroy {

  public static readonly keyPrefix = 'hokmob.tagging.';

  public static readonly indexKey = 'hokmob.tagging.index';

  public static readonly channelName = 'hokmob.tagging';

  public static readonly saveDelayMs = 300;

  /** The last open time given out in this page, so two services opened together (as in tests) never tie. */
  private static lastOpenedAt: number = 0;

  /** The open game's session, or null before one is opened. */
  public session: TaggingSession = null;

  /** Another tab has the game open, so this one shows it without changing it. */
  public readOnly: boolean = false;

  /** The browser refused the last save (storage full), so the page offers the export. */
  public saveFailed: boolean = false;

  /** Called when the session or the tab's state changes from outside the page: another tab, a reload, a failed save. */
  public onExternalChange: () => void = null;

  private readonly tabId: string = Math.random().toString(36).substring(2) + Date.now().toString(36);

  /** When this tab opened the game, which decides which of two tabs keeps it. */
  private openedAt: number = 0;

  /** While read-only: the tab that has the game, whose closing hands it to this one. */
  private ownerTabId: string = null;

  private channel: BroadcastChannel = null;

  private saveTimer: ReturnType<typeof setTimeout> = null;

  private readonly pageHideListener = (): void => this.close();

  private readonly storageListener = (event: StorageEvent): void => this.onStorage(event);

  constructor(private ngZone: NgZone) {
  }

  /** The storage key of a game's session. */
  public static getKey(gameId: number): string {
    return TaggingSessionService.keyPrefix + gameId;
  }

  /** The export file's name, like "hokmob-tags-2026020518.json". */
  public static getExportFileName(gameId: number): string {
    return 'hokmob-tags-' + gameId + '.json';
  }

  /**
   * Opens a game's session: the saved one, or a new one. Tells the other tabs, and becomes read-only if one of them
   * had the game open first.
   *
   * @param game - The game, from its play-by-play.
   */
  public open(game: TaggingGameInfo): TaggingSession {
    this.close();
    const now = Date.now();
    this.session = this.load(game.gameId) ?? {
      ...game, anchors: [], timeline: [], tags: [], nextId: 1, createdAt: now, updatedAt: now
    };
    this.readOnly = false;
    this.ownerTabId = null;
    this.saveFailed = false;
    // To a fraction of a millisecond, so two tabs opened together still have an order
    this.openedAt = Math.max(performance.timeOrigin + performance.now(), TaggingSessionService.lastOpenedAt + 0.001);
    TaggingSessionService.lastOpenedAt = this.openedAt;
    window.addEventListener('pagehide', this.pageHideListener);
    window.addEventListener('storage', this.storageListener);
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(TaggingSessionService.channelName);
      this.channel.onmessage = (event: MessageEvent<TabMessage>) =>
          this.ngZone.run(() => this.onTabMessage(event.data));
      this.post('hello');
    }
    return this.session;
  }

  /**
   * Replaces the session with a changed copy and saves it about 300 ms later. Ignored in a read-only tab.
   *
   * @param session - The changed session.
   * @returns Whether it was taken.
   */
  public update(session: TaggingSession): boolean {
    if (this.readOnly || !session) {
      return false;
    }
    this.session = {...session, updatedAt: Date.now()};
    this.scheduleSave();
    return true;
  }

  /**
   * Replaces the session with an imported one and saves it at once.
   *
   * @param session - The session read by parseImport.
   * @returns Whether it was taken (not in a read-only tab).
   */
  public replace(session: TaggingSession): boolean {
    if (!this.update(session)) {
      return false;
    }
    this.flush();
    return true;
  }

  /** Saves a change still waiting for its debounce now. */
  public flush(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.save();
    }
  }

  /** Saves what's waiting, tells the other tabs the game is free and stops listening. */
  public close(): void {
    this.flush();
    if (this.channel) {
      if (!this.readOnly) {
        this.post('bye');
      }
      this.channel.close();
      this.channel = null;
    }
    window.removeEventListener('pagehide', this.pageHideListener);
    window.removeEventListener('storage', this.storageListener);
  }

  public ngOnDestroy(): void {
    this.close();
  }

  /**
   * A game's saved session, or null when there's none or it can't be read.
   *
   * @param gameId - The game ID.
   */
  public load(gameId: number): TaggingSession | null {
    try {
      const session = JSON.parse(localStorage.getItem(TaggingSessionService.getKey(gameId)));
      return TaggingSessionService.isSession(session) && session.gameId === gameId ? session : null;
    } catch {
      return null;
    }
  }

  /** The tagged games, most recently changed first. */
  public getIndex(): TaggingIndexEntry[] {
    try {
      const index = JSON.parse(localStorage.getItem(TaggingSessionService.indexKey));
      return Array.isArray(index)
          ? index.filter(entry => typeof entry?.gameId === 'number').sort((entryA, entryB) =>
              (entryB.updatedAt ?? 0) - (entryA.updatedAt ?? 0))
          : [];
    } catch {
      return [];
    }
  }

  /**
   * The export file: the raw anchors, timeline and tags, and each tag's game clock as resolved now, with the
   * play-by-play's situation code at it.
   *
   * @param session - The session.
   * @param resolution - Its resolution, from GameClockSyncUtils.resolve.
   * @param plays - The play-by-play's plays.
   * @param exportedAt - The export's time.
   */
  public static buildExport(session: TaggingSession, resolution: SyncResolution, plays: Play[],
                            exportedAt: Date = new Date()): TaggingExport {
    const marks = new Map((resolution?.marks ?? []).map(mark => [mark.id, mark]));
    const tags: ExportedTag[] = [...session.tags].sort((tagA, tagB) => tagA.at - tagB.at).map(tag => {
      const mark = marks.get(tag.id);
      const synced = mark?.period != null && mark?.elapsed != null;
      return {
        ...TaggingSessionService.toTag(tag),
        period: mark?.period ?? null,
        elapsed: synced ? Math.round(mark.elapsed * 10) / 10 : null,
        clock: mark?.confidence ?? 'unsynced',
        reasons: [...(mark?.reasons ?? [])],
        situationCode: synced
            ? TaggingClockUtils.getSituationCodeAt(plays, {period: mark.period, elapsed: mark.elapsed})
            : null,
        onIce: null
      };
    });
    return {
      format: 'hokmob-tagging',
      version: 1,
      gameId: session.gameId,
      season: session.season,
      gameType: session.gameType,
      gameDate: session.gameDate,
      awayTeamId: session.awayTeamId,
      homeTeamId: session.homeTeamId,
      exportedAt: exportedAt.toISOString(),
      sync: {anchors: session.anchors, timeline: session.timeline},
      tags
    };
  }

  /**
   * Reads an export file back into a session, dropping the resolved fields (the clock is worked out again).
   *
   * @param text - The file's text.
   * @param gameId - The game the page has open: a file of another game is refused.
   * @throws Error with a message for the page when the file isn't a HokMob tagging file of this game.
   */
  public static parseImport(text: string, gameId: number): TaggingSession {
    let file: TaggingExport;
    try {
      file = JSON.parse(text);
    } catch {
      throw new Error("The file isn't JSON.");
    }
    if (file?.format !== 'hokmob-tagging' || !file.sync || !Array.isArray(file.tags)) {
      throw new Error("The file isn't a HokMob tagging export.");
    }
    if (file.version !== 1) {
      throw new Error("The file's version (" + file.version + ") isn't supported.");
    }
    if (file.gameId !== gameId) {
      throw new Error("The file is for game " + file.gameId + ", not this one.");
    }
    const anchors = Array.isArray(file.sync.anchors) ? file.sync.anchors : [];
    const timeline = Array.isArray(file.sync.timeline) ? file.sync.timeline : [];
    const tags = file.tags.map(tag => TaggingSessionService.toTag(tag));
    const ids = [...anchors, ...tags].map(item => Number(String(item.id).replace(/^\D+/, ''))).filter(Number.isFinite);
    const now = Date.now();
    return {
      gameId: file.gameId,
      season: file.season,
      gameType: file.gameType,
      gameDate: file.gameDate,
      awayTeamId: file.awayTeamId,
      homeTeamId: file.homeTeamId,
      anchors,
      timeline,
      tags,
      nextId: Math.max(0, ...ids) + 1,
      createdAt: now,
      updatedAt: now
    };
  }

  /**
   * Downloads the export file.
   *
   * @param file - The export, from buildExport.
   */
  public download(file: TaggingExport): void {
    const blob = new Blob([JSON.stringify(file, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = TaggingSessionService.getExportFileName(file.gameId);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url));
  }

  /** A tag's own fields, without anything resolved. */
  private static toTag(tag: Tag): Tag {
    return {
      id: tag.id,
      at: tag.at,
      event: tag.event,
      type: tag.type ?? null,
      teamId: tag.teamId ?? null,
      sweater: tag.sweater ?? null,
      playerId: tag.playerId ?? null,
      note: tag.note ?? null
    };
  }

  private static isSession(session: TaggingSession): boolean {
    return typeof session?.gameId === 'number' && Array.isArray(session.anchors) && Array.isArray(session.timeline) &&
        Array.isArray(session.tags);
  }

  private scheduleSave(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.save();
    }, TaggingSessionService.saveDelayMs);
  }

  private save(): void {
    if (this.readOnly || !this.session) {
      return;
    }
    const session = this.session;
    const wasFailed = this.saveFailed;
    try {
      localStorage.setItem(TaggingSessionService.getKey(session.gameId), JSON.stringify(session));
      const entry: TaggingIndexEntry = {
        gameId: session.gameId,
        gameDate: session.gameDate,
        awayTeamId: session.awayTeamId,
        homeTeamId: session.homeTeamId,
        tagCount: session.tags.length,
        updatedAt: session.updatedAt
      };
      const index = this.getIndex().filter(item => item.gameId !== session.gameId);
      localStorage.setItem(TaggingSessionService.indexKey, JSON.stringify([entry, ...index]));
      this.saveFailed = false;
    } catch (error) {
      console.error('Could not save the tagging session', error);
      this.saveFailed = true;
    }
    if (wasFailed !== this.saveFailed) {
      this.onExternalChange?.();
    }
  }

  private post(type: TabMessage['type']): void {
    if (this.channel && this.session) {
      this.channel.postMessage({type, gameId: this.session.gameId, tabId: this.tabId, openedAt: this.openedAt});
    }
  }

  /** Whether the tab that sent a message opened the game before this one. */
  private isOlder(message: TabMessage): boolean {
    return message.openedAt < this.openedAt || (message.openedAt === this.openedAt && message.tabId < this.tabId);
  }

  private onTabMessage(message: TabMessage): void {
    if (!message || message.gameId !== this.session?.gameId || message.tabId === this.tabId) {
      return;
    }
    if (message.type === 'hello' && !this.readOnly) {
      this.post('here');
    } else if (message.type === 'here' && !this.readOnly && this.isOlder(message)) {
      // Another tab had it first: stop saving, and show what it saves
      if (this.saveTimer !== null) {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
      }
      this.readOnly = true;
      this.ownerTabId = message.tabId;
      this.session = this.load(this.session.gameId) ?? this.session;
      this.onExternalChange?.();
    } else if (message.type === 'bye' && this.readOnly && message.tabId === this.ownerTabId) {
      // The tab that had it closed: take over, and tell any other read-only tab, of which the oldest keeps it
      this.readOnly = false;
      this.ownerTabId = null;
      this.session = this.load(this.session.gameId) ?? this.session;
      this.post('here');
      this.onExternalChange?.();
    }
  }

  /** Shows the other tab's saves in a read-only tab. */
  private onStorage(event: StorageEvent): void {
    if (this.readOnly && this.session && event.key === TaggingSessionService.getKey(this.session.gameId)) {
      this.ngZone.run(() => {
        this.session = this.load(this.session.gameId) ?? this.session;
        this.onExternalChange?.();
      });
    }
  }

}
