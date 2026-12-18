import {CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {ActivatedRoute, convertToParamMap} from '@angular/router';
import {AppTestingModule} from '@shared/testing/app-testing.module';
import {
  derivedLivePlayByPlay,
  mockGameBoxscore,
  mockGameLanding,
  mockGamePlayByPlay,
  mockGameRightRail
} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';
import {PlayByPlay} from '@shared/models/nhl-web-api/play-by-play.model';
import {TaggingExport} from '@shared/models/tagging/tagging-session.model';
import {TaggingComponent} from './tagging.component';
import {TaggingSessionService} from './tagging-session.service';

describe('TaggingComponent', () => {
  let component: TaggingComponent;
  let fixture: ComponentFixture<TaggingComponent>;
  let httpMock: HttpTestingController;
  let sessionService: TaggingSessionService;
  /** The tagger's clock, which the tests move. */
  let now: number;

  /**
   * Calgary at Anaheim, March 1 2026. Anaheim won the opening faceoff at center ice, play ran to 19:52 (a goalie
   * freeze), and the next faceoff, at 19:52, was in Calgary's zone. Killorn wears 17 for Anaheim.
   */
  const gameId = 2025020952;
  const gameUrl = '/api/nhl/gamecenter/' + gameId;
  const start = 1_765_000_000_000;

  function clearStorage(): void {
    Object.keys(localStorage).filter(key => key.startsWith('hokmob.tagging.')).forEach(key => localStorage.removeItem(key));
  }

  async function create(playByPlay: PlayByPlay = mockGamePlayByPlay(gameId)): Promise<void> {
    fixture = TestBed.createComponent(TaggingComponent);
    component = fixture.componentInstance;
    component.getNow = () => now;
    fixture.detectChanges();
    httpMock.expectOne(gameUrl + '/landing').flush(mockGameLanding(gameId));
    httpMock.expectOne(gameUrl + '/play-by-play').flush(playByPlay);
    httpMock.expectOne(gameUrl + '/boxscore').flush(mockGameBoxscore(gameId));
    httpMock.expectOne(gameUrl + '/right-rail').flush(mockGameRightRail(gameId));
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  }

  /** Moves the tagger's clock to `ms` after the start and lets the page tick. */
  function at(ms: number): void {
    now = start + ms;
    (component as any).refresh();
    fixture.detectChanges();
  }

  /** Presses keys at `ms` after the start. */
  function press(ms: number, ...keys: string[]): void {
    at(ms);
    keys.forEach(key => component.applyKey(key));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    clearStorage();
    now = start;
    await TestBed.configureTestingModule({
      imports: [AppTestingModule],
      declarations: [TaggingComponent],
      providers: [{provide: ActivatedRoute, useValue: {snapshot: {paramMap: convertToParamMap({gameId: String(gameId)})}}}],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();
    spyOn(console, 'error');
    httpMock = TestBed.inject(HttpTestingController);
    sessionService = TestBed.inject(TaggingSessionService);
  });

  afterEach(() => {
    fixture?.destroy();
    httpMock.verify();
    clearStorage();
  });

  describe('loading', () => {
    it('should show placeholders while the game loads, then the page, waiting for the first sync', async () => {
      fixture = TestBed.createComponent(TaggingComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('.skeleton-block').length).toBe(3);
      fixture.destroy();
      httpMock.match(() => true);
      fixture = null;

      await create();
      expect(component.title).toBe('CGY at ANA · March 1, 2026');
      expect(component.syncBar.state).toBe('unsynced');
      expect(component.syncBar.clock).toBe('--:--');
      expect(component.syncBar.hint).toContain('Space at a puck drop');
      expect(fixture.nativeElement.querySelector('app-sync-bar').view).toBe(component.syncBar);
      expect(component.faceoffOptions.length).toBe(76);
      expect(component.faceoffOptions[1].label).toBe('P1 19:52 · after goalie stopped after shot');
    });

    it('should not tag a game that isn\'t finished', async () => {
      await create(derivedLivePlayByPlay());
      expect(component.isNotFinished).toBeTrue();
      expect(component.session).toBeUndefined();
      expect(fixture.nativeElement.querySelector('.page-message').textContent).toContain("isn't finished");
    });

    it('should say when the game can\'t be loaded', async () => {
      fixture = TestBed.createComponent(TaggingComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();
      httpMock.expectOne(gameUrl + '/landing').flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      httpMock.match(() => true);
      await new Promise(resolve => setTimeout(resolve));
      fixture.detectChanges();
      expect(component.hasError).toBeTrue();
      expect(fixture.nativeElement.querySelector('.page-message').textContent).toContain("couldn't be loaded");
    });
  });

  describe('the clock', () => {
    beforeEach(async () => await create());

    it('should run from Space at the opening faceoff, and stop by itself at the whistle', () => {
      press(0, 'Space');
      at(5000);
      expect(component.syncBar.state).toBe('running');
      expect(component.syncBar.periodLabel).toBe('P1');
      expect(component.syncBar.clock).toBe('19:55');
      expect(component.syncBar.confidence).toBe('synced');
      at(9000);
      expect(component.syncBar.state).toBe('stopped');
      expect(component.syncBar.stateLabel).toBe('Stopped at 19:52');
      expect(component.syncBar.detail).toBe("goalie stopped after shot · faceoff in CGY's zone");
      expect(component.syncBar.hint).toBe('Space when the puck drops');
      expect(component.isAwaitingDrop).toBeTrue();
    });

    it('should show the score as of the clock only', () => {
      // Calgary's first goal came at 9:41 of the first, which a pinned drop at its faceoff (9:41) is after
      const goalFaceoff = component.faceoffOptions.find(option => option.label.startsWith('P1 10:19 · after goal'));
      component.openFaceoffPicker();
      component.selectFaceoff(String(goalFaceoff.eventId));
      component.armFaceoff();
      press(0, 'Space');
      expect(component.syncBar.clock).toBe('10:19');
      expect([component.syncBar.awayScore, component.syncBar.homeScore]).toEqual([1, 0]);
    });

    it('should resume at a faceoff picked from the list, at the one after where the tagger stopped', () => {
      component.openFaceoffPicker();
      expect(component.selectedFaceoffEventId).toBe(component.faceoffOptions[0].eventId);
      component.selectFaceoff(String(component.faceoffOptions[10].eventId));
      component.armFaceoff();
      expect(component.syncBar.hint).toBe('Space when the puck drops at ' + component.faceoffOptions[10].label);
      press(1000, 'Space');
      expect(component.session.anchors[0]).toEqual(jasmine.objectContaining({kind: 'drop',
        faceoffEventId: component.faceoffOptions[10].eventId}));
      expect(component.armedFaceoffEventId).toBeNull();
      expect(component.syncBar.state).toBe('running');
      expect(component.syncBar.clock).toBe(component.faceoffOptions[10].label.substring(3, 8));
    });

    it('should cancel a picked faceoff', () => {
      component.openFaceoffPicker();
      component.armFaceoff();
      component.cancelFaceoffPicker();
      expect(component.armedFaceoffEventId).toBeNull();
    });

    it('should mark Shift+Space 3 seconds before the press', () => {
      press(3000, 'Shift+Space');
      expect(component.session.anchors[0].at).toBe(start);
      expect(component.syncBar.clock).toBe('19:57');
    });

    it('should set the clock from a clock check during play', () => {
      press(0, 'K', '2', '0', '0', '0', 'Enter');
      expect(component.session.anchors[0]).toEqual(jasmine.objectContaining({kind: 'clock', period: 1, elapsed: 0}));
      expect(component.flash).toBe('Clock set to P1 20:00');
      at(4000);
      expect(component.syncBar.clock).toBe('19:56');
      expect(component.syncBar.state).toBe('running');
    });

    it('should store a clock check while stopped as the next faceoff, and wait for Space', () => {
      press(0, 'Space');
      press(20_000, 'K', '1', '9', '5', '2', 'Enter');
      expect(component.session.anchors[1]).toEqual(jasmine.objectContaining({kind: 'locate', period: 1, elapsed: 8}));
      expect(component.flash).toBe('Next faceoff at P1 19:52');
      expect(component.syncBar.state).toBe('stopped');
    });

    it('should show the clock check as it\'s typed, and refuse one it can\'t read', () => {
      press(0, 'K', '1', '2', '4', '7');
      expect(component.tagPad).toEqual({mode: 'clock', clockCheck: 'P1 12:47'});
      press(500, 'Escape', 'K', '9', '9', 'Enter');
      expect(component.session.anchors).toEqual([]);
      expect(component.flash).toBe("Can't read 99 as the clock");
    });

    it('should use only one of two Spaces sooner apart than play could have reached the whistle, and say so', () => {
      press(0, 'Space');
      press(2000, 'Space');
      // Either press could be the real drop: the sync engine keeps the one that fits best
      expect(component.flash).toMatch(/drop not used|earlier one is not used/);
      expect(component.resolution.anchors.filter(anchor => anchor.status === 'refused').length).toBe(1);
    });

    it('should stop the clock while the stream is paused, and run it again on resume', () => {
      press(0, 'Space');
      press(3000, 'Shift+P');
      expect(component.flash).toBe('Stream paused');
      at(30_000);
      expect(component.syncBar.state).toBe('paused');
      expect(component.syncBar.clock).toBe('19:57');
      press(30_000, 'Shift+P');
      at(32_000);
      expect(component.syncBar.state).toBe('running');
      expect(component.syncBar.clock).toBe('19:55');
    });

    it('should follow the stream\'s 10 second skips', () => {
      press(0, 'Space');
      press(6000, 'ArrowLeft');
      expect(component.flash).toBe('Stream skipped 10 s back');
      expect(component.session.timeline).toEqual([{kind: 'skip', at: start + 6000, seconds: -10}]);
      press(6000, 'ArrowRight');
      expect(component.session.timeline.length).toBe(2);
    });

    it('should hide the flash after a moment', () => {
      press(0, 'Shift+P');
      at(TaggingComponent.flashMs + 1);
      expect(component.flash).toBeNull();
    });
  });

  describe('tagging', () => {
    beforeEach(async () => {
      await create();
      press(0, 'Space');
    });

    it('should build a tag from its keys, guess the team and find the player', () => {
      press(2000, 'E');
      expect(component.tagPad.mode).toBe('pending');
      // Anaheim won the opening faceoff at center ice, so the entry is theirs
      expect(component.tagPad.teamAbbrev).toBe('ANA');
      press(2500, 'C', '1', '7');
      expect(component.tagPad.type).toBe('carry');
      expect(component.tagPad.sweater).toBe('#17');
      expect(component.tagPad.playerName).toBe('Killorn');
      expect(component.tagPad.time).toBe('P1 19:58');
      press(3000, 'Enter');
      expect(component.session.tags).toEqual([{id: 't2', at: start + 2000, event: 'entry', type: 'carry', teamId: 24,
        sweater: 17, playerId: 8473986, note: null}]);
      expect(component.tagPad).toEqual({mode: 'idle', last: 'Entry carry ANA #17 Killorn'});
      expect(component.feed[0]).toEqual(jasmine.objectContaining({kind: 'tag', time: 'P1 19:58', label: 'Entry',
        detail: 'carry ANA #17 Killorn', confidence: 'synced'}));
    });

    it('should switch the team with Tab, and say when the number isn\'t on it', () => {
      // Trouba's 65 is Anaheim's only
      press(2000, 'E', 'Tab', '6', '5');
      expect(component.tagPad.teamAbbrev).toBe('CGY');
      expect(component.tagPad.playerName).toBe('not on CGY');
    });

    it('should save a pending tag after 4 seconds without a key', () => {
      press(2000, 'X', 'P');
      at(5900);
      expect(component.session.tags.length).toBe(0);
      at(6100);
      expect(component.session.tags.map(tag => tag.event)).toEqual(['exit']);
      expect(component.grammar.pending).toBeNull();
    });

    it('should save the pending tag when the next event key starts another', () => {
      press(2000, 'E', 'D');
      press(4000, 'R', 'S');
      expect(component.session.tags.map(tag => tag.type)).toEqual(['dump']);
      // After Anaheim's dump-in, Calgary defends its zone: the retrieval is theirs
      expect(component.tagPad.teamAbbrev).toBe('CGY');
    });

    it('should undo the last tag with Backspace and move it with [ and ]', () => {
      press(2000, 'E', 'Enter');
      press(3000, 'X', 'Enter');
      press(3500, ']', ']');
      expect(component.session.tags[1].at).toBe(start + 5000);
      expect(component.flash).toBe('Moved the last tag 1 s later');
      press(4000, 'Backspace');
      expect(component.session.tags.map(tag => tag.event)).toEqual(['entry']);
      expect(component.flash).toBe('Undid Exit type? CGY');
    });

    it('should delete a tag from the feed', () => {
      press(2000, 'M', 'Enter');
      component.deleteTag(component.session.tags[0].id);
      expect(component.session.tags).toEqual([]);
    });

    it('should put a quick pick\'s number on the pending tag', () => {
      press(1000, 'E', '1', '7', 'Enter');
      press(2000, 'E');
      expect(component.tagPad.quickPicks).toEqual([{sweater: 17, name: 'Killorn'}]);
      component.pickSweater(17);
      expect(component.grammar.pending.digits).toBe('17');
    });

    it('should ask about a missed drop when tagging while stopped', () => {
      at(9000);
      press(9500, 'E');
      expect(component.syncBar.hint).toBe('Puck dropped? Space marks it now, Shift+Space 3 s ago');
    });

    it('should list the NHL\'s events up to the clock, newest first, after the tags', () => {
      at(9000);
      const labels = component.feed.map(item => item.time + ' ' + item.label);
      expect(labels[0]).toBe('P1 19:52 Stoppage');
      expect(labels).toContain('P1 20:00 Faceoff');
      expect(component.feed.every(item => item.kind === 'nhl')).toBeTrue();
    });

    it('should save the session, so it opens again after a reload', async () => {
      press(2000, 'E', 'C', 'Enter');
      fixture.destroy();
      fixture = null;
      expect(JSON.parse(localStorage.getItem('hokmob.tagging.' + gameId)).tags.length).toBe(1);
      await create();
      expect(component.session.tags.map(tag => tag.type)).toEqual(['carry']);
      expect(component.session.anchors.length).toBe(1);
    });

    it('should take no keys in a read-only tab', () => {
      sessionService.readOnly = true;
      press(2000, 'E', 'Space');
      expect(component.grammar.pending).toBeNull();
      expect(component.session.anchors.length).toBe(1);
      expect(component.validKeys.has('E')).toBeFalse();
      sessionService.readOnly = false;
    });

    it('should export the session', () => {
      press(2000, 'E', 'C', 'Enter');
      const download = spyOn(sessionService, 'download');
      component.exportTags();
      const file: TaggingExport = download.calls.mostRecent().args[0];
      expect(file.gameId).toBe(gameId);
      expect(file.tags[0]).toEqual(jasmine.objectContaining({event: 'entry', period: 1, elapsed: 2, clock: 'synced'}));
    });

    it('should import an export, replacing the session', async () => {
      const file = TaggingSessionService.buildExport({...component.session, tags: [{id: 't9', at: start + 1000,
        event: 'mark', type: null, teamId: null, sweater: null, playerId: null, note: null}]}, component.resolution,
        mockGamePlayByPlay(gameId).plays);
      const input = {files: [new File([JSON.stringify(file)], 'tags.json')], value: 'tags.json'} as unknown as HTMLInputElement;
      component.importTags(input);
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(component.importMessage).toBe('Imported 1 tag.');
      expect(component.session.tags.map(tag => tag.id)).toEqual(['t9']);
      expect(component.session.nextId).toBe(10);
      expect(input.value).toBe('');
    });

    it('should start the game over after asking', () => {
      press(2000, 'E', 'C', 'Enter');
      press(3000, 'Shift+P');
      const confirm = spyOn(window, 'confirm').and.returnValue(true);
      component.resetSession();
      expect(confirm).toHaveBeenCalledWith('Start this game over? This deletes 1 tag and the clock sync.');
      expect(component.session.tags).toEqual([]);
      expect(component.session.anchors).toEqual([]);
      expect(component.session.timeline).toEqual([]);
      expect(component.session.nextId).toBe(1);
      expect(JSON.parse(localStorage.getItem('hokmob.tagging.' + gameId)).anchors).toEqual([]);
      expect(component.clockState.state).toBe('unsynced');
      expect(component.flash).toBe('Started over: Space at the opening faceoff');
    });

    it('should keep the session when the reset is cancelled', () => {
      press(2000, 'E', 'C', 'Enter');
      spyOn(window, 'confirm').and.returnValue(false);
      component.resetSession();
      expect(component.session.tags.length).toBe(1);
      expect(component.session.anchors.length).toBe(1);
    });

    it('should not reset in a read-only tab', () => {
      press(2000, 'E', 'C', 'Enter');
      sessionService.readOnly = true;
      const confirm = spyOn(window, 'confirm');
      component.resetSession();
      expect(confirm).not.toHaveBeenCalled();
      expect(component.session.tags.length).toBe(1);
      sessionService.readOnly = false;
    });

    it('should say why an import was refused', async () => {
      const input = {files: [new File(['{"format": "x"}'], 'tags.json')], value: 'x'} as unknown as HTMLInputElement;
      component.importTags(input);
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(component.importMessage).toBe("The file isn't a HokMob tagging export.");
    });
  });

  describe('keys and focus', () => {
    beforeEach(async () => await create());

    function keydown(init: KeyboardEventInit, target: EventTarget = document): KeyboardEvent {
      const event = new KeyboardEvent('keydown', {bubbles: true, cancelable: true, ...init});
      target.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    }

    it('should take the keys pressed anywhere on the page, and stop their browser action', () => {
      const space = keydown({key: ' ', code: 'Space'});
      expect(space.defaultPrevented).toBeTrue();
      expect(component.session.anchors.length).toBe(1);
      const entry = keydown({key: 'e', code: 'KeyE'});
      expect(entry.defaultPrevented).toBeTrue();
      expect(component.grammar.pending.event).toBe('entry');
    });

    it('should leave keys typed into a field, held keys and browser shortcuts alone', () => {
      const field = document.createElement('input');
      document.body.appendChild(field);
      keydown({key: 'e', code: 'KeyE'}, field);
      field.remove();
      expect(component.grammar.pending).toBeNull();
      keydown({key: 'e', code: 'KeyE', repeat: true});
      expect(component.grammar.pending).toBeNull();
      const reload = keydown({key: 'r', code: 'KeyR', ctrlKey: true});
      expect(reload.defaultPrevented).toBeFalse();
    });

    it('should light the cheat sheet from the grammar\'s step', () => {
      component.applyKey('M');
      fixture.detectChanges();
      const sheet = fixture.nativeElement.querySelector('app-cheat-sheet');
      expect(sheet.pendingEvent).toBe('mark');
      expect(sheet.validKeys.has('Tab')).toBeTrue();
      expect(sheet.awaitingDrop).toBeTrue();
    });

    it('should switch the cheat sheet\'s size with ?, and remember it', () => {
      component.applyKey('?');
      expect(component.isBriefSheet).toBeTrue();
      expect(localStorage.getItem(TaggingComponent.sheetKey)).toBe('brief');
      component.applyKey('?');
      expect(localStorage.getItem(TaggingComponent.sheetKey)).toBe('full');
      localStorage.removeItem(TaggingComponent.sheetKey);
    });

    it('should show the focus banner when the page loses the keyboard, and take it back on click', () => {
      window.dispatchEvent(new Event('blur'));
      fixture.detectChanges();
      const banner = fixture.nativeElement.querySelector('.focus-banner');
      expect(banner.textContent).toBe('Not receiving keys: click here');
      banner.click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.focus-banner')).toBeNull();
    });

    it('should show the read-only and storage full banners', () => {
      sessionService.readOnly = true;
      sessionService.saveFailed = true;
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.read-only-banner')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.save-banner').textContent).toContain("can't save");
      sessionService.readOnly = false;
      sessionService.saveFailed = false;
    });
  });

});
