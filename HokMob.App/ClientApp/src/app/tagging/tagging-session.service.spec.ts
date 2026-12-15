import {NgZone} from '@angular/core';
import {fakeAsync, TestBed, tick} from '@angular/core/testing';
import {TaggingGameInfo, TaggingSessionService} from './tagging-session.service';
import {TaggingExport, TaggingSession} from "@shared/models/tagging/tagging-session.model";
import {GameClockSyncUtils} from "@shared/utils/game-clock-sync-utils";
import {mockGamePlayByPlay} from "@shared/testing/nhl-api-mocks/nhl-api-mocks";
import {NhlGameTypeEnum} from "@shared/enums/nhl-game-type.enum";

describe('TaggingSessionService', () => {
  let service: TaggingSessionService;
  const services: TaggingSessionService[] = [];

  /** Calgary at Anaheim, March 1 2026, as the page opens it. */
  const game: TaggingGameInfo = {
    gameId: 2025020952, season: 20252026, gameType: NhlGameTypeEnum.REGULAR_SEASON, gameDate: '2026-03-01',
    awayTeamId: 20, homeTeamId: 24
  };

  /** The opening faceoff's event ID in the play-by-play. */
  const openingFaceoff = 53;

  function clearStorage(): void {
    Object.keys(localStorage).filter(key => key.startsWith('hokmob.tagging.')).forEach(key => localStorage.removeItem(key));
  }

  /** Another tab's service. */
  function otherTab(): TaggingSessionService {
    const other = new TaggingSessionService(TestBed.inject(NgZone));
    services.push(other);
    return other;
  }

  async function waitFor(condition: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 50 && !condition(); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
  }

  function stored(gameId: number = game.gameId): TaggingSession {
    return JSON.parse(localStorage.getItem('hokmob.tagging.' + gameId));
  }

  beforeEach(() => {
    clearStorage();
    TestBed.configureTestingModule({});
    service = TestBed.inject(TaggingSessionService);
    services.push(service);
    spyOn(console, 'error');
  });

  afterEach(async () => {
    services.splice(0).forEach(item => item.close());
    // Lets the closed tabs' last messages go by before the next test opens its own
    await new Promise(resolve => setTimeout(resolve, 20));
    clearStorage();
  });

  describe('open', () => {
    it('should start an empty session for a game not tagged yet, without saving it', () => {
      const session = service.open(game);
      expect(session.gameId).toBe(2025020952);
      expect(session.awayTeamId).toBe(20);
      expect(session.tags).toEqual([]);
      expect(session.nextId).toBe(1);
      expect(service.readOnly).toBeFalse();
      expect(stored()).toBeNull();
    });

    it('should open the saved session', () => {
      const saved: TaggingSession = {...game, anchors: [{id: 'a1', at: 5, kind: 'drop'}], timeline: [], tags: [],
        nextId: 2, createdAt: 1, updatedAt: 2};
      localStorage.setItem('hokmob.tagging.2025020952', JSON.stringify(saved));
      expect(service.open(game)).toEqual(saved);
    });

    it('should start over when the saved session can\'t be read', () => {
      localStorage.setItem('hokmob.tagging.2025020952', '{not json');
      expect(service.open(game).anchors).toEqual([]);
      localStorage.setItem('hokmob.tagging.2025020952', JSON.stringify({gameId: 2025020952}));
      expect(service.open(game).anchors).toEqual([]);
    });
  });

  describe('saving', () => {
    it('should save about 300 ms after a change, once for several changes', fakeAsync(() => {
      const session = service.open(game);
      const setItem = spyOn(localStorage, 'setItem').and.callThrough();
      service.update({...session, nextId: 2});
      tick(200);
      service.update({...service.session, nextId: 3});
      tick(299);
      expect(stored()).toBeNull();
      tick(1);
      expect(stored().nextId).toBe(3);
      // The session and the index
      expect(setItem).toHaveBeenCalledTimes(2);
    }));

    it('should keep an index of the tagged games, the latest first', fakeAsync(() => {
      const session = service.open(game);
      service.update({...session, tags: [{id: 't1', at: 1, event: 'mark', type: null, teamId: null, sweater: null,
        playerId: null, note: null}]});
      tick(300);
      service.open({...game, gameId: 2025021057, awayTeamId: 6, homeTeamId: 10, gameDate: '2026-03-15'});
      service.update(service.session);
      tick(300);
      const index = service.getIndex();
      expect(index.map(entry => entry.gameId)).toEqual([2025021057, 2025020952]);
      expect(index[1]).toEqual(jasmine.objectContaining({tagCount: 1, gameDate: '2026-03-01', awayTeamId: 20}));
    }));

    it('should save a waiting change at once on pagehide', () => {
      service.open(game);
      service.update({...service.session, nextId: 9});
      window.dispatchEvent(new Event('pagehide'));
      expect(stored().nextId).toBe(9);
    });

    it('should save an import at once', () => {
      service.open(game);
      expect(service.replace({...service.session, nextId: 4})).toBeTrue();
      expect(stored().nextId).toBe(4);
    });

    it('should say when the browser refuses to save, and when it saves again', () => {
      service.open(game);
      const onChange = jasmine.createSpy('onExternalChange');
      service.onExternalChange = onChange;
      const setItem = spyOn(localStorage, 'setItem').and.throwError(new DOMException('Full', 'QuotaExceededError'));
      service.update(service.session);
      service.flush();
      expect(service.saveFailed).toBeTrue();
      expect(onChange).toHaveBeenCalledTimes(1);
      setItem.and.callThrough();
      service.update(service.session);
      service.flush();
      expect(service.saveFailed).toBeFalse();
      expect(onChange).toHaveBeenCalledTimes(2);
    });

    it('should read an empty or broken index as no games', () => {
      expect(service.getIndex()).toEqual([]);
      localStorage.setItem('hokmob.tagging.index', '{"gameId": 1}');
      expect(service.getIndex()).toEqual([]);
      localStorage.setItem('hokmob.tagging.index', 'nope');
      expect(service.getIndex()).toEqual([]);
    });
  });

  describe('two tabs', () => {
    it('should make the tab opened second read-only, and ignore its changes', async () => {
      service.open(game);
      service.replace({...service.session, nextId: 5});
      const second = otherTab();
      second.open(game);
      await waitFor(() => second.readOnly);
      expect(second.readOnly).toBeTrue();
      expect(service.readOnly).toBeFalse();
      expect(second.update({...second.session, nextId: 99})).toBeFalse();
      second.flush();
      expect(stored().nextId).toBe(5);
    });

    it('should take over only when the tab that has the game closes', async () => {
      service.open(game);
      const second = otherTab();
      second.open(game);
      await waitFor(() => second.readOnly);
      const third = otherTab();
      third.open({...game, gameId: 2025021057});
      third.close();
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(second.readOnly).toBeTrue();
    });

    it('should leave tabs on different games alone', async () => {
      service.open(game);
      const second = otherTab();
      second.open({...game, gameId: 2025021057});
      await new Promise(resolve => setTimeout(resolve, 50));
      expect(second.readOnly).toBeFalse();
    });

    it('should hand the game to the read-only tab when the first closes, with what it saved', async () => {
      service.open(game);
      const second = otherTab();
      second.open(game);
      await waitFor(() => second.readOnly);
      service.replace({...service.session, nextId: 7});
      const onChange = jasmine.createSpy('onExternalChange');
      second.onExternalChange = onChange;
      service.close();
      await waitFor(() => !second.readOnly);
      expect(second.readOnly).toBeFalse();
      expect(second.session.nextId).toBe(7);
      expect(onChange).toHaveBeenCalled();
    });
  });

  describe('export', () => {
    /** A drop at the opening faceoff, a tag 5 seconds into play and one before the drop. */
    function taggedSession(): TaggingSession {
      return {
        ...game,
        anchors: [{id: 'a1', at: 100_000, kind: 'drop', faceoffEventId: openingFaceoff}],
        timeline: [{kind: 'skip', at: 90_000, seconds: -10}],
        tags: [
          {id: 't3', at: 105_000, event: 'entry', type: 'carry', teamId: 24, sweater: 17, playerId: 8473986, note: null},
          {id: 't2', at: 50_000, event: 'mark', type: null, teamId: null, sweater: null, playerId: null, note: null}
        ],
        nextId: 4,
        createdAt: 1,
        updatedAt: 2
      };
    }

    function exported(): TaggingExport {
      const playByPlay = mockGamePlayByPlay(2025020952);
      const session = taggedSession();
      const resolution = GameClockSyncUtils.resolve({anchors: session.anchors, timeline: session.timeline,
        marks: session.tags}, GameClockSyncUtils.buildStretches(playByPlay));
      return TaggingSessionService.buildExport(session, resolution, playByPlay.plays, new Date('2026-12-14T21:30:00Z'));
    }

    it('should hold the raw record and the game', () => {
      const file = exported();
      expect(file.format).toBe('hokmob-tagging');
      expect(file.version).toBe(1);
      expect(file.gameId).toBe(2025020952);
      expect(file.season).toBe(20252026);
      expect(file.exportedAt).toBe('2026-12-14T21:30:00.000Z');
      expect(file.sync.anchors).toEqual(taggedSession().anchors);
      expect(file.sync.timeline).toEqual(taggedSession().timeline);
    });

    it('should give each tag, in time order, its resolved clock and situation', () => {
      const [mark, entry] = exported().tags;
      expect(entry).toEqual({id: 't3', at: 105_000, event: 'entry', type: 'carry', teamId: 24, sweater: 17,
        playerId: 8473986, note: null, period: 1, elapsed: 5, clock: 'synced', reasons: [], situationCode: '1551',
        onIce: null});
      expect(mark.id).toBe('t2');
      expect(mark.clock).toBe('unsynced');
      expect(mark.period).toBeNull();
      expect(mark.elapsed).toBeNull();
      expect(mark.situationCode).toBeNull();
      expect(mark.reasons).toContain('no-sync');
    });

    it('should read its own export back, without the resolved fields', () => {
      const session = TaggingSessionService.parseImport(JSON.stringify(exported()), 2025020952);
      expect(session.anchors).toEqual(taggedSession().anchors);
      expect(session.timeline).toEqual(taggedSession().timeline);
      expect(session.tags.map(tag => tag.id)).toEqual(['t2', 't3']);
      expect(session.tags[1]).toEqual(taggedSession().tags[0]);
      expect(session.nextId).toBe(4);
      expect(session.awayTeamId).toBe(20);
    });

    it('should refuse a file that isn\'t JSON, isn\'t a tagging export, or is another version or game', () => {
      const file = exported();
      expect(() => TaggingSessionService.parseImport('{oops', 2025020952)).toThrowError("The file isn't JSON.");
      expect(() => TaggingSessionService.parseImport('{"format": "other"}', 2025020952))
          .toThrowError("The file isn't a HokMob tagging export.");
      expect(() => TaggingSessionService.parseImport(JSON.stringify({...file, version: 2}), 2025020952))
          .toThrowError(/version \(2\)/);
      expect(() => TaggingSessionService.parseImport(JSON.stringify(file), 2025021057))
          .toThrowError('The file is for game 2025020952, not this one.');
    });

    it('should download the file under the game\'s name', () => {
      spyOn(URL, 'createObjectURL').and.returnValue('blob:tags');
      spyOn(URL, 'revokeObjectURL');
      let downloaded: HTMLAnchorElement;
      spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
        downloaded = this;
      });
      service.download(exported());
      expect(downloaded.download).toBe('hokmob-tags-2025020952.json');
      expect(downloaded.href).toBe('blob:tags');
    });
  });

});
