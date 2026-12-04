import {TestBed} from '@angular/core/testing';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {NhlStatsApiService} from '@shared/services/nhl-stats-api.service';
import {
  mockDraftStats,
  mockHitsAndShotsLeaders,
  mockLeagueGoalies,
  mockLeagueSkaters,
  mockPlayerStats,
  mockSeasonDates,
  mockSeasonPlayersGoalieSavePctg,
  mockSeasonPlayersSkaterPoints,
  mockTeamPlayers,
  mockTeamGames,
  mockTeamStats
} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';
import {
  GoalieGameStats,
  GoalieSeasonStats,
  SkaterGameStats,
  SkaterSeasonStats
} from '@shared/models/nhl-stats-api/player-stats.model';
import {provideHttpClient} from '@angular/common/http';
import {LeagueGoalieStats, LeagueSkaterStats} from '@shared/models/nhl-stats-api/league-players.model';

describe('NhlStatsApiService', () => {
  let service: NhlStatsApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [NhlStatsApiService, provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(NhlStatsApiService);
    httpMock = TestBed.inject(HttpTestingController);
    spyOn(console, 'error');
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getPlayerStats', () => {
    it('should resolve the real seasons of a skater, with a traded season as one row', async () => {
      const playerStats = service.getPlayerStats(8477496);
      httpMock.expectOne('/api/nhl-stats/player/8477496?position=skater').flush(mockPlayerStats(8477496));

      const stats = await playerStats;
      expect(stats.regularSeasons.length).toBe(13);
      const latest = stats.regularSeasons[0] as SkaterSeasonStats;
      expect(latest.seasonId).toBe(20252026);
      expect(latest.skaterFullName).toBe('Elias Lindholm');
      const tradedSeason = (stats.regularSeasons as SkaterSeasonStats[])
          .find(season => season.seasonId === 20232024);
      expect(tradedSeason.teamAbbrevs).toBe('CGY,VAN');
      expect(tradedSeason.gamesPlayed).toBe(75);
      expect(tradedSeason.points).toBe(44);
      expect(tradedSeason.hits).toBe(89);
    });

    it('should resolve the last 10 real games of a skater, newest first, with hits and scores', async () => {
      const playerStats = service.getPlayerStats(8477964, false);
      httpMock.expectOne('/api/nhl-stats/player/8477964?position=skater').flush(mockPlayerStats(8477964));

      const games = (await playerStats).recentGames as SkaterGameStats[];
      expect(games.length).toBe(10);
      expect(games[0].gameId).toBe(2025030416);
      expect(games[0].gameDate).toBe('2026-06-14');
      expect(games[0].opponentTeamAbbrev).toBe('CAR');
      expect(games[0].hits).toBe(3);
      expect(games[0].homeScore).toBe(0);
      expect(games[0].visitingScore).toBe(3);
    });

    it('should ask for the goalie reports for a goalie', async () => {
      const playerStats = service.getPlayerStats(8476945, true);
      httpMock.expectOne('/api/nhl-stats/player/8476945?position=goalie').flush(mockPlayerStats(8476945));

      const games = (await playerStats).recentGames as GoalieGameStats[];
      expect(games[0].goalieFullName).toBe('Connor Hellebuyck');
      expect(games[0].evSaves).toBe(18);
      expect(games[0].evShotsAgainst).toBe(21);
    });

    it('should resolve empty lists for a player without NHL stats', async () => {
      const playerStats = service.getPlayerStats(8477964);
      httpMock.expectOne('/api/nhl-stats/player/8477964?position=skater').flush({});
      expect(await playerStats).toEqual({regularSeasons: [], playoffSeasons: [], recentGames: []});
    });

    it('should log and reject when the request fails', async () => {
      const playerStats = service.getPlayerStats(8477964);
      const rejection = expectAsync(playerStats).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne('/api/nhl-stats/player/8477964?position=skater')
          .flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      await rejection;
      expect(console.error).toHaveBeenCalled();
    });
  });

  describe('getHitsAndShotsLeaders', () => {
    it('should resolve the real hits and shots leaders of a season', async () => {
      const leaders = service.getHitsAndShotsLeaders(20252026, 2, 5);
      httpMock.expectOne('/api/nhl-stats/leaders?season=20252026&gameType=2&limit=5')
          .flush(mockHitsAndShotsLeaders());

      const hitsAndShots = await leaders;
      expect(hitsAndShots.hits.length).toBe(5);
      expect(hitsAndShots.hits[0].skaterFullName).toBe('Yakov Trenin');
      expect(hitsAndShots.hits[0].hits).toBe(413);
      expect(hitsAndShots.hits[0].teamAbbrevs).toBe('MIN');
      expect(hitsAndShots.shots[0].skaterFullName).toBe('Nathan MacKinnon');
      expect(hitsAndShots.shots[0].shots).toBe(350);
    });

    it('should ask for the regular season and five leaders by default', async () => {
      const leaders = service.getHitsAndShotsLeaders('20252026');
      httpMock.expectOne('/api/nhl-stats/leaders?season=20252026&gameType=2&limit=5')
          .flush(mockHitsAndShotsLeaders());
      await leaders;
    });

    it('should resolve empty lists for a season without stats', async () => {
      const leaders = service.getHitsAndShotsLeaders(20262027, 3);
      httpMock.expectOne('/api/nhl-stats/leaders?season=20262027&gameType=3&limit=5').flush({});
      expect(await leaders).toEqual({hits: [], shots: []});
    });

    it('should log and reject when the request fails', async () => {
      const leaders = service.getHitsAndShotsLeaders(20252026, 2);
      const rejection = expectAsync(leaders).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne('/api/nhl-stats/leaders?season=20252026&gameType=2&limit=5')
          .flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      await rejection;
      expect(console.error).toHaveBeenCalled();
    });
  });

  describe('getSeasonPlayerStats', () => {
    const seasonPlayersUrl = '/api/nhl-stats/season-players?season=20252026&gameType=2&position=';

    it('should resolve the real season rows of some skaters, with their realtime stats', async () => {
      const players = service.getSeasonPlayerStats(20252026, 2, false, [8478402, 8476453]);
      httpMock.expectOne(seasonPlayersUrl + 'skater&ids=8478402,8476453').flush(mockSeasonPlayersSkaterPoints());

      const rows = await players as SkaterSeasonStats[];
      expect(rows.length).toBe(25);
      const mcDavid = rows.find(row => row.skaterFullName === 'Connor McDavid');
      expect(mcDavid.points).toBe(138);
      expect(mcDavid.pointsPerGame).toBe(1.68292);
      expect(mcDavid.hits).toBe(40);
      expect(rows.find(row => row.skaterFullName === 'Artemi Panarin').teamAbbrevs).toBe('NYR,LAK');
    });

    it('should ask for goalies by position', async () => {
      const players = service.getSeasonPlayerStats('20252026', 2, true, [8475809]);
      httpMock.expectOne(seasonPlayersUrl + 'goalie&ids=8475809').flush(mockSeasonPlayersGoalieSavePctg());

      const wedgewood = (await players as GoalieSeasonStats[]).find(row => row.lastName === 'Wedgewood');
      expect(wedgewood.wins).toBe(31);
      expect(wedgewood.shutouts).toBe(4);
    });

    it('should resolve an empty list without a request for no players', async () => {
      expect(await service.getSeasonPlayerStats(20252026, 2, false, [])).toEqual([]);
      expect(await service.getSeasonPlayerStats(20252026, 2, false, null)).toEqual([]);
      httpMock.expectNone(() => true);
    });

    it('should resolve an empty list for an empty response', async () => {
      const players = service.getSeasonPlayerStats(20262027, 3, false, [8478402]);
      httpMock.expectOne('/api/nhl-stats/season-players?season=20262027&gameType=3&position=skater&ids=8478402')
          .flush({});
      expect(await players).toEqual([]);
    });

    it('should log and reject when the request fails', async () => {
      const players = service.getSeasonPlayerStats(20252026, 2, false, [8478402]);
      const rejection = expectAsync(players).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne(seasonPlayersUrl + 'skater&ids=8478402')
          .flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      await rejection;
      expect(console.error).toHaveBeenCalled();
    });
  });

  describe('getDraftStats', () => {
    it('should resolve the real career stats of a round, sorted by overall pick', async () => {
      const draftStats = service.getDraftStats(2015, 1);
      httpMock.expectOne('/api/nhl-stats/draft?year=2015&round=1').flush(mockDraftStats(2015));

      const players = await draftStats;
      expect(players.length).toBe(30);
      expect(players[0]).toEqual(jasmine.objectContaining({
        draftOverall: 1, playerId: 8478402, name: 'Connor McDavid', positionCode: 'C', goals: 409, assists: 811,
        points: 1220
      }));
      expect(players[21]).toEqual(jasmine.objectContaining({
        draftOverall: 22, name: 'Ilya Samsonov', positionCode: 'G', goals: 0, assists: 5, points: 5
      }));
    });

    it('should resolve a round with players who never played, without their rows', async () => {
      const draftStats = service.getDraftStats(2006, 1);
      httpMock.expectOne('/api/nhl-stats/draft?year=2006&round=1').flush(mockDraftStats(2006));

      const players = await draftStats;
      expect(players.length).toBe(27);
      expect(players.find(player => player.draftOverall === 19)).toBeUndefined();
      expect(players.find(player => player.draftOverall === 3)).toEqual(jasmine.objectContaining({
        name: 'Jonathan Toews', positionCode: 'C', assists: 529, goals: 383, points: 912
      }));
    });

    it('should resolve an empty list for a round without NHL players or a missing list', async () => {
      const draftStats = service.getDraftStats(2026, 1);
      httpMock.expectOne('/api/nhl-stats/draft?year=2026&round=1').flush({players: []});
      expect(await draftStats).toEqual([]);

      const noList = service.getDraftStats(2026, 2);
      httpMock.expectOne('/api/nhl-stats/draft?year=2026&round=2').flush({});
      expect(await noList).toEqual([]);
    });

    it('should log and reject when the request fails', async () => {
      const draftStats = service.getDraftStats(2015, 1);
      const rejection = expectAsync(draftStats).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne('/api/nhl-stats/draft?year=2015&round=1')
          .flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      await rejection;
      expect(console.error).toHaveBeenCalled();
    });
  });

  describe('getTeamPlayerStats', () => {
    const bostonUrl = '/api/nhl-stats/team-players?teamId=6&season=20252026&gameType=2';

    it('should resolve the real skaters and goalies of a team', async () => {
      const teamPlayers = service.getTeamPlayerStats(6, 20252026);
      httpMock.expectOne(bostonUrl).flush(mockTeamPlayers());

      const {skaters, goalies} = await teamPlayers;
      expect(skaters.length).toBe(32);
      expect(goalies.length).toBe(3);
      const pastrnak = skaters.find(skater => skater.skaterFullName === 'David Pastrnak');
      expect(pastrnak.points).toBe(100);
      expect(pastrnak.hits).toBe(86);
      expect(goalies.find(goalie => goalie.goalieFullName === 'Jeremy Swayman').wins).toBe(31);
    });

    it('should ask for the playoffs when that game type is given', async () => {
      const teamPlayers = service.getTeamPlayerStats(6, '20252026', 3);
      httpMock.expectOne('/api/nhl-stats/team-players?teamId=6&season=20252026&gameType=3')
          .flush({skaters: [], goalies: []});
      expect(await teamPlayers).toEqual({skaters: [], goalies: []});
    });

    it('should resolve empty lists for a response without them', async () => {
      const teamPlayers = service.getTeamPlayerStats(6, 20252026);
      httpMock.expectOne(bostonUrl).flush({});
      expect(await teamPlayers).toEqual({skaters: [], goalies: []});
    });

    it('should log and reject when the request fails', async () => {
      const teamPlayers = service.getTeamPlayerStats(6, 20252026);
      const rejection = expectAsync(teamPlayers).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne(bostonUrl).flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      await rejection;
      expect(console.error).toHaveBeenCalled();
    });
  });

  describe('getTeamStats', () => {
    it('should resolve every real team of the season', async () => {
      const teamStats = service.getTeamStats(20252026);
      httpMock.expectOne('/api/nhl-stats/teams?season=20252026&gameType=2').flush(mockTeamStats());

      const teams = await teamStats;
      expect(teams.length).toBe(32);
      const bruins = teams.find(team => team.teamId === 6);
      expect(bruins.teamFullName).toBe('Boston Bruins');
      expect(bruins.seasonId).toBe(20252026);
      expect(bruins.gamesPlayed).toBe(82);
    });

    it('should ask for the playoffs when that game type is given', async () => {
      const teamStats = service.getTeamStats('20252026', 3);
      httpMock.expectOne('/api/nhl-stats/teams?season=20252026&gameType=3').flush({teams: []});
      expect(await teamStats).toEqual([]);
    });

    it('should resolve no teams for a season without games', async () => {
      const teamStats = service.getTeamStats(20262027);
      httpMock.expectOne('/api/nhl-stats/teams?season=20262027&gameType=2').flush(mockTeamStats(20262027));
      expect(await teamStats).toEqual([]);
    });

    it('should log and reject when the request fails', async () => {
      const teamStats = service.getTeamStats(20252026);
      const rejection = expectAsync(teamStats).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne('/api/nhl-stats/teams?season=20252026&gameType=2')
          .flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      await rejection;
      expect(console.error).toHaveBeenCalled();
    });
  });

  describe('getTeamGames', () => {
    const teamGamesUrl = '/api/nhl-stats/team-games?season=20262027&gameType=2';

    it('should turn the real columns into one row per team and game', async () => {
      const teamGames = service.getTeamGames(20262027);
      const response = mockTeamGames();
      httpMock.expectOne(teamGamesUrl).flush(response);

      const games = await teamGames;
      expect(games.length).toBe(650);
      expect(games[0].gameId).toBe(response.games.gameId[0]);
      expect(games[0].gameDate).toBe('2026-09-29');
      expect(games[649].gameDate).toBe('2026-11-14');
      const sharks = games.filter(game => game.teamId === 28);
      expect(sharks.length).toBe(22);
      expect(sharks.reduce((points, game) => points + game.points, 0)).toBe(20);
      expect(sharks.reduce((goals, game) => goals + game.goalsAgainst, 0)).toBe(77);
    });

    it('should ask for the playoffs when that game type is given', async () => {
      const teamGames = service.getTeamGames('20252026', 3);
      httpMock.expectOne('/api/nhl-stats/team-games?season=20252026&gameType=3').flush({games: {gameId: []}});
      expect(await teamGames).toEqual([]);
    });

    it('should resolve no games without columns', async () => {
      const teamGames = service.getTeamGames(20262027);
      httpMock.expectOne(teamGamesUrl).flush({});
      expect(await teamGames).toEqual([]);
    });

    it('should log and reject when the request fails', async () => {
      const teamGames = service.getTeamGames(20262027);
      const rejection = expectAsync(teamGames).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne(teamGamesUrl).flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      await rejection;
      expect(console.error).toHaveBeenCalled();
    });
  });

  describe('getLeaguePlayers', () => {
    const skatersUrl = '/api/nhl-stats/league-players?season=20262027&gameType=2&position=skater';

    afterEach(() => {
      jasmine.clock().uninstall();
    });

    it('should turn the real columns into one row per skater', async () => {
      const leaguePlayers = service.getLeaguePlayers(20262027, 2, false);
      httpMock.expectOne(skatersUrl).flush(mockLeagueSkaters());

      const {players, mostTeamGames} = await leaguePlayers;
      expect(mostTeamGames).toBe(26);
      expect(players.length).toBe(50);
      const draisaitl = players.find(player => player.playerId === 8477934) as LeagueSkaterStats;
      expect(draisaitl.skaterFullName).toBe('Leon Draisaitl');
      expect(draisaitl.goals).toBe(23);
      expect(draisaitl.totalPrimaryAssists).toBe(16);
      expect(draisaitl.satFor).toBe(401);
    });

    it('should ask for the goalies', async () => {
      const leaguePlayers = service.getLeaguePlayers('20262027', 2, true);
      httpMock.expectOne('/api/nhl-stats/league-players?season=20262027&gameType=2&position=goalie')
          .flush(mockLeagueGoalies());
      const {players} = await leaguePlayers;
      expect(players.length).toBe(15);
      expect((players.find(player => player.playerId === 8476945) as LeagueGoalieStats).goalieFullName)
          .toBe('Connor Hellebuyck');
    });

    it('should resolve no players without columns', async () => {
      const leaguePlayers = service.getLeaguePlayers(20262027, 2, false);
      httpMock.expectOne(skatersUrl).flush({});
      expect(await leaguePlayers).toEqual({players: [], mostTeamGames: 0});
    });

    it('should share one request for a season until it is 5 minutes old', async () => {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date(2026, 10, 24, 12));
      const first = service.getLeaguePlayers(20262027, 2, false);
      const second = service.getLeaguePlayers(20262027, 2, false);
      httpMock.expectOne(skatersUrl).flush(mockLeagueSkaters());
      expect(second).toBe(first);
      expect((await second).players.length).toBe(50);

      // Another season or position is another request
      service.getLeaguePlayers(20252026, 2, false);
      httpMock.expectOne('/api/nhl-stats/league-players?season=20252026&gameType=2&position=skater').flush({});

      jasmine.clock().tick(NhlStatsApiService.leaguePlayersMaxAge + 1);
      const third = service.getLeaguePlayers(20262027, 2, false);
      httpMock.expectOne(skatersUrl).flush(mockLeagueSkaters());
      expect(third).not.toBe(first);
      await third;
    });

    it('should log and reject when the request fails, and ask again next time', async () => {
      const leaguePlayers = service.getLeaguePlayers(20262027, 2, false);
      const rejection = expectAsync(leaguePlayers).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne(skatersUrl).flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      await rejection;
      expect(console.error).toHaveBeenCalled();

      const retry = service.getLeaguePlayers(20262027, 2, false);
      httpMock.expectOne(skatersUrl).flush(mockLeagueSkaters());
      expect((await retry).players.length).toBe(50);
    });
  });

  describe('getSeasonDates and getCurrentSeason', () => {
    const seasonsUrl = '/api/nhl-stats/seasons';

    afterEach(() => {
      jasmine.clock().uninstall();
    });

    /** Pins today to a local day. The month is 1-based. */
    function setToday(year: number, month: number, date: number): void {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date(year, month - 1, date, 12));
    }

    it('should resolve the real seasons, newest first', async () => {
      const seasonDates = service.getSeasonDates();
      httpMock.expectOne(seasonsUrl).flush(mockSeasonDates());
      const seasons = await seasonDates;
      expect(seasons.map(season => season.id)).toEqual([20262027, 20252026]);
      expect(seasons[1].firstPlayoffGameDate).toBe('2026-04-18');
    });

    it('should share one request between callers', async () => {
      const first = service.getCurrentSeason();
      const second = service.getSeasonDates();
      httpMock.expectOne(seasonsUrl).flush(mockSeasonDates());
      await Promise.all([first, second]);
      await service.getCurrentSeason();
      httpMock.expectNone(seasonsUrl);
    });

    it('should ask again after an hour', async () => {
      setToday(2026, 9, 16);
      const first = service.getSeasonDates();
      httpMock.expectOne(seasonsUrl).flush(mockSeasonDates());
      await first;
      jasmine.clock().tick(60 * 60 * 1000);
      const second = service.getSeasonDates();
      httpMock.expectOne(seasonsUrl).flush(mockSeasonDates());
      await second;
    });

    it('should resolve the new season outside playoff mode on the day the fixture was captured', async () => {
      setToday(2026, 9, 16);
      const currentSeason = service.getCurrentSeason();
      httpMock.expectOne(seasonsUrl).flush(mockSeasonDates());
      expect(await currentSeason).toEqual({season: 20262027, isPlayoffMode: false});
    });

    it('should resolve the previous season in playoff mode during its playoffs', async () => {
      setToday(2026, 5, 1);
      const currentSeason = service.getCurrentSeason();
      httpMock.expectOne(seasonsUrl).flush(mockSeasonDates());
      expect(await currentSeason).toEqual({season: 20252026, isPlayoffMode: true});
    });

    it('should reject when no season is listed', async () => {
      const currentSeason = service.getCurrentSeason();
      const rejection = expectAsync(currentSeason).toBeRejected();
      httpMock.expectOne(seasonsUrl).flush({seasons: []});
      await rejection;
    });

    it('should log, reject and reuse a failed request for a minute, then ask again', async () => {
      setToday(2026, 9, 16);
      const currentSeason = service.getCurrentSeason();
      const rejection = expectAsync(currentSeason).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne(seasonsUrl).flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      await rejection;
      expect(console.error).toHaveBeenCalledTimes(1);

      // The scoreboard's 10 second refresh within the minute gets the same failure without a request
      jasmine.clock().tick(NhlStatsApiService.seasonDatesFailureMaxAge - 10 * 1000);
      await expectAsync(service.getCurrentSeason()).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectNone(seasonsUrl);
      expect(console.error).toHaveBeenCalledTimes(1);

      jasmine.clock().tick(10 * 1000);
      const retry = service.getSeasonDates();
      httpMock.expectOne(seasonsUrl).flush(mockSeasonDates());
      expect((await retry).length).toBe(2);
    });

    it('should keep a successful request for an hour, not just the failure minute', async () => {
      setToday(2026, 9, 16);
      const first = service.getSeasonDates();
      httpMock.expectOne(seasonsUrl).flush(mockSeasonDates());
      await first;
      jasmine.clock().tick(NhlStatsApiService.seasonDatesFailureMaxAge * 10);
      await service.getSeasonDates();
      httpMock.expectNone(seasonsUrl);
    });
  });
});
