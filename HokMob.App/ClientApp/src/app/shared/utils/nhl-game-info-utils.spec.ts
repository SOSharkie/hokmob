import {NhlGameInfoUtils} from "@shared/utils/nhl-game-info-utils";
import {NhlTeamUtils} from "@shared/utils/nhl-team-utils";
import {NhlGameStateEnum} from "@shared/enums/nhl-game-state.enum";
import {SeriesStatus, TvBroadcast} from "@shared/models/nhl-web-api/common.model";
import {NhlGameTypeEnum} from "@shared/enums/nhl-game-type.enum";
import {ClubScheduleGame} from "@shared/models/nhl-web-api/club-schedule.model";
import {
  derivedLiveGame,
  mockCriticalLanding,
  mockClubScheduleSeason,
  mockFutureGame,
  mockGameLanding,
  mockGoalieAssistLanding,
  mockPlayoffGame,
  mockRegulationFinal
} from "@shared/testing/nhl-api-mocks/nhl-api-mocks";

describe('NhlGameInfoUtils', () => {

  describe('game state checks', () => {
    it('should treat FUT and PRE as future games', () => {
      expect(NhlGameInfoUtils.isFutureGame(mockFutureGame().gameState)).toBeTrue();
      expect(NhlGameInfoUtils.isFutureGame(NhlGameStateEnum.PREGAME)).toBeTrue();
      expect(NhlGameInfoUtils.isLiveGame(mockFutureGame().gameState)).toBeFalse();
      expect(NhlGameInfoUtils.isCompletedGame(mockFutureGame().gameState)).toBeFalse();
    });

    it('should treat LIVE and CRIT as live games', () => {
      expect(NhlGameInfoUtils.isLiveGame(derivedLiveGame().gameState)).toBeTrue();
      expect(NhlGameInfoUtils.isLiveGame(NhlGameStateEnum.CRITICAL)).toBeTrue();
      expect(NhlGameInfoUtils.isFutureGame(NhlGameStateEnum.LIVE)).toBeFalse();
      expect(NhlGameInfoUtils.isCompletedGame(NhlGameStateEnum.CRITICAL)).toBeFalse();
    });

    it('should treat a captured CRIT game as live, with a clock and period like LIVE', () => {
      const landing = mockCriticalLanding();
      expect(landing.gameState).toBe(NhlGameStateEnum.CRITICAL);
      expect(NhlGameInfoUtils.isLiveGame(landing.gameState)).toBeTrue();
      expect(NhlGameInfoUtils.isCompletedGame(landing.gameState)).toBeFalse();
      expect(landing.periodDescriptor.number).toBe(3);
      expect(landing.clock).toEqual({timeRemaining: '02:59', secondsRemaining: 179, running: true, inIntermission: false});
    });

    it('should treat OFF and FINAL as completed games', () => {
      expect(NhlGameInfoUtils.isCompletedGame(mockRegulationFinal().gameState)).toBeTrue();
      expect(NhlGameInfoUtils.isCompletedGame(NhlGameStateEnum.FINAL)).toBeTrue();
      expect(NhlGameInfoUtils.isLiveGame(NhlGameStateEnum.FINAL)).toBeFalse();
    });

    it('should treat OVER, the minutes between the final horn and FINAL, as a completed game', () => {
      expect(NhlGameInfoUtils.isCompletedGame(NhlGameStateEnum.OVER)).toBeTrue();
      expect(NhlGameInfoUtils.isLiveGame(NhlGameStateEnum.OVER)).toBeFalse();
      expect(NhlGameInfoUtils.isFutureGame(NhlGameStateEnum.OVER)).toBeFalse();
    });

    it('should not match a missing or unknown state', () => {
      expect(NhlGameInfoUtils.isFutureGame(undefined)).toBeFalse();
      expect(NhlGameInfoUtils.isLiveGame(null)).toBeFalse();
      expect(NhlGameInfoUtils.isCompletedGame('Final' as NhlGameStateEnum)).toBeFalse();
    });
  });

  describe('getSeriesStatusShort', () => {
    function seriesStatus(topSeedWins: number, bottomSeedWins: number): SeriesStatus {
      return {...mockPlayoffGame().seriesStatus, topSeedWins, bottomSeedWins};
    }

    it('should show a tied series from a real playoff game', () => {
      expect(NhlGameInfoUtils.getSeriesStatusShort(mockPlayoffGame().seriesStatus)).toBe('Tied 2-2');
    });

    it('should show which team leads, top or bottom seed', () => {
      expect(NhlGameInfoUtils.getSeriesStatusShort(seriesStatus(3, 2))).toBe('CAR leads 3-2');
      expect(NhlGameInfoUtils.getSeriesStatusShort(seriesStatus(1, 3))).toBe('VGK leads 3-1');
    });

    it('should show the winner once a team reaches the wins needed', () => {
      expect(NhlGameInfoUtils.getSeriesStatusShort(seriesStatus(4, 2))).toBe('CAR wins 4-2');
      expect(NhlGameInfoUtils.getSeriesStatusShort(seriesStatus(0, 4))).toBe('VGK wins 4-0');
    });

    it('should show (0-0) before the series starts, including missing wins', () => {
      expect(NhlGameInfoUtils.getSeriesStatusShort(seriesStatus(0, 0))).toBe('(0-0)');
      expect(NhlGameInfoUtils.getSeriesStatusShort(seriesStatus(undefined, undefined))).toBe('(0-0)');
    });

    it('should return an empty status without series data', () => {
      expect(NhlGameInfoUtils.getSeriesStatusShort(undefined)).toBe('');
    });
  });

  describe('getGameDescription', () => {
    function seriesStatus(topSeedWins: number, bottomSeedWins: number): SeriesStatus {
      return {...mockPlayoffGame().seriesStatus, topSeedWins, bottomSeedWins};
    }

    it('should label real regular season games, and preseason games', () => {
      expect(NhlGameInfoUtils.getGameDescription(mockGameLanding(2025021057).gameType, undefined))
          .toBe('NHL Regular Season');
      expect(NhlGameInfoUtils.getGameDescription(NhlGameTypeEnum.PRESEASON, undefined)).toBe('NHL Preseason');
    });

    it('should show the series title and status of a real playoff game', () => {
      expect(NhlGameInfoUtils.getGameDescription(mockGameLanding(2025030414).gameType, mockPlayoffGame().seriesStatus))
          .toBe('Stanley Cup Final: Tied 2-2');
      expect(NhlGameInfoUtils.getGameDescription(NhlGameTypeEnum.PLAYOFFS, seriesStatus(4, 2)))
          .toBe('Stanley Cup Final: CAR wins 4-2');
    });

    it('should show the matchup before the series starts', () => {
      expect(NhlGameInfoUtils.getGameDescription(NhlGameTypeEnum.PLAYOFFS, seriesStatus(0, 0)))
          .toBe('Stanley Cup Final: CAR vs VGK');
    });

    it('should fall back to NHL Playoffs without series data or a title', () => {
      expect(NhlGameInfoUtils.getGameDescription(NhlGameTypeEnum.PLAYOFFS, undefined)).toBe('NHL Playoffs');
      const untitled = {...seriesStatus(3, 1), seriesTitle: undefined};
      expect(NhlGameInfoUtils.getGameDescription(NhlGameTypeEnum.PLAYOFFS, untitled)).toBe('NHL Playoffs: CAR leads 3-1');
    });

    it('should show NHL for other or missing game types', () => {
      expect(NhlGameInfoUtils.getGameDescription(4 as NhlGameTypeEnum, undefined)).toBe('NHL');
      expect(NhlGameInfoUtils.getGameDescription(undefined, undefined)).toBe('NHL');
    });
  });

  describe('getGameTypeLabel', () => {
    function bostonGame(gameId: number): ClubScheduleGame {
      return mockClubScheduleSeason('BOS', 20252026).games.find(game => game.id === gameId);
    }

    it('should label real preseason and playoff games, but not a regular season one', () => {
      expect(NhlGameInfoUtils.getGameTypeLabel(bostonGame(2025010013).gameType)).toBe('PRE');
      expect(NhlGameInfoUtils.getGameTypeLabel(bostonGame(2025030111).gameType)).toBe('PLAYOFFS');
      expect(NhlGameInfoUtils.getGameTypeLabel(bostonGame(2025021292).gameType)).toBe('');
    });

    it('should return no label for an unknown or missing game type', () => {
      expect(NhlGameInfoUtils.getGameTypeLabel(4 as NhlGameTypeEnum)).toBe('');
      expect(NhlGameInfoUtils.getGameTypeLabel(undefined)).toBe('');
    });
  });

  describe('getTeamFormGames', () => {
    function bostonGames(): ClubScheduleGame[] {
      return mockClubScheduleSeason('BOS', 20252026).games;
    }

    function gameById(games: ClubScheduleGame[], gameId: number): ClubScheduleGame {
      return games.find(game => game.id === gameId);
    }

    function ids(games: ClubScheduleGame[]): number[] {
      return games.map(game => game.id);
    }

    it('should return the last 5 finished games before a real playoff game, most recent first', () => {
      const games = bostonGames();
      expect(ids(NhlGameInfoUtils.getTeamFormGames(games, gameById(games, 2025030115))))
          .toEqual([2025030114, 2025030113, 2025030112, 2025030111, 2025021292]);
    });

    it('should skip games that are not finished, like a postponed game', () => {
      const games = bostonGames();
      gameById(games, 2025030114).gameState = NhlGameStateEnum.FUTURE;
      expect(ids(NhlGameInfoUtils.getTeamFormGames(games, gameById(games, 2025030115))))
          .toEqual([2025030113, 2025030112, 2025030111, 2025021292, 2025021278]);
    });

    it('should skip preseason games for a regular season game, but not for a preseason game', () => {
      const games = bostonGames();
      expect(ids(NhlGameInfoUtils.getTeamFormGames(games, gameById(games, 2025020008)))).toEqual([2025020005]);
      expect(ids(NhlGameInfoUtils.getTeamFormGames(games, gameById(games, 2025010095))))
          .toEqual([2025010078, 2025010063, 2025010047, 2025010018, 2025010013]);
    });

    it('should return no games before a season has been played', () => {
      const games = mockClubScheduleSeason('BOS', 20262027).games;
      expect(NhlGameInfoUtils.getTeamFormGames(games, mockGameLanding(2026020056))).toEqual([]);
    });

    it('should sort games in any order and return the requested count', () => {
      const games = bostonGames().reverse();
      expect(ids(NhlGameInfoUtils.getTeamFormGames(games, mockGameLanding(2026020056), 3)))
          .toEqual([2025030116, 2025030115, 2025030114]);
    });

    it('should return no games without games or a game', () => {
      expect(NhlGameInfoUtils.getTeamFormGames(null, mockGameLanding(2026020056))).toEqual([]);
      expect(NhlGameInfoUtils.getTeamFormGames(bostonGames(), null)).toEqual([]);
    });

    it('should take the last games before a time when there is no reference game', () => {
      const reference = {season: 20262027, startTimeUTC: '2026-04-24T00:00:00Z'};
      expect(ids(NhlGameInfoUtils.getTeamFormGames(bostonGames(), reference, 3)))
          .toEqual([2025030113, 2025030112, 2025030111]);
    });
  });

  describe('getUpcomingGames', () => {
    it('should return the real next games of a season that has not started, soonest first', () => {
      const games = NhlGameInfoUtils.getUpcomingGames(mockClubScheduleSeason('BOS', 20262027).games);
      expect(games.map(game => game.id)).toEqual([2026010013, 2026010028, 2026010040, 2026010049, 2026020003]);
      expect(games[0].gameDate).toBe('2026-09-20');
    });

    it('should leave out finished games and keep the requested count', () => {
      const games = [...mockClubScheduleSeason('BOS', 20252026).games, ...mockClubScheduleSeason('BOS', 20262027).games];
      expect(NhlGameInfoUtils.getUpcomingGames(games, 2).map(game => game.id)).toEqual([2026010013, 2026010028]);
    });

    it('should return no games for a finished season or without games', () => {
      expect(NhlGameInfoUtils.getUpcomingGames(mockClubScheduleSeason('BOS', 20252026).games)).toEqual([]);
      expect(NhlGameInfoUtils.getUpcomingGames(null)).toEqual([]);
    });
  });

  describe('toScoreGame', () => {
    /** The first game of the real BOS schedule: WSH at BOS on 2026-09-20. */
    function clubScheduleGame(): ClubScheduleGame {
      return mockClubScheduleSeason('BOS', 20262027).games[0];
    }

    it('should convert a club schedule game to the score response shape', () => {
      const game = clubScheduleGame();
      const scoreGame = NhlGameInfoUtils.toScoreGame(game);
      expect(scoreGame.id).toBe(2026010013);
      expect(scoreGame.gameDate).toBe('2026-09-20');
      expect(scoreGame.startTimeUTC).toBe(game.startTimeUTC);
      expect(scoreGame.gameState).toBe(game.gameState);
      expect(scoreGame.gameType).toBe(game.gameType);
      expect(scoreGame.homeTeam.id).toBe(6);
      expect(scoreGame.homeTeam.abbrev).toBe('BOS');
      expect(scoreGame.homeTeam.name).toEqual(game.homeTeam.commonName);
      expect(scoreGame.homeTeam.logo).toBe(game.homeTeam.logo);
      expect(scoreGame.awayTeam.abbrev).toBe('WSH');
    });

    it('should convert the score of a finished game', () => {
      const game = mockClubScheduleSeason('BOS', 20252026).games
          .find(item => item.id === 2025030116);
      const scoreGame = NhlGameInfoUtils.toScoreGame(game);
      expect(scoreGame.homeTeam.score).toBe(game.homeTeam.score);
      expect(scoreGame.awayTeam.score).toBe(game.awayTeam.score);
      expect(scoreGame.gameOutcome).toEqual(game.gameOutcome);
    });

    it('should return nothing without a game', () => {
      expect(NhlGameInfoUtils.toScoreGame(null)).toBeUndefined();
    });
  });

  describe('broadcast order', () => {
    /** The broadcasts of the first game in a real club schedule whose networks include all of the given ones. */
    function broadcastsWith(team: 'BOS' | 'UTA', season: 20252026 | 20262027, ...networks: string[]): TvBroadcast[] {
      return mockClubScheduleSeason(team, season).games.map(game => game.tvBroadcasts)
        .find(broadcasts => networks.every(network => broadcasts.some(broadcast => broadcast.network === network)));
    }

    const networks = (broadcasts: TvBroadcast[]) => broadcasts.map(broadcast => broadcast.network);

    it('should put a US national network ahead of Canadian national and local networks', () => {
      // Listed as SN, NHLN, NESN, FDSNOH
      const broadcasts = broadcastsWith('BOS', 20252026, 'SN', 'NHLN', 'FDSNOH');
      expect(networks(NhlGameInfoUtils.sortBroadcasts(broadcasts))).toEqual(['NHLN', 'SN', 'FDSNOH', 'NESN']);
      expect(NhlGameInfoUtils.getPrimaryNetwork(broadcasts)).toBe('NHLN');
    });

    it('should put US national TV ahead of US streaming, and ESPN+ first among the streaming services', () => {
      const tnt = broadcastsWith('BOS', 20252026, 'TNT', 'truTV', 'HBO MAX', 'SN', 'TVAS');
      expect(networks(NhlGameInfoUtils.sortBroadcasts([...tnt].reverse())))
        .toEqual(['TNT', 'truTV', 'HBO MAX', 'SN', 'TVAS', 'MSG-B', 'NESN']);

      const espnPlus = broadcastsWith('UTA', 20262027, 'ESPN+');
      expect(networks(NhlGameInfoUtils.sortBroadcasts([...espnPlus].reverse()))).toEqual(['ESPN+', 'HULU', 'Disney+']);
    });

    it('should put ABC first in a Stanley Cup Final game in any order', () => {
      const broadcasts = mockGameLanding(2025030414).tvBroadcasts.reverse();
      expect(networks(NhlGameInfoUtils.sortBroadcasts(broadcasts))).toEqual(['ABC', 'CBC', 'SN', 'TVAS']);
      expect(NhlGameInfoUtils.getPrimaryNetwork(broadcasts)).toBe('ABC');
    });

    it('should put a Canadian national network ahead of local networks', () => {
      const broadcasts = mockGameLanding(2026020010).tvBroadcasts.reverse();
      expect(networks(NhlGameInfoUtils.sortBroadcasts(broadcasts))).toEqual(['TVAS', 'The Spot', 'MSG']);
    });

    it('should keep local networks in sequence order when there is no national broadcast', () => {
      const broadcasts = mockGoalieAssistLanding().tvBroadcasts.reverse();
      expect(networks(NhlGameInfoUtils.sortBroadcasts(broadcasts))).toEqual(['FDSNW', 'MSGSN', 'KCAL']);
    });

    it('should not change the given array', () => {
      const broadcasts = mockGameLanding(2025030414).tvBroadcasts.reverse();
      NhlGameInfoUtils.sortBroadcasts(broadcasts);
      expect(networks(broadcasts)).toEqual(['TVAS', 'SN', 'CBC', 'ABC']);
    });

    it('should trim the network name and skip blank ones', () => {
      const broadcasts = mockGoalieAssistLanding().tvBroadcasts;
      broadcasts[0].network = '  ';
      broadcasts[1].network = 'MSGSN ';
      // The Sharks are away, so their local network shows instead of ESPN+
      expect(NhlGameInfoUtils.getPrimaryNetwork(broadcasts, [26, 28])).toBe('MSGSN');
      expect(NhlGameInfoUtils.sortBroadcasts(broadcasts).length).toBe(2);
    });

    describe('ESPN+ fallback', () => {
      // NJD @ LAK, on FDSNW, MSGSN and KCAL
      const landing = mockGoalieAssistLanding();
      const teamIds = [landing.homeTeam.id, landing.awayTeam.id];

      it('should show ESPN+ for a game out of the viewer\'s market with only local broadcasts', () => {
        expect(NhlGameInfoUtils.getPrimaryNetwork(landing.tvBroadcasts, teamIds)).toBe('ESPN+');
      });

      it('should show ESPN+ ahead of a Canadian national network', () => {
        // TBL @ NYR, on TVAS (Canada) and the teams' local networks
        const game = mockGameLanding(2026020010);
        expect(NhlGameInfoUtils.getPrimaryNetwork(game.tvBroadcasts, [game.homeTeam.id, game.awayTeam.id]))
          .toBe('ESPN+');
      });

      it('should show the viewer\'s team\'s local network for its games, where ESPN+ blacks them out', () => {
        expect(NhlGameInfoUtils.viewerMarketTeamId).toBe(NhlTeamUtils.getTeamIdByAbbrev('SJS'));
        // The Sharks at home get the home networks (FDSNW, KCAL), away the away one (MSGSN)
        expect(NhlGameInfoUtils.getPrimaryNetwork(landing.tvBroadcasts, [28, landing.awayTeam.id])).toBe('FDSNW');
        expect(NhlGameInfoUtils.getPrimaryNetwork(landing.tvBroadcasts, [landing.homeTeam.id, 28])).toBe('MSGSN');
      });

      it('should show the viewer\'s team\'s local network ahead of a Canadian national one', () => {
        // TVAS (Canada), The Spot (away) and MSG (home)
        const game = mockGameLanding(2026020010);
        expect(NhlGameInfoUtils.getPrimaryNetwork(game.tvBroadcasts, [28, game.awayTeam.id])).toBe('MSG');
        expect(NhlGameInfoUtils.getPrimaryNetwork(game.tvBroadcasts, [game.homeTeam.id, 28])).toBe('The Spot');
        // Without a local network of its own, the Canadian national one still shows
        game.tvBroadcasts = game.tvBroadcasts.filter(broadcast => broadcast.market !== 'A');
        expect(NhlGameInfoUtils.getPrimaryNetwork(game.tvBroadcasts, [game.homeTeam.id, 28])).toBe('TVAS');
      });

      it('should keep a US national broadcast, on TV or streaming', () => {
        const game = mockGameLanding(2025021057);
        expect(NhlGameInfoUtils.getPrimaryNetwork(game.tvBroadcasts, [game.homeTeam.id, game.awayTeam.id]))
          .toBe('NHLN');
        expect(NhlGameInfoUtils.getPrimaryNetwork(broadcastsWith('UTA', 20262027, 'HULU').slice(1), teamIds))
          .toBe('HULU');
      });

      it('should not show ESPN+ for a game without broadcasts yet', () => {
        expect(NhlGameInfoUtils.getPrimaryNetwork([], teamIds)).toBe('');
      });
    });

    it('should handle a game with no broadcasts', () => {
      expect(NhlGameInfoUtils.sortBroadcasts([])).toEqual([]);
      expect(NhlGameInfoUtils.sortBroadcasts(null)).toEqual([]);
      expect(NhlGameInfoUtils.getPrimaryNetwork(undefined)).toBe('');
    });
  });
});
