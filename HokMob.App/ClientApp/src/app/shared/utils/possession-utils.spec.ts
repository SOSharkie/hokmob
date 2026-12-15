import {PossessionUtils, PuckState} from "@shared/utils/possession-utils";
import {GameClockSyncUtils} from "@shared/utils/game-clock-sync-utils";
import {mockGamePlayByPlay} from "@shared/testing/nhl-api-mocks/nhl-api-mocks";
import {GameStretch} from "@shared/models/tagging/game-clock-sync.model";

describe('PossessionUtils', () => {

  /** Calgary at Anaheim: Anaheim won the first faceoffs at center ice (0), in Calgary's zone (1) and its own (4). */
  const calgary = 20;
  const anaheim = 24;
  let stretches: GameStretch[];

  beforeEach(() => {
    stretches = GameClockSyncUtils.buildStretches(mockGamePlayByPlay(2025020952));
  });

  describe('afterFaceoff', () => {
    it('should put the puck with the winner, in the zone the faceoff was in', () => {
      expect(PossessionUtils.afterFaceoff(stretches[0], calgary, anaheim)).toEqual({zoneTeamId: null, possessionTeamId: anaheim});
      expect(PossessionUtils.afterFaceoff(stretches[1], calgary, anaheim)).toEqual({zoneTeamId: calgary, possessionTeamId: anaheim});
      expect(PossessionUtils.afterFaceoff(stretches[4], calgary, anaheim)).toEqual({zoneTeamId: anaheim, possessionTeamId: anaheim});
    });

    it('should know nothing without a stretch or a winner', () => {
      expect(PossessionUtils.afterFaceoff(null, calgary, anaheim)).toEqual(PossessionUtils.unknown);
      expect(PossessionUtils.afterFaceoff({...stretches[0], faceoffWinnerTeamId: undefined}, calgary, anaheim))
          .toEqual(PossessionUtils.unknown);
    });
  });

  describe('guess', () => {
    it('should give a faceoff won in a team\'s own zone the exit to that team', () => {
      expect(PossessionUtils.guess('exit', stretches[4], [], calgary, anaheim)).toBe(anaheim);
    });

    it('should give the exit to the team defending after a faceoff in its zone', () => {
      expect(PossessionUtils.guess('exit', stretches[1], [], calgary, anaheim)).toBe(calgary);
    });

    it('should give the entry to the team that exited', () => {
      const tags = [{event: 'exit' as const, type: 'carry' as const, teamId: anaheim}];
      expect(PossessionUtils.guess('entry', stretches[4], tags, calgary, anaheim)).toBe(anaheim);
    });

    it('should give the retrieval after a dump-in to the defending team, and its exit next', () => {
      const tags = [{event: 'entry' as const, type: 'dump' as const, teamId: anaheim}];
      expect(PossessionUtils.guess('retrieval', stretches[0], tags, calgary, anaheim)).toBe(calgary);
      const retrieved = [...tags, {event: 'retrieval' as const, type: 'won' as const, teamId: calgary}];
      expect(PossessionUtils.guess('exit', stretches[0], retrieved, calgary, anaheim)).toBe(calgary);
    });

    it('should give the entry after a neutral zone faceoff to the winner', () => {
      expect(PossessionUtils.guess('entry', stretches[0], [], calgary, anaheim)).toBe(anaheim);
    });

    it('should never guess a mark\'s team, and nothing without a faceoff or tags', () => {
      expect(PossessionUtils.guess('mark', stretches[4], [], calgary, anaheim)).toBeNull();
      expect(PossessionUtils.guess('exit', null, [], calgary, anaheim)).toBeNull();
      expect(PossessionUtils.guess('entry', null, null, calgary, anaheim)).toBeNull();
    });
  });

  describe('apply', () => {
    const start: PuckState = {zoneTeamId: null, possessionTeamId: anaheim};

    it('should follow entries: carried in, dumped in, or denied at the line', () => {
      expect(PossessionUtils.apply(start, {event: 'entry', type: 'carry', teamId: anaheim}, calgary, anaheim))
          .toEqual({zoneTeamId: calgary, possessionTeamId: anaheim});
      expect(PossessionUtils.apply(start, {event: 'entry', type: 'chip', teamId: anaheim}, calgary, anaheim))
          .toEqual({zoneTeamId: calgary, possessionTeamId: null});
      expect(PossessionUtils.apply(start, {event: 'entry', type: 'failed', teamId: anaheim}, calgary, anaheim))
          .toEqual({zoneTeamId: null, possessionTeamId: calgary});
    });

    it('should follow exits: out with the puck, cleared, or turned over in the zone', () => {
      expect(PossessionUtils.apply(start, {event: 'exit', type: 'pass', teamId: calgary}, calgary, anaheim))
          .toEqual({zoneTeamId: null, possessionTeamId: calgary});
      expect(PossessionUtils.apply(start, {event: 'exit', type: 'clear', teamId: calgary}, calgary, anaheim))
          .toEqual({zoneTeamId: null, possessionTeamId: null});
      expect(PossessionUtils.apply(start, {event: 'exit', type: 'failed', teamId: calgary}, calgary, anaheim))
          .toEqual({zoneTeamId: calgary, possessionTeamId: anaheim});
    });

    it('should follow retrievals won and lost', () => {
      expect(PossessionUtils.apply(start, {event: 'retrieval', type: 'lost', teamId: calgary}, calgary, anaheim))
          .toEqual({zoneTeamId: calgary, possessionTeamId: anaheim});
      expect(PossessionUtils.apply(start, {event: 'retrieval', type: null, teamId: calgary}, calgary, anaheim))
          .toEqual({zoneTeamId: calgary, possessionTeamId: calgary});
    });

    it('should learn nothing from a mark, or a tag without a team of the game', () => {
      expect(PossessionUtils.apply(start, {event: 'mark', type: null, teamId: calgary}, calgary, anaheim)).toBe(start);
      expect(PossessionUtils.apply(start, {event: 'exit', type: 'carry', teamId: null}, calgary, anaheim)).toBe(start);
      expect(PossessionUtils.apply(start, {event: 'exit', type: 'carry', teamId: 1}, calgary, anaheim)).toBe(start);
    });
  });

  it('should find the other team of the game', () => {
    expect(PossessionUtils.otherTeam(calgary, calgary, anaheim)).toBe(anaheim);
    expect(PossessionUtils.otherTeam(anaheim, calgary, anaheim)).toBe(calgary);
    expect(PossessionUtils.otherTeam(1, calgary, anaheim)).toBeNull();
    expect(PossessionUtils.otherTeam(null, calgary, anaheim)).toBeNull();
  });

});
