import {ChangeDetectionStrategy, Component, HostListener, OnDestroy, OnInit} from '@angular/core';
import {ActivatedRoute} from "@angular/router";
import dayjs from "dayjs";
import {NhlGameService} from "@shared/services/nhl-game.service";
import {Play, PlayByPlay, RosterSpot} from "@shared/models/nhl-web-api/play-by-play.model";
import {
  GameClockState,
  GameStretch,
  ResolvedMark,
  SyncAnchor,
  SyncResolution
} from "@shared/models/tagging/game-clock-sync.model";
import {Tag, TagEvent, TaggingSession, TagType} from "@shared/models/tagging/tagging-session.model";
import {GameClockSyncUtils} from "@shared/utils/game-clock-sync-utils";
import {
  PendingTag,
  TagGrammarAction,
  TagGrammarContext,
  TagGrammarState,
  TagGrammarUtils,
  TagKey
} from "@shared/utils/tag-grammar-utils";
import {PossessionTag, PossessionUtils} from "@shared/utils/possession-utils";
import {GameClockPosition, TaggingClockUtils} from "@shared/utils/tagging-clock-utils";
import {NhlGameInfoUtils} from "@shared/utils/nhl-game-info-utils";
import {NhlTeamColorUtils} from "@shared/utils/nhl-team-color-utils";
import {NhlPlayTypeEnum} from "@shared/enums/nhl-play-type.enum";
import {TaggingSessionService} from "./tagging-session.service";
import {SyncBarView} from "./sync-bar/sync-bar.component";
import {QuickPick, TagPadView} from "./tag-pad/tag-pad.component";
import {FeedItem} from "./tag-feed/tag-feed.component";

/** A faceoff the tagger can resume at. */
export interface FaceoffOption {
  eventId: number;
  label: string;
}

/** What each event and type is called on the page. */
const EVENT_LABELS: Record<TagEvent, string> = {entry: 'Entry', exit: 'Exit', retrieval: 'Retrieval', mark: 'Mark'};

const TYPE_LABELS: Record<TagType, string> = {
  carry: 'carry', pass: 'pass', dump: 'dump', chip: 'chip', failed: 'failed', clear: 'clear', won: 'won', lost: 'lost'
};

/** NHL events left out of the feed. */
const HIDDEN_PLAY_TYPES = new Set(['game-end', 'shootout-complete']);

/**
 * The tagging page (`/tag/:gameId`): tags zone entries, exits and retrievals of a finished game from a replay, each at
 * the right second of the game clock. The clock is never stored: every key keeps its raw time, and
 * GameClockSyncUtils.resolve works the clock out again whenever anything changes. Space marks each puck drop, K checks
 * the clock against the score bug, and the page stops by itself at each whistle. Everything is saved in localStorage
 * (TaggingSessionService). See docs/tagging-page-plan.md.
 */
@Component({
  selector: 'app-tagging',
  templateUrl: './tagging.component.html',
  styleUrls: ['./tagging.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class TaggingComponent implements OnInit, OnDestroy {

  /** How often the clock, the auto-stop and the auto-save are checked. */
  public static readonly tickMs = 100;

  /** How long a flash message shows. */
  public static readonly flashMs = 2500;

  /** Where the cheat sheet's size is remembered. */
  public static readonly sheetKey = 'hokmob.tagging.sheet';

  /** The feed's most lines. */
  public static readonly feedLimit = 60;

  /** The quick picks are the team's players tagged in this long. */
  public static readonly quickPickWindowMs = 60000;

  public static readonly maxQuickPicks = 6;

  public gameId: number;

  public isLoading: boolean = true;

  public hasError: boolean = false;

  /** The game isn't finished, which this version doesn't tag. */
  public isNotFinished: boolean = false;

  public playByPlay: PlayByPlay;

  public stretches: GameStretch[] = [];

  public session: TaggingSession;

  public resolution: SyncResolution;

  public grammar: TagGrammarState = TagGrammarUtils.emptyState;

  public clockState: GameClockState;

  /** Whether the page has the keyboard. */
  public isFocused: boolean = true;

  /** The cheat sheet's one line size. */
  public isBriefSheet: boolean = false;

  public flash: string = null;

  public syncBar: SyncBarView;

  public tagPad: TagPadView;

  public feed: FeedItem[] = [];

  public validKeys: Set<TagKey> = new Set<TagKey>();

  public faceoffOptions: FaceoffOption[] = [];

  public isFaceoffPickerOpen: boolean = false;

  public selectedFaceoffEventId: number = null;

  /** The faceoff the next Space is pinned to, picked from the list. */
  public armedFaceoffEventId: number = null;

  public importMessage: string = null;

  /** The tagger's clock. Replaced in tests. */
  public getNow: () => number = () => performance.timeOrigin + performance.now();

  private timer: ReturnType<typeof setInterval> = null;

  private flashUntil: number = 0;

  private marksById = new Map<string, ResolvedMark>();

  private rosterById = new Map<number, RosterSpot>();

  private feedKey: string = null;

  constructor(private route: ActivatedRoute,
              private nhlGameService: NhlGameService,
              public sessionService: TaggingSessionService) {
  }

  public get readOnly(): boolean {
    return this.sessionService.readOnly;
  }

  public get saveFailed(): boolean {
    return this.sessionService.saveFailed;
  }

  /** Like "CGY at ANA · March 1, 2026". */
  public get title(): string {
    if (!this.playByPlay) {
      return 'Tagging';
    }
    return this.playByPlay.awayTeam?.abbrev + ' at ' + this.playByPlay.homeTeam?.abbrev + ' · ' +
        dayjs(this.playByPlay.gameDate).format('MMMM D, YYYY');
  }

  /** The armed faceoff's label, like "P2 12:47 · after icing". */
  public get armedFaceoffLabel(): string {
    return this.faceoffOptions.find(option => option.eventId === this.armedFaceoffEventId)?.label ?? null;
  }

  /** Whether the page waits for Space: stopped or never synced. */
  public get isAwaitingDrop(): boolean {
    return this.syncBar?.state === 'stopped' || this.syncBar?.state === 'unsynced';
  }

  public ngOnInit(): void {
    this.isFocused = document.hasFocus();
    this.isBriefSheet = localStorage.getItem(TaggingComponent.sheetKey) === 'brief';
    this.gameId = Number(this.route.snapshot.paramMap.get('gameId'));
    if (!Number.isInteger(this.gameId) || this.gameId <= 0) {
      this.isLoading = false;
      this.hasError = true;
      return;
    }
    this.nhlGameService.getGameBundle(String(this.gameId)).then(bundle => {
      this.isLoading = false;
      if (!bundle?.playByPlay?.plays) {
        this.hasError = true;
        return;
      }
      this.playByPlay = bundle.playByPlay;
      if (!NhlGameInfoUtils.isCompletedGame(this.playByPlay.gameState)) {
        this.isNotFinished = true;
        return;
      }
      this.start();
    }).catch(() => {
      this.isLoading = false;
      this.hasError = true;
    });
  }

  public ngOnDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.session) {
      this.sessionService.onExternalChange = null;
      this.sessionService.close();
    }
  }

  @HostListener('window:blur')
  public onBlur(): void {
    this.isFocused = false;
  }

  @HostListener('window:focus')
  public onFocus(): void {
    this.isFocused = true;
  }

  /**
   * Every key the page takes goes through the grammar, unless it's typed into a field (the faceoff list, the import).
   */
  @HostListener('document:keydown', ['$event'])
  public onKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (!this.session || target?.closest?.('input, select, textarea, [contenteditable="true"]')) {
      return;
    }
    const key = TagGrammarUtils.toKey(event);
    if (!key || (event.repeat && key !== 'Backspace')) {
      if (key) {
        event.preventDefault();
      }
      return;
    }
    if (this.applyKey(key)) {
      event.preventDefault();
    }
  }

  /**
   * Applies a key, pressed or clicked on the cheat sheet.
   *
   * @param key - The key, as TagGrammarUtils.toKey names it.
   * @returns Whether the page used it.
   */
  public applyKey(key: TagKey): boolean {
    if (!this.session) {
      return false;
    }
    const now = this.getNow();
    const context: TagGrammarContext = {
      now,
      guessTeam: (event, saving) => this.guessTeam(event, saving, now),
      switchTeam: teamId => teamId === this.session.awayTeamId ? this.session.homeTeamId : this.session.awayTeamId,
      hasLastTag: this.session.tags.length > 0,
      readOnly: this.readOnly
    };
    const result = TagGrammarUtils.handleKey(this.grammar, key, context);
    this.grammar = result.state;
    this.applyActions(result.actions, now);
    this.refresh();
    return result.handled;
  }

  /** Puts a quick pick's number on the pending tag. */
  public pickSweater(sweater: number): void {
    if (this.grammar.pending && !this.readOnly) {
      this.grammar = {...this.grammar, pending: {...this.grammar.pending, digits: String(sweater),
        lastKeyAt: this.getNow()}};
      this.refresh();
    }
  }

  /** Deletes a tag from the feed. */
  public deleteTag(tagId: string): void {
    const tag = this.session?.tags.find(item => item.id === tagId);
    if (tag && this.change({...this.session, tags: this.session.tags.filter(item => item.id !== tagId)})) {
      this.showFlash('Deleted ' + this.describeTag(tag));
    }
    this.refresh();
  }

  public toggleSheet(): void {
    this.isBriefSheet = !this.isBriefSheet;
    localStorage.setItem(TaggingComponent.sheetKey, this.isBriefSheet ? 'brief' : 'full');
  }

  /** Clicking the focus banner gives the page the keyboard back. */
  public takeFocus(): void {
    window.focus();
    this.isFocused = true;
  }

  /** Opens the list of faceoffs, at the one that comes next (where the tagger stopped). */
  public openFaceoffPicker(): void {
    const suggestion = this.stretches[this.getSuggestedStretchIndex()];
    this.selectedFaceoffEventId = suggestion?.faceoffEventId ?? this.faceoffOptions[0]?.eventId ?? null;
    this.isFaceoffPickerOpen = true;
  }

  public selectFaceoff(eventId: string): void {
    this.selectedFaceoffEventId = Number(eventId);
  }

  /** Pins the next Space to the picked faceoff. */
  public armFaceoff(): void {
    this.armedFaceoffEventId = this.selectedFaceoffEventId;
    this.isFaceoffPickerOpen = false;
    (document.activeElement as HTMLElement)?.blur?.();
    this.refresh();
  }

  public cancelFaceoffPicker(): void {
    this.isFaceoffPickerOpen = false;
    this.armedFaceoffEventId = null;
    (document.activeElement as HTMLElement)?.blur?.();
    this.refresh();
  }

  /** Downloads the export file. */
  public exportTags(): void {
    if (this.session) {
      this.sessionService.download(TaggingSessionService.buildExport(this.session, this.resolution,
          this.playByPlay.plays));
    }
  }

  /** Reads an export file chosen in the import field, replacing this game's session. */
  public importTags(input: HTMLInputElement): void {
    const file = input?.files?.[0];
    if (!file || !this.session) {
      return;
    }
    file.text().then(text => {
      const session = TaggingSessionService.parseImport(text, this.gameId);
      if (this.session.tags.length && !window.confirm('Replace the ' + this.session.tags.length +
          ' tags on this page with the ' + session.tags.length + ' in the file?')) {
        return;
      }
      if (!this.sessionService.replace(session)) {
        throw new Error('This tab is read-only.');
      }
      this.session = this.sessionService.session;
      this.grammar = TagGrammarUtils.emptyState;
      this.resolveSession();
      this.importMessage = 'Imported ' + session.tags.length + (session.tags.length === 1 ? ' tag.' : ' tags.');
    }).catch((error: Error) => {
      this.importMessage = error?.message ?? "The file couldn't be read.";
    }).finally(() => {
      input.value = '';
      this.refresh();
    });
  }

  /**
   * Starts this game over: deletes its tags, Space presses, clock checks, pauses and skips, after asking when there's
   * anything to lose. For practice runs and testing.
   */
  public resetSession(): void {
    if (!this.session || this.readOnly) {
      return;
    }
    const tagCount = this.session.tags.length;
    const hasSync = this.session.anchors.length > 0 || this.session.timeline.length > 0;
    if ((tagCount || hasSync) && !window.confirm('Start this game over? This deletes ' +
        (tagCount ? tagCount + (tagCount === 1 ? ' tag' : ' tags') + ' and ' : '') + 'the clock sync.')) {
      return;
    }
    if (!this.sessionService.replace({...this.session, anchors: [], timeline: [], tags: [], nextId: 1})) {
      return;
    }
    this.session = this.sessionService.session;
    this.grammar = TagGrammarUtils.emptyState;
    this.armedFaceoffEventId = null;
    this.isFaceoffPickerOpen = false;
    this.importMessage = null;
    this.resolveSession();
    this.showFlash('Started over: Space at the opening faceoff');
    this.refresh();
  }

  /** Opens the session, then ticks the clock. */
  private start(): void {
    const playByPlay = this.playByPlay;
    this.stretches = GameClockSyncUtils.buildStretches(playByPlay);
    this.rosterById = new Map((playByPlay.rosterSpots ?? []).map(spot => [spot.playerId, spot]));
    this.faceoffOptions = this.stretches.map(stretch => this.toFaceoffOption(stretch));
    this.session = this.sessionService.open({
      gameId: playByPlay.id,
      season: playByPlay.season,
      gameType: playByPlay.gameType,
      gameDate: playByPlay.gameDate,
      awayTeamId: playByPlay.awayTeam?.id,
      homeTeamId: playByPlay.homeTeam?.id
    });
    this.sessionService.onExternalChange = () => {
      this.session = this.sessionService.session;
      this.resolveSession();
      this.refresh();
    };
    this.resolveSession();
    this.refresh();
    this.timer = setInterval(() => this.refresh(), TaggingComponent.tickMs);
  }

  private applyActions(actions: TagGrammarAction[], now: number): void {
    actions.forEach(action => {
      switch (action.kind) {
        case 'save':
          this.saveTag(action.tag);
          break;
        case 'undo':
          this.undoTag();
          break;
        case 'nudge':
          this.nudgeTag(action.ms);
          break;
        case 'drop':
          this.addDrop(action.at);
          break;
        case 'clock-check':
          this.addClockCheck(action.at, action.digits);
          break;
        case 'pause':
          this.togglePause(action.at);
          break;
        case 'skip':
          this.change({...this.session, timeline: [...this.session.timeline,
              {kind: 'skip', at: action.at, seconds: action.seconds}]});
          this.showFlash('Stream skipped ' + Math.abs(action.seconds) + ' s ' + (action.seconds < 0 ? 'back' : 'ahead'));
          break;
        case 'toggle-sheet':
          this.toggleSheet();
          break;
      }
    });
  }

  /** Stores the session's change and works the clock out again. */
  private change(session: TaggingSession): boolean {
    if (!this.sessionService.update(session)) {
      return false;
    }
    this.session = this.sessionService.session;
    this.resolveSession();
    return true;
  }

  private resolveSession(): void {
    this.resolution = GameClockSyncUtils.resolve({
      anchors: this.session.anchors,
      timeline: this.session.timeline,
      marks: this.session.tags.map(tag => ({id: tag.id, at: tag.at}))
    }, this.stretches);
    this.marksById = new Map(this.resolution.marks.map(mark => [mark.id, mark]));
    this.feedKey = null;
  }

  private saveTag(pending: PendingTag): void {
    const sweater = TagGrammarUtils.getSweater(pending);
    let teamId = pending.teamId;
    let player = this.findPlayer(teamId, sweater);
    if (!player && teamId == null && sweater != null) {
      // No team: the number decides it when only one team has it
      const matches = (this.playByPlay.rosterSpots ?? []).filter(spot => spot.sweaterNumber === sweater);
      if (matches.length === 1) {
        player = matches[0];
        teamId = player.teamId;
      }
    }
    const tag: Tag = {
      id: 't' + this.session.nextId,
      at: pending.at,
      event: pending.event,
      type: pending.type,
      teamId,
      sweater,
      playerId: player?.playerId ?? null,
      note: null
    };
    this.change({...this.session, tags: [...this.session.tags, tag], nextId: this.session.nextId + 1});
  }

  private undoTag(): void {
    const last = this.session.tags[this.session.tags.length - 1];
    if (last && this.change({...this.session, tags: this.session.tags.slice(0, -1)})) {
      this.showFlash('Undid ' + this.describeTag(last));
    }
  }

  private nudgeTag(ms: number): void {
    const last = this.session.tags[this.session.tags.length - 1];
    if (last && this.change({...this.session, tags: [...this.session.tags.slice(0, -1), {...last, at: last.at + ms}]})) {
      this.showFlash('Moved the last tag 1 s ' + (ms < 0 ? 'earlier' : 'later'));
    }
  }

  private addDrop(at: number): void {
    const refusedBefore = this.getRefusedAnchorIds();
    const anchor: SyncAnchor = {id: 'a' + this.session.nextId, at, kind: 'drop'};
    if (this.armedFaceoffEventId !== null) {
      anchor.faceoffEventId = this.armedFaceoffEventId;
      this.armedFaceoffEventId = null;
    }
    if (!this.addAnchor(anchor)) {
      return;
    }
    const status = this.resolution.anchors.find(item => item.id === anchor.id)?.status;
    if (status === 'refused') {
      this.showFlash("Play can't have reached the whistle yet: drop not used");
    } else if (this.getRefusedAnchorIds().some(id => !refusedBefore.includes(id))) {
      // The new drop fits better than one before it, like an early press followed by the real one
      this.showFlash('Two drops too close together: the earlier one is not used');
    } else if (status === 'unmatched') {
      this.showFlash("That faceoff isn't in the play-by-play");
    }
  }

  /**
   * A clock check: during play it's a sync point, while stopped it says which faceoff comes next. Unsynced counts as
   * during play, since the tagger presses Enter as the score bug ticks.
   */
  private addClockCheck(at: number, digits: string): void {
    const state = GameClockSyncUtils.getClockState(this.resolution, at, this.session.timeline);
    const stopped = state.state === 'stopped';
    const period = stopped ? (this.stretches[state.nextStretchIndex]?.period ?? state.period) : state.period;
    const position = TaggingClockUtils.toClockCheck(digits, period, this.session.gameType);
    if (!position) {
      this.showFlash("Can't read " + digits + ' as the clock');
      return;
    }
    const anchor: SyncAnchor = {id: 'a' + this.session.nextId, at, kind: stopped ? 'locate' : 'clock',
      period: position.period, elapsed: position.elapsed};
    if (!this.addAnchor(anchor)) {
      return;
    }
    const label = this.formatPosition(position);
    const status = this.resolution.anchors.find(item => item.id === anchor.id)?.status;
    if (status === 'unmatched') {
      this.showFlash((stopped ? 'No faceoff at ' : 'No play at ') + label + ' in the play-by-play');
    } else if (status === 'refused') {
      this.showFlash("The clock check at " + label + " doesn't fit the drops around it");
    } else {
      this.showFlash(stopped ? 'Next faceoff at ' + label : 'Clock set to ' + label);
    }
  }

  private getRefusedAnchorIds(): string[] {
    return (this.resolution?.anchors ?? []).filter(item => item.status === 'refused').map(item => item.id);
  }

  private addAnchor(anchor: SyncAnchor): boolean {
    return this.change({...this.session, anchors: [...this.session.anchors, anchor], nextId: this.session.nextId + 1});
  }

  private togglePause(at: number): void {
    const open = this.session.timeline.find(event => event.kind === 'pause' && event.until === null);
    const timeline = open
        ? this.session.timeline.map(event => event === open ? {...open, until: at} : event)
        : [...this.session.timeline, {kind: 'pause' as const, at, until: null}];
    if (this.change({...this.session, timeline})) {
      this.showFlash(open ? 'Stream playing' : 'Stream paused');
    }
  }

  /**
   * The likely team for a new event: from the puck's path through the stretch being played (its faceoff and its tags
   * so far), or the tags since the last sync point when the clock isn't synced.
   */
  private guessTeam(event: TagEvent, saving: PendingTag | null, now: number): number | null {
    const state = GameClockSyncUtils.getClockState(this.resolution, now, this.session.timeline);
    const stretchIndex = state.state === 'running' ? state.stretchIndex
        : state.state === 'stopped' ? state.nextStretchIndex : null;
    let tags: PossessionTag[];
    if (stretchIndex !== null) {
      tags = this.session.tags.filter(tag => this.marksById.get(tag.id)?.stretchIndex === stretchIndex);
    } else {
      const lastAnchor = Math.max(0, ...this.session.anchors.map(anchor => anchor.at));
      tags = this.session.tags.filter(tag => tag.at >= lastAnchor && now - tag.at < TaggingComponent.quickPickWindowMs);
    }
    const ordered = [...tags as Tag[]].sort((tagA, tagB) => tagA.at - tagB.at);
    return PossessionUtils.guess(event, this.stretches[stretchIndex] ?? null,
        saving ? [...ordered, saving] : ordered, this.session.awayTeamId, this.session.homeTeamId);
  }

  /** The stretch to resume at: the next faceoff while stopped, else the one after the last tagged stretch. */
  private getSuggestedStretchIndex(): number {
    if (this.clockState?.state === 'stopped' && this.clockState.nextStretchIndex !== null) {
      return this.clockState.nextStretchIndex;
    }
    const tagged = this.resolution?.marks.map(mark => mark.stretchIndex).filter(index => index !== null) ?? [];
    return tagged.length ? Math.min(Math.max(...tagged) + 1, this.stretches.length - 1) : 0;
  }

  /** Works out everything the page shows at the tagger's clock: called on each tick and after each change. */
  private refresh(): void {
    if (!this.session) {
      return;
    }
    const now = this.getNow();
    const tick = TagGrammarUtils.tick(this.grammar, now);
    if (tick.actions.length) {
      this.grammar = tick.state;
      this.applyActions(tick.actions, now);
    }
    if (this.flash && now > this.flashUntil) {
      this.flash = null;
    }
    this.clockState = GameClockSyncUtils.getClockState(this.resolution, now, this.session.timeline);
    this.syncBar = this.buildSyncBar();
    this.tagPad = this.buildTagPad(now);
    this.validKeys = TagGrammarUtils.getValidKeys(this.grammar, this.session.tags.length > 0, this.readOnly);
    const position = this.clockPosition;
    const feedKey = this.session.updatedAt + '|' + (position ? position.period + ':' + Math.floor(position.elapsed) : '');
    if (feedKey !== this.feedKey) {
      this.feedKey = feedKey;
      this.feed = this.buildFeed(position);
    }
  }

  private get clockPosition(): GameClockPosition | null {
    const state = this.clockState;
    return state?.period != null && state.elapsed != null ? {period: state.period, elapsed: state.elapsed} : null;
  }

  private get isPaused(): boolean {
    return this.session.timeline.some(event => event.kind === 'pause' && event.until === null);
  }

  private buildSyncBar(): SyncBarView {
    const state = this.clockState;
    const position = this.clockPosition;
    const score = TaggingClockUtils.getScoreAt(this.playByPlay.plays, position, this.session.awayTeamId,
        this.session.homeTeamId);
    const view: SyncBarView = {
      awayAbbrev: this.playByPlay.awayTeam?.abbrev,
      homeAbbrev: this.playByPlay.homeTeam?.abbrev,
      awayScore: score.away,
      homeScore: score.home,
      periodLabel: TaggingClockUtils.getPeriodLabel(state.period),
      clock: TaggingClockUtils.formatRemaining(state.period, state.elapsed, this.session.gameType),
      state: 'unsynced',
      stateLabel: 'Not synced',
      detail: '',
      hint: '',
      confidence: state.confidence
    };
    const armed = this.armedFaceoffLabel;
    if (state.state === 'unsynced') {
      view.hint = armed ? 'Space when the puck drops at ' + armed
          : 'Space at a puck drop, K to type the clock, or resume at a faceoff';
    } else if (state.state === 'running') {
      view.state = 'running';
      view.stateLabel = 'Running';
      view.hint = state.confidence === 'synced' ? 'E entry · X exit · R retrieval · M mark'
          : 'Clock estimated: K to check it against the score bug';
    } else {
      const stretch = this.stretches[state.stretchIndex];
      const next = this.stretches[state.nextStretchIndex];
      if (!next) {
        view.state = 'final';
        view.stateLabel = 'Final';
        view.hint = 'Export the tags to keep them';
      } else {
        view.state = 'stopped';
        view.stateLabel = stretch?.endsPeriod ? 'End of ' + TaggingClockUtils.getPeriodLabel(stretch.period)
            : 'Stopped at ' + view.clock;
        view.detail = [
          this.describeStops(stretch),
          stretch?.isTvTimeout ? 'TV timeout, commercial break' : null,
          this.describeFaceoffPlace(next)
        ].filter(part => !!part).join(' · ');
        const nextPeriod = next.period !== stretch?.period ? ' (' + TaggingClockUtils.getPeriodLabel(next.period) + ')' : '';
        view.hint = this.grammar.pending ? 'Puck dropped? Space marks it now, Shift+Space 3 s ago'
            : armed ? 'Space when the puck drops at ' + armed
            : 'Space when the puck drops' + nextPeriod;
      }
    }
    if (this.isPaused) {
      view.state = 'paused';
      view.stateLabel = 'Paused';
      view.hint = 'Shift+P when the stream plays again';
    }
    return view;
  }

  private buildTagPad(now: number): TagPadView {
    const last = this.session.tags[this.session.tags.length - 1];
    if (this.grammar.clockDigits !== null) {
      const state = this.clockState;
      const period = state.state === 'stopped'
          ? (this.stretches[state.nextStretchIndex]?.period ?? state.period) : state.period;
      const position = TaggingClockUtils.toClockCheck(this.grammar.clockDigits, period, this.session.gameType);
      return {mode: 'clock', clockCheck: position ? this.formatPosition(position) : this.grammar.clockDigits};
    }
    const pending = this.grammar.pending;
    if (!pending) {
      return {mode: 'idle', last: last ? this.describeTag(last) : null};
    }
    const sweater = TagGrammarUtils.getSweater(pending);
    const player = this.findPlayer(pending.teamId, sweater);
    const state = GameClockSyncUtils.getClockState(this.resolution, pending.at, this.session.timeline);
    return {
      mode: 'pending',
      event: EVENT_LABELS[pending.event],
      type: pending.type ? TYPE_LABELS[pending.type] : null,
      teamAbbrev: this.getAbbrev(pending.teamId),
      teamColor: pending.teamId != null ? NhlTeamColorUtils.getTeamColorOnCard(pending.teamId) : null,
      sweater: pending.digits ? '#' + pending.digits : null,
      playerName: player ? this.getPlayerName(player)
          : sweater != null && pending.teamId != null ? 'not on ' + this.getAbbrev(pending.teamId) : null,
      time: state.period != null && state.elapsed != null
          ? this.formatPosition({period: state.period, elapsed: state.elapsed}) : null,
      quickPicks: this.getQuickPicks(pending.teamId, now)
    };
  }

  /** The team's players tagged in the last minute, newest first: most likely still on the ice. */
  private getQuickPicks(teamId: number | null, now: number): QuickPick[] {
    if (teamId == null) {
      return [];
    }
    const picks: QuickPick[] = [];
    [...this.session.tags].reverse()
        .filter(tag => tag.teamId === teamId && tag.sweater != null && now - tag.at < TaggingComponent.quickPickWindowMs)
        .forEach(tag => {
          if (picks.length < TaggingComponent.maxQuickPicks && !picks.some(pick => pick.sweater === tag.sweater)) {
            const player = this.findPlayer(teamId, tag.sweater);
            picks.push({sweater: tag.sweater, name: player ? this.getPlayerName(player) : ''});
          }
        });
    return picks;
  }

  /** The tags, and the NHL's events up to the page's clock, newest first. */
  private buildFeed(position: GameClockPosition | null): FeedItem[] {
    const entries: {item: FeedItem; position: GameClockPosition | null; order: number}[] = [];
    // A faceoff at the whistle's second hasn't happened while play is stopped: it would tell who won it
    const played = this.clockState?.stretchIndex ?? -1;
    const unplayedFaceoffs = new Set(this.stretches.slice(played + 1).map(stretch => stretch.faceoffEventId));
    this.session.tags.forEach(tag => {
      const mark = this.marksById.get(tag.id);
      const tagPosition = mark?.period != null && mark.elapsed != null ? {period: mark.period, elapsed: mark.elapsed} : null;
      entries.push({
        position: tagPosition,
        order: tag.at,
        item: {
          id: tag.id,
          kind: 'tag',
          time: tagPosition ? this.formatPosition(tagPosition) : '--:--',
          label: EVENT_LABELS[tag.event],
          detail: this.describeTagDetail(tag),
          confidence: mark?.confidence ?? 'unsynced',
          reasons: mark?.reasons ?? []
        }
      });
    });
    TaggingClockUtils.getPlaysUpTo(this.playByPlay.plays, position)
        .filter(play => !HIDDEN_PLAY_TYPES.has(play.typeDescKey) && !unplayedFaceoffs.has(play.eventId))
        .forEach(play => {
          const playPosition = TaggingClockUtils.positionOf(play);
          entries.push({
            position: playPosition,
            order: play.sortOrder,
            item: {
              id: String(play.eventId),
              kind: 'nhl',
              time: this.formatPosition(playPosition),
              label: this.describePlayType(play.typeDescKey),
              detail: this.describePlay(play)
            }
          });
        });
    // Newest first: tags without a clock on top, then by the clock's second, a tag before the NHL's events in it, and
    // each by when it was made (tags) or its order in the play-by-play
    const second = (entry: {position: GameClockPosition}): GameClockPosition =>
        ({period: entry.position.period, elapsed: Math.floor(entry.position.elapsed)});
    entries.sort((entryA, entryB) => {
      if (!entryA.position || !entryB.position) {
        return (entryA.position ? 1 : 0) - (entryB.position ? 1 : 0) || entryB.order - entryA.order;
      }
      return TaggingClockUtils.compare(second(entryB), second(entryA)) ||
          (entryA.item.kind === entryB.item.kind ? entryB.order - entryA.order : entryA.item.kind === 'tag' ? -1 : 1);
    });
    return entries.slice(0, TaggingComponent.feedLimit).map(entry => entry.item);
  }

  private toFaceoffOption(stretch: GameStretch): FaceoffOption {
    const previous = this.stretches[stretch.index - 1];
    const after = !previous || previous.endsPeriod ? 'opening faceoff' : 'after ' + (this.describeStops(previous) || 'a stoppage');
    return {eventId: stretch.faceoffEventId,
      label: this.formatPosition({period: stretch.period, elapsed: stretch.start}) + ' · ' + after};
  }

  /** Why play stopped at a whistle, like "icing (LAK)" or "goal (CGY), penalty (ANA)", without the TV timeout. */
  private describeStops(stretch: GameStretch): string {
    const parts = (stretch?.stops ?? []).map(stop => {
      const team = this.getAbbrev(stop.teamId);
      const withTeam = (text: string): string => team ? text + ' (' + team + ')' : text;
      switch (stop.type) {
        case NhlPlayTypeEnum.GOAL:
          return withTeam('goal');
        case NhlPlayTypeEnum.PENALTY:
          return withTeam('penalty');
        case 'period-end':
          return null;
        default:
          return [stop.reason, stop.secondaryReason]
              .filter(reason => reason && reason !== 'tv-timeout')
              .map(reason => withTeam(TaggingComponent.humanize(reason)))
              .join(', ') || null;
      }
    }).filter(part => !!part);
    return [...new Set(parts)].join(', ');
  }

  /** Where the next faceoff is, without saying who won it: "faceoff in LAK's zone" or "neutral zone faceoff". */
  private describeFaceoffPlace(stretch: GameStretch): string {
    const winner = stretch?.faceoffWinnerTeamId;
    switch (stretch?.faceoffZone) {
      case 'N':
        return 'neutral zone faceoff';
      case 'D':
        return "faceoff in " + this.getAbbrev(winner) + "'s zone";
      case 'O': {
        const owner = PossessionUtils.otherTeam(winner, this.session.awayTeamId, this.session.homeTeamId);
        return owner != null ? "faceoff in " + this.getAbbrev(owner) + "'s zone" : null;
      }
      default:
        return null;
    }
  }

  /** Like "Entry carry CGY #48 Huberdeau". */
  private describeTag(tag: Tag): string {
    return EVENT_LABELS[tag.event] + ' ' + this.describeTagDetail(tag);
  }

  /** Like "carry CGY #48 Huberdeau". */
  private describeTagDetail(tag: Tag): string {
    const player = tag.playerId ? this.rosterById.get(tag.playerId) : null;
    return [
      tag.type ? TYPE_LABELS[tag.type] : (tag.event === 'mark' ? null : 'type?'),
      this.getAbbrev(tag.teamId),
      tag.sweater != null ? '#' + tag.sweater : null,
      player ? this.getPlayerName(player) : null
    ].filter(part => !!part).join(' ');
  }

  private describePlayType(type: string): string {
    const text = TaggingComponent.humanize(type);
    return text.charAt(0).toUpperCase() + text.substring(1);
  }

  /** Like "CGY #48 Huberdeau", or a stoppage's reason. */
  private describePlay(play: Play): string {
    const details = play.details;
    if (play.typeDescKey === 'stoppage') {
      return [details?.reason, details?.secondaryReason].filter(reason => !!reason)
          .map(reason => TaggingComponent.humanize(reason)).join(', ');
    }
    const playerId = details?.scoringPlayerId ?? details?.shootingPlayerId ?? details?.hittingPlayerId ??
        details?.committedByPlayerId ?? details?.winningPlayerId ?? details?.playerId;
    const player = playerId ? this.rosterById.get(playerId) : null;
    return [
      this.getAbbrev(details?.eventOwnerTeamId),
      player ? '#' + player.sweaterNumber + ' ' + this.getPlayerName(player) : null
    ].filter(part => !!part).join(' ');
  }

  private findPlayer(teamId: number | null, sweater: number | null): RosterSpot {
    if (teamId == null || sweater == null) {
      return null;
    }
    return (this.playByPlay.rosterSpots ?? []).find(spot => spot.teamId === teamId && spot.sweaterNumber === sweater);
  }

  private getPlayerName(player: RosterSpot): string {
    return player?.lastName?.default ?? '';
  }

  private getAbbrev(teamId: number | null): string {
    if (teamId == null || !this.playByPlay) {
      return null;
    }
    if (teamId === this.playByPlay.awayTeam?.id) {
      return this.playByPlay.awayTeam.abbrev;
    }
    return teamId === this.playByPlay.homeTeam?.id ? this.playByPlay.homeTeam.abbrev : null;
  }

  /** Like "P2 12:47". */
  private formatPosition(position: GameClockPosition): string {
    return TaggingClockUtils.getPeriodLabel(position.period) + ' ' +
        TaggingClockUtils.formatRemaining(position.period, position.elapsed, this.session?.gameType);
  }

  private showFlash(message: string): void {
    this.flash = message;
    this.flashUntil = this.getNow() + TaggingComponent.flashMs;
  }

  /** "goalie-stopped-after-sog" to "goalie stopped after shot". */
  private static humanize(key: string): string {
    return (key ?? '').replace(/-/g, ' ').replace(/\bsog\b/g, 'shot');
  }

}
