import {GameClockSyncUtils} from "@shared/utils/game-clock-sync-utils";
import {GameStretch, ResolvedMark, SyncAnchor, SyncResolution} from "@shared/models/tagging/game-clock-sync.model";
import {NhlPeriodTypeEnum} from "@shared/enums/nhl-period-type.enum";
import {
  MockGamecenterGameId,
  mockGamePlayByPlay,
  mockLiveNstPlayByPlay
} from "@shared/testing/nhl-api-mocks/nhl-api-mocks";
import {
  SIMULATION_START,
  SimulatedSession,
  SimulatedSlips,
  simulateTagging
} from "@shared/testing/tagging-simulator";

/** A real game's stretches. */
function stretchesOf(gameId: MockGamecenterGameId): GameStretch[] {
  return GameClockSyncUtils.buildStretches(mockGamePlayByPlay(gameId));
}

/** The synced marks that are more than a second off their real clock, or in the wrong period. */
function wrongSynced(session: SimulatedSession, resolution: SyncResolution): ResolvedMark[] {
  return resolution.marks.filter(mark => {
    const truth = session.truth.get(mark.id);
    return mark.confidence === 'synced' && (mark.period !== truth.period || Math.abs(mark.elapsed - truth.elapsed) > 1);
  });
}

/** The marks made in a stretch. */
function marksIn(session: SimulatedSession, resolution: SyncResolution, stretchIndex: number): ResolvedMark[] {
  return resolution.marks.filter(mark => session.truth.get(mark.id).stretchIndex === stretchIndex);
}

/** The stretches whose first Space press wasn't matched to their own faceoff. */
function misplacedDrops(session: SimulatedSession, resolution: SyncResolution): number[] {
  return [...session.dropsByStretch.entries()]
      .filter(([stretchIndex, ids]) => {
        const anchor = resolution.anchors.find(item => item.id === ids[0]);
        return anchor.status !== 'used' || anchor.stretchIndex !== stretchIndex;
      })
      .map(([stretchIndex]) => stretchIndex);
}

/** Simulates a session on a game and resolves it. */
function run(gameId: MockGamecenterGameId, seed: number, slips?: SimulatedSlips):
    {stretches: GameStretch[]; session: SimulatedSession; resolution: SyncResolution} {
  const stretches = stretchesOf(gameId);
  const session = simulateTagging(stretches, {seed, slips});
  return {stretches, session, resolution: GameClockSyncUtils.resolve(session.input, stretches)};
}

describe('GameClockSyncUtils', () => {

  describe('buildStretches', () => {
    it('should cut a real shootout game into one stretch per faceoff, leaving out the shootout', () => {
      const stretches = stretchesOf(2025020952);
      expect(stretches.length).toBe(76);
      expect(stretches[0]).toEqual(jasmine.objectContaining({
        index: 0, faceoffEventId: 53, period: 1, periodType: NhlPeriodTypeEnum.REGULATION, start: 0, end: 8,
        endsPeriod: false, isTvTimeout: false
      }));
      expect(stretches[0].stops.map(stop => stop.reason)).toEqual(['goalie-stopped-after-sog']);
      expect(stretches[75]).toEqual(jasmine.objectContaining({
        faceoffEventId: 1287, period: 4, periodType: NhlPeriodTypeEnum.OVERTIME, start: 275, end: 300, endsPeriod: true
      }));
      expect(stretches.every(stretch => stretch.end !== null && stretch.end >= stretch.start)).toBeTrue();
    });

    it('should keep every stop at a whistle, like a penalty and the TV timeout taken with it', () => {
      const stretch = stretchesOf(2025020952)[15];
      expect([stretch.faceoffEventId, stretch.start, stretch.end]).toEqual([253, 352, 386]);
      expect(stretch.stops.map(stop => [stop.type, stop.reason])).toEqual([
        ['penalty', undefined], ['stoppage', 'tv-timeout']
      ]);
      expect(stretch.isTvTimeout).toBeTrue();
    });

    it('should count the TV timeouts and period ends of a real game', () => {
      const stretches = stretchesOf(2025020952);
      expect(stretches.filter(stretch => stretch.isTvTimeout).length).toBe(8);
      expect(stretches.filter(stretch => stretch.endsPeriod).length).toBe(4);
    });

    it('should leave the last stretch of a live feed open until its whistle comes in', () => {
      const stretches = GameClockSyncUtils.buildStretches(mockLiveNstPlayByPlay());
      expect(stretches.length).toBe(20);
      const last = stretches[19];
      expect([last.faceoffEventId, last.period, last.start, last.end]).toEqual([499, 2, 17, null]);
      expect(last.stops).toEqual([]);
    });

    it('should build no stretches without plays', () => {
      expect(GameClockSyncUtils.buildStretches(null)).toEqual([]);
      expect(GameClockSyncUtils.buildStretches(mockGamePlayByPlay(2026020056))).toEqual([]);
    });
  });

  describe('toStreamTime', () => {
    it('should take out pauses and add skips before the time', () => {
      const timeline = [
        {kind: 'pause' as const, at: 1000, until: 4000},
        {kind: 'skip' as const, at: 6000, seconds: -10},
        {kind: 'skip' as const, at: 9000, seconds: 10}
      ];
      expect(GameClockSyncUtils.toStreamTime(500, timeline)).toBe(500);
      expect(GameClockSyncUtils.toStreamTime(2000, timeline)).toBe(1000);
      expect(GameClockSyncUtils.toStreamTime(5000, timeline)).toBe(2000);
      expect(GameClockSyncUtils.toStreamTime(7000, timeline)).toBe(-6000);
      expect(GameClockSyncUtils.toStreamTime(9500, timeline)).toBe(6500);
    });

    it('should freeze the stream time during a pause that hasn\'t ended', () => {
      const timeline = [{kind: 'pause' as const, at: 1000, until: null}];
      expect(GameClockSyncUtils.toStreamTime(5000, timeline)).toBe(1000);
      expect(GameClockSyncUtils.toStreamTime(5000, null)).toBe(5000);
    });
  });

  describe('resolve', () => {
    it('should time every tag of whole real games within a second, with one Space per faceoff', () => {
      ([2025020952, 2025021057, 2025030414, 2026020010] as MockGamecenterGameId[]).forEach(gameId => {
        [1, 2, 3].forEach(seed => {
          const {session, resolution} = run(gameId, seed);
          expect(resolution.marks.length).withContext(`${gameId} seed ${seed}`).toBeGreaterThan(50);
          expect(resolution.marks.filter(mark => mark.confidence !== 'synced'))
              .withContext(`${gameId} seed ${seed}`).toEqual([]);
          expect(wrongSynced(session, resolution)).withContext(`${gameId} seed ${seed}`).toEqual([]);
          expect(misplacedDrops(session, resolution)).withContext(`${gameId} seed ${seed}`).toEqual([]);
        });
      });
    });

    it('should guess a missed drop from the tags after the whistle, flag that stretch and keep the rest synced', () => {
      [1, 2, 3, 4].forEach(seed => {
        const {session, resolution} = run(2025020952, seed, {missedDrops: [20, 50]});
        expect(wrongSynced(session, resolution)).withContext(`seed ${seed}`).toEqual([]);
        expect(misplacedDrops(session, resolution)).withContext(`seed ${seed}`).toEqual([]);
        [20, 50].forEach(stretchIndex => {
          const marks = marksIn(session, resolution, stretchIndex);
          expect(marks.length).toBeGreaterThan(0);
          marks.forEach(mark => {
            expect(mark.confidence).withContext(`seed ${seed} stretch ${stretchIndex}`).toBe('estimated');
            expect(mark.reasons).toContain('missed-drop');
            expect(mark.stretchIndex).toBe(stretchIndex);
          });
        });
        expect(marksIn(session, resolution, 30).every(mark => mark.confidence === 'synced')).toBeTrue();
      });
    });

    it('should match the drops after a missed drop in a stretch nobody tagged to their own faceoffs', () => {
      [1, 2, 3, 4].forEach(seed => {
        const {session, resolution} = run(2025021057, seed, {missedDrops: [20], untagged: [20]});
        expect(wrongSynced(session, resolution)).withContext(`seed ${seed}`).toEqual([]);
        expect(misplacedDrops(session, resolution)).withContext(`seed ${seed}`).toEqual([]);
      });
    });

    it('should refuse a second Space during play and keep the clock', () => {
      const {session, resolution} = run(2025020952, 5, {doublePresses: [10, 40]});
      [10, 40].forEach(stretchIndex => {
        const [first, second] = session.dropsByStretch.get(stretchIndex);
        expect(resolution.anchors.find(anchor => anchor.id === first).status).toBe('used');
        expect(resolution.anchors.find(anchor => anchor.id === second)).toEqual(
            {id: second, status: 'refused', stretchIndex: null, faceoffEventId: null});
      });
      expect(wrongSynced(session, resolution)).toEqual([]);
      expect(misplacedDrops(session, resolution)).toEqual([]);
    });

    it('should keep tags synced through a pause marked with Shift+P', () => {
      const {session, resolution} = run(2025020952, 6, {
        reportedPauses: [{stretch: 12, seconds: 45}, {stretch: 60, seconds: 8}]
      });
      expect(session.input.timeline.length).toBe(2);
      expect(resolution.marks.every(mark => mark.confidence === 'synced')).toBeTrue();
      expect(wrongSynced(session, resolution)).toEqual([]);
    });

    it('should keep an unmarked pause\'s error inside its own stretch', () => {
      [1, 2, 3].forEach(seed => {
        const {session, resolution} = run(2025020952, seed, {forgottenPauses: [{stretch: 33, seconds: 25}]});
        expect(wrongSynced(session, resolution).map(mark => session.truth.get(mark.id).stretchIndex)
            .filter(stretchIndex => stretchIndex !== 33)).withContext(`seed ${seed}`).toEqual([]);
        expect(misplacedDrops(session, resolution)).withContext(`seed ${seed}`).toEqual([]);
      });
    });

    it('should keep tags synced through a 10 second rewind and flag the tags made while rewatching', () => {
      const {session, resolution} = run(2025020952, 7, {rewinds: [5, 25, 45, 65]});
      expect(session.input.timeline.length).toBeGreaterThan(0);
      expect(wrongSynced(session, resolution)).toEqual([]);
      const duplicates = resolution.marks.filter(mark => session.truth.get(mark.id).duplicate);
      expect(duplicates.length).toBeGreaterThan(0);
      duplicates.forEach(mark => expect(mark.reasons).toContain('rewatch'));
    });

    it('should accept a stoppage scrubbed to a couple of seconds in a replay', () => {
      const {session, resolution} = run(2025030414, 8, {scrubbedStoppages: [5, 15, 25, 35, 45]});
      expect(wrongSynced(session, resolution)).toEqual([]);
      expect(misplacedDrops(session, resolution)).toEqual([]);
    });

    it('should match the drops of a replay with the commercial breaks cut', () => {
      [1, 2].forEach(seed => {
        const {session, resolution} = run(2025020952, seed, {cutBreaks: true, missedDrops: [25]});
        expect(wrongSynced(session, resolution)).withContext(`seed ${seed}`).toEqual([]);
        expect(misplacedDrops(session, resolution)).withContext(`seed ${seed}`).toEqual([]);
      });
    });

    it('should never mark a tag synced when it is more than a second off, whatever the slips', () => {
      ([2025020952, 2026020010] as MockGamecenterGameId[]).forEach(gameId => {
        [1, 2, 3].forEach(seed => {
          const {session, resolution} = run(gameId, seed, {
            missedDrops: [8, 37], doublePresses: [14, 44], reportedPauses: [{stretch: 20, seconds: 30}],
            rewinds: [26, 50], scrubbedStoppages: [10, 30]
          });
          expect(wrongSynced(session, resolution)).withContext(`${gameId} seed ${seed}`).toEqual([]);
        });
      });
    });

    it('should join mid-game from a clock check, timing the tags before it in the same stretch too', () => {
      const stretches = stretchesOf(2025020952);
      const session = simulateTagging(stretches, {seed: 9, first: 30, last: 45});
      const [drop, ...drops] = session.input.anchors;
      const clock: SyncAnchor = {
        id: 'k1', at: drop.at + 6000, kind: 'clock', period: 1, elapsed: stretches[30].start + 6
      };
      const resolution = GameClockSyncUtils.resolve({...session.input, anchors: [clock, ...drops]}, stretches);
      expect(resolution.anchors[0]).toEqual({id: 'k1', status: 'used', stretchIndex: 30, faceoffEventId: 538});
      expect(resolution.marks.every(mark => mark.confidence === 'synced')).toBeTrue();
      expect(wrongSynced(session, resolution)).toEqual([]);
      expect(misplacedDrops(session, {...resolution,
        anchors: [{...resolution.anchors[0], id: drop.id}, ...resolution.anchors.slice(1)]})).toEqual([]);
    });

    it('should resume at a located faceoff, then match the drops from there', () => {
      const stretches = stretchesOf(2025020952);
      const session = simulateTagging(stretches, {seed: 10, first: 40, last: 55});
      const locate: SyncAnchor = {id: 'l1', at: SIMULATION_START, kind: 'locate', period: 2, elapsed: 389};
      const resolution = GameClockSyncUtils.resolve(
          {...session.input, anchors: [locate, ...session.input.anchors]}, stretches);
      expect(resolution.anchors[0]).toEqual({id: 'l1', status: 'used', stretchIndex: 40, faceoffEventId: 666});
      expect(misplacedDrops(session, resolution)).toEqual([]);
      expect(resolution.marks.every(mark => mark.confidence === 'synced')).toBeTrue();
      expect(wrongSynced(session, resolution)).toEqual([]);
    });

    it('should pin a drop resumed at a picked faceoff', () => {
      const stretches = stretchesOf(2025020952);
      const session = simulateTagging(stretches, {seed: 11, first: 40, last: 50});
      const anchors = session.input.anchors.map((anchor, index) => index ? anchor : {...anchor, faceoffEventId: 666});
      const resolution = GameClockSyncUtils.resolve({...session.input, anchors}, stretches);
      expect(misplacedDrops(session, resolution)).toEqual([]);
      expect(wrongSynced(session, resolution)).toEqual([]);
    });

    it('should leave tags before the first sync unsynced', () => {
      const stretches = stretchesOf(2025020952);
      const resolution = GameClockSyncUtils.resolve({anchors: [], marks: [{id: 't1', at: 5000}]}, stretches);
      expect(resolution.marks).toEqual([{id: 't1', at: 5000, stretchIndex: null, period: null, elapsed: null,
        confidence: 'unsynced', reasons: ['no-sync']}]);
      expect(resolution.segments).toEqual([]);
    });

    it('should mark a clock or faceoff the play-by-play doesn\'t have as unmatched', () => {
      const stretches = stretchesOf(2025020952);
      const resolution = GameClockSyncUtils.resolve({anchors: [
        {id: 'a1', at: 1000, kind: 'drop', faceoffEventId: 999999},
        {id: 'k1', at: 2000, kind: 'clock'}
      ], marks: []}, stretches);
      expect(resolution.anchors.map(anchor => anchor.status)).toEqual(['unmatched', 'unmatched']);
    });

    it('should re-time the tags when the live feed catches up with the tagger', () => {
      const full = mockGamePlayByPlay(2025020952);
      const stretches = GameClockSyncUtils.buildStretches(full);
      const session = simulateTagging(stretches, {seed: 12, first: 0, last: 33});
      const faceoff31 = full.plays.find(play => play.eventId === stretches[31].faceoffEventId);
      const behind = {...full, plays: full.plays.filter(play => play.sortOrder <= faceoff31.sortOrder)};
      const behindStretches = GameClockSyncUtils.buildStretches(behind);
      expect(behindStretches.length).toBe(32);
      expect(behindStretches[31].end).toBeNull();

      const early = GameClockSyncUtils.resolve(session.input, behindStretches);
      expect(wrongSynced(session, early)).toEqual([]);
      marksIn(session, early, 31).forEach(mark => expect(mark.confidence).toBe('synced'));
      [32, 33].forEach(stretchIndex => marksIn(session, early, stretchIndex).forEach(mark => {
        expect(mark.confidence).not.toBe('synced');
        expect(mark.stretchIndex).toBeNull();
      }));
      expect(early.anchors.filter(anchor => anchor.status === 'pending').length).toBe(2);

      const caughtUp = GameClockSyncUtils.resolve(session.input, stretches);
      expect(caughtUp.marks.every(mark => mark.confidence === 'synced')).toBeTrue();
      expect(wrongSynced(session, caughtUp)).toEqual([]);
    });

    it('should guess the next faceoff\'s clock from the last whistle while the feed doesn\'t have it', () => {
      const stretches = stretchesOf(2025020952).slice(0, 2);
      const resolution = GameClockSyncUtils.resolve({anchors: [
        {id: 'a1', at: 0, kind: 'drop'},
        {id: 'a2', at: 20000, kind: 'drop'},
        {id: 'a3', at: 60000, kind: 'drop'}
      ], marks: [{id: 't1', at: 65000}]}, stretches);
      expect(resolution.anchors.map(anchor => anchor.status)).toEqual(['used', 'used', 'pending']);
      expect(resolution.marks[0]).toEqual(jasmine.objectContaining({
        stretchIndex: null, period: 1, elapsed: 33, confidence: 'estimated', reasons: ['faceoff-not-in-feed']
      }));
    });
  });

  describe('getClockState', () => {
    const stretches = () => stretchesOf(2025020952).slice(0, 3);
    const start = 1_000_000;

    it('should run from the drop and stop by itself at the whistle', () => {
      const resolution = GameClockSyncUtils.resolve(
          {anchors: [{id: 'a1', at: start, kind: 'drop'}], marks: []}, stretches());
      expect(GameClockSyncUtils.getClockState(resolution, start - 1, [])).toEqual(jasmine.objectContaining(
          {state: 'unsynced', elapsed: null}));
      expect(GameClockSyncUtils.getClockState(resolution, start + 3000, [])).toEqual({state: 'running', period: 1,
        elapsed: 3, stretchIndex: 0, nextStretchIndex: null, confidence: 'synced'});
      expect(GameClockSyncUtils.getClockState(resolution, start + 30000, [])).toEqual({state: 'stopped', period: 1,
        elapsed: 8, stretchIndex: 0, nextStretchIndex: 1, confidence: 'synced'});
    });

    it('should hold the clock while the stream is paused', () => {
      const timeline = [{kind: 'pause' as const, at: start + 1000, until: start + 3000}];
      const resolution = GameClockSyncUtils.resolve(
          {anchors: [{id: 'a1', at: start, kind: 'drop'}], timeline, marks: []}, stretches());
      expect(GameClockSyncUtils.getClockState(resolution, start + 2000, timeline).elapsed).toBe(1);
      expect(GameClockSyncUtils.getClockState(resolution, start + 5000, timeline).elapsed).toBe(3);
    });

    it('should wait for the located faceoff', () => {
      const resolution = GameClockSyncUtils.resolve(
          {anchors: [{id: 'l1', at: start, kind: 'locate', faceoffEventId: 56}], marks: []}, stretches());
      expect(GameClockSyncUtils.getClockState(resolution, start + 1000, [])).toEqual({state: 'stopped', period: 1,
        elapsed: 8, stretchIndex: 0, nextStretchIndex: 1, confidence: 'estimated'});
    });
  });
});
