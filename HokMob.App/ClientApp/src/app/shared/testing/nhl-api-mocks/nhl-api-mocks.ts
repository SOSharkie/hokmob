import dayjs from "dayjs";
import {ScoreGame, ScoreResponse} from "@shared/models/nhl-web-api/score.model";
import {StandingsResponse, StandingsTeam} from "@shared/models/nhl-web-api/standings.model";
import {
  PlayoffBracket,
  PlayoffCarousel,
  PlayoffCarouselSeries,
  PlayoffSeriesSchedule
} from "@shared/models/nhl-web-api/playoffs.model";
import {GameLanding} from "@shared/models/nhl-web-api/gamecenter-landing.model";
import {PlayByPlay} from "@shared/models/nhl-web-api/play-by-play.model";
import {Boxscore} from "@shared/models/nhl-web-api/boxscore.model";
import {RightRail} from "@shared/models/nhl-web-api/right-rail.model";
import {GameBundle} from "@shared/models/nhl-web-api/game-bundle.model";
import {NhlGameStateEnum} from "@shared/enums/nhl-game-state.enum";
import {NhlGameScheduleStateEnum} from "@shared/enums/nhl-game-schedule-state.enum";
import {NhlPeriodTypeEnum} from "@shared/enums/nhl-period-type.enum";
import scoreWithOvertimeAndShootout from './score-2026-03-01.json';
import scorePlayoffs from './score-2026-06-09.json';
import scoreFuture from './score-2026-10-08.json';
import scoreRegularSeason from './score-2026-03-15.json';
import scorePreseason from './score-2026-09-19.json';
import standingsNow from './standings-now.json';
import playoffCarousel from './playoff-series-carousel-20252026.json';
import playoffBracket from './playoff-bracket-2026.json';
import seriesScheduleA from './schedule-playoff-series-20252026-a.json';
import seriesScheduleO from './schedule-playoff-series-20252026-o.json';
import gamecenter2025021057Landing from './gamecenter-2025021057-landing.json';
import gamecenter2025021057PlayByPlay from './gamecenter-2025021057-play-by-play.json';
import gamecenter2025021057Boxscore from './gamecenter-2025021057-boxscore.json';
import gamecenter2025021057RightRail from './gamecenter-2025021057-right-rail.json';
import gamecenter2025020952Landing from './gamecenter-2025020952-landing.json';
import gamecenter2025020952PlayByPlay from './gamecenter-2025020952-play-by-play.json';
import gamecenter2025020952Boxscore from './gamecenter-2025020952-boxscore.json';
import gamecenter2025020952RightRail from './gamecenter-2025020952-right-rail.json';
import gamecenter2025030414Landing from './gamecenter-2025030414-landing.json';
import gamecenter2025030414PlayByPlay from './gamecenter-2025030414-play-by-play.json';
import gamecenter2025030414Boxscore from './gamecenter-2025030414-boxscore.json';
import gamecenter2025030414RightRail from './gamecenter-2025030414-right-rail.json';
import gamecenter2026020056Landing from './gamecenter-2026020056-landing.json';
import gamecenter2026020056PlayByPlay from './gamecenter-2026020056-play-by-play.json';
import gamecenter2026020056Boxscore from './gamecenter-2026020056-boxscore.json';
import gamecenter2026020056RightRail from './gamecenter-2026020056-right-rail.json';
import gamecenter2026010001Landing from './gamecenter-2026010001-landing-live.json';
import gamecenter2026010001PlayByPlay from './gamecenter-2026010001-play-by-play-live.json';
import gamecenter2026010001Boxscore from './gamecenter-2026010001-boxscore-live.json';
import gamecenter2026010001RightRail from './gamecenter-2026010001-right-rail-live.json';
import gamecenter2026010001LandingIntermission from './gamecenter-2026010001-landing-intermission.json';
import gamecenter2026010001LandingCritical from './gamecenter-2026010001-landing-critical.json';
import gamecenter2026020010Landing from './gamecenter-2026020010-landing.json';
import gamecenter2026020010PlayByPlay from './gamecenter-2026020010-play-by-play.json';
import gamecenter2026020010Boxscore from './gamecenter-2026020010-boxscore.json';
import gamecenter2026020010RightRail from './gamecenter-2026020010-right-rail.json';
import gamecenter2025020191Landing from './gamecenter-2025020191-landing.json';
import scoreLive from './score-2026-09-19-live.json';
import playerLanding8476460 from './player-8476460-landing.json';
import playerLanding8477480 from './player-8477480-landing.json';
import {PlayerLanding} from "@shared/models/nhl-web-api/player-landing.model";
import {ClubScheduleSeason} from "@shared/models/nhl-web-api/club-schedule.model";
import clubScheduleBos20252026 from './club-schedule-season-bos-20252026.json';
import clubScheduleBos20262027 from './club-schedule-season-bos-20262027.json';
import clubScheduleUta20252026 from './club-schedule-season-uta-20252026.json';
import clubScheduleUta20262027 from './club-schedule-season-uta-20262027.json';
import playerLanding8476945 from './player-8476945-landing.json';
import playerLanding8470638 from './player-8470638-landing.json';
import playerLanding8477964 from './player-8477964-landing.json';
import skaterLeaders20252026Regular from './skater-stats-leaders-20252026-2.json';
import skaterLeaders20252026Playoffs from './skater-stats-leaders-20252026-3.json';
import goalieLeaders20252026Regular from './goalie-stats-leaders-20252026-2.json';
import goalieLeaders20252026Playoffs from './goalie-stats-leaders-20252026-3.json';
import skaterPointsLeaders25 from './skater-stats-leaders-20252026-2-points-25.json';
import goalieSavePctgLeaders25 from './goalie-stats-leaders-20252026-2-savePctg-25.json';
import seasonPlayersSkaterPoints from './season-players-20252026-2-skater-points.json';
import seasonPlayersGoalieSavePctg from './season-players-20252026-2-goalie-savePctg.json';
import playoffBracket2023 from './playoff-bracket-2023.json';
import playoffBracket2021 from './playoff-bracket-2021.json';
import playoffBracket2020 from './playoff-bracket-2020.json';
import playoffBracket2027 from './playoff-bracket-2027.json';
import searchPlayerMac from './search-player-mac.json';
import searchPlayerMakar from './search-player-makar.json';
import searchPlayerIndex from './search-player-index.json';
import playerStats8477934 from './player-stats-8477934-skater.json';
import playerStats8477964 from './player-stats-8477964-skater.json';
import playerStats8477496 from './player-stats-8477496-skater.json';
import playerStats8476945 from './player-stats-8476945-goalie.json';
import playerStats8483548 from './player-stats-8483548-goalie.json';
import hitsAndShotsLeaders20252026 from './leaders-hits-shots-20252026-2.json';
import teamStats20252026 from './team-stats-20252026-2.json';
import teamPlayersBos20252026 from './team-players-bos-20252026-2.json';
import teamStats20262027 from './team-stats-20262027-2.json';
import teamGames20262027 from './team-games-20262027-2.json';
import leagueSkaters20262027 from './league-players-20262027-2-skater.json';
import leagueGoalies20262027 from './league-players-20262027-2-goalie.json';
import {
  LeagueGoalieStats,
  LeaguePlayers,
  LeaguePlayersResponse,
  LeagueSkaterStats
} from "@shared/models/nhl-stats-api/league-players.model";
import seasonDates from './seasons-2026-09-16.json';
import {GoalieStatsLeaders, SkaterStatsLeaders} from "@shared/models/nhl-web-api/stats-leaders.model";
import {PlayerSearchResult} from "@shared/models/nhl-web-api/player-search.model";
import {PlayerSearchIndexResponse} from "@shared/models/nhl-web-api/player-search-index.model";
import {PlayerStats} from "@shared/models/nhl-stats-api/player-stats.model";
import {HitsAndShotsLeaders} from "@shared/models/nhl-stats-api/leaders.model";
import {TeamStatsResponse} from "@shared/models/nhl-stats-api/team-stats.model";
import {TeamGameStats, TeamGamesResponse} from "@shared/models/nhl-stats-api/team-games.model";
import {TeamPlayersResponse} from "@shared/models/nhl-stats-api/team-players.model";
import {SeasonDatesResponse} from "@shared/models/nhl-stats-api/season-dates.model";
import {SeasonPlayersResponse} from "@shared/models/nhl-stats-api/season-players.model";
import draftPicksNow from './draft-picks-now-2026-09-17.json';
import draftPicks2006 from './draft-picks-2006-1.json';
import draftPicks2015 from './draft-picks-2015-1.json';
import draftPicks2021 from './draft-picks-2021-1.json';
import draftStats2006 from './draft-stats-2006-1.json';
import draftStats2015 from './draft-stats-2015-1.json';
import {DraftPicksResponse} from "@shared/models/nhl-web-api/draft-picks.model";
import {DraftStatsResponse} from "@shared/models/nhl-stats-api/draft-stats.model";
import seasonHistory20252026 from './season-history-20252026-2.json';
import {SeasonHistory} from "@shared/models/nhl-history/season-history.model";
import {ClubStats} from "@shared/models/nhl-web-api/club-stats.model";
import clubStatsBos20252026Regular from './club-stats-bos-20252026-2.json';
import clubStatsBos20262027Regular from './club-stats-bos-20262027-2.json';
import clubStatsBos20262027Playoffs from './club-stats-bos-20262027-3.json';
import clubStatsUta20252026Regular from './club-stats-uta-20252026-2.json';
import clubStatsUta20262027Regular from './club-stats-uta-20262027-2.json';
import clubStatsCar20252026Playoffs from './club-stats-car-20252026-3.json';
import clubStatsVgk20252026Playoffs from './club-stats-vgk-20252026-3.json';
import nstGame2026020010 from './nst-game-2026020010.json';
import nstGame2025030414 from './nst-game-2025030414.json';
import nstGame2026020144Live from './nst-game-2026020144-live.json';
import gamecenter2026020144PlayByPlayLive from './gamecenter-2026020144-play-by-play-live.json';
import {NstGameStats} from "@shared/models/natural-stat-trick/nst-game-stats.model";
import {NstTeamGameStats, NstTeamGamesResponse} from "@shared/models/natural-stat-trick/nst-team-games.model";
import nstTeamGames20262027 from './nst-team-games-20262027.json';
import nstPlayers20262027 from './nst-players-20262027.json';
import {NstPlayerStats, NstPlayersResponse} from "@shared/models/natural-stat-trick/nst-players.model";
import edgeSkaterDetail8477934 from './edge-skater-detail-8477934-20262027-2.json';
import edgeGoalieDetail8476945 from './edge-goalie-detail-8476945-20262027-2.json';
import {EdgeGoalieDetail, EdgeSkaterDetail} from "@shared/models/nhl-web-api/edge.model";
import edgeSeason20262027 from './edge-season-20262027-2.json';
import {EdgeSeason, EdgeSeasonFile, EdgeSeasonSkater} from "@shared/models/nhl-edge/edge-season.model";
import {NhlTeamUtils} from "@shared/utils/nhl-team-utils";
import {TeamRatingUtils} from "@shared/utils/team-rating-utils";
import espnGame2026020518Live from './espn-game-2026020518-live.json';
import espnGame2026020526Pre from './espn-game-2026020526-pre.json';
import {EspnGameLink} from "@shared/models/espn/espn-game-link.model";

/*
 * Real responses for unit tests, captured on 2026-09-15: api-web.nhle.com responses, the player search
 * (search-player-mac, through /api/nhl-search/player) and the backend's stats API responses (player-stats-*,
 * leaders-hits-shots-*, team-stats-*, seasons-*, captured from a running app because the browser only ever sees the merged
 * shape). The draft-picks-* and draft-stats-* responses were captured the same way on 2026-09-17. The JSON files are
 * unchanged responses, except score-2026-03-01 (trimmed to 3 games), score-2026-10-08 and score-2026-09-19 (trimmed to
 * 2 games, the latter captured on 2026-09-18) and the club-schedule-season-* responses (trimmed games, see
 * mockClubScheduleSeason). The club-stats-* responses were captured on 2026-10-04 (see mockClubStats). The
 * gamecenter-* responses are unchanged. season-history-20252026-2 isn't a response but the players page's data file,
 * generated for a few games (see mockSeasonHistory). The 25 leader responses (*-points-25, *-savePctg-25) and the
 * season-players-* responses were captured on 2026-10-02; season-players-* were merged from the stats API's
 * skater/summary and skater/realtime (or goalie/summary) the way the backend merges them. The nst-game-* responses are
 * the backend's /api/nst/game/{id}, read from Natural Stat Trick's game pages and captured from a running app on
 * 2026-10-16 (see mockNstGameStats); their shots were added on 2026-10-17 by running the backend's parser on the same
 * pages. nst-game-2026020144-live was read the same way from a live game's page on 2026-10-20, with the game's
 * play-by-play fetched in the same second (see mockLiveNstGameStats). The espn-game-* responses are the backend's
 * /api/espn/game, read from ESPN's scoreboard and Watch pages and captured from a running app on 2026-12-12 (see
 * mockEspnGameLink). To refresh one, download it again with curl and
 * re-check the values the specs assert.
 *
 * Every function returns a fresh deep copy, so tests can change the data. "derived" helpers turn real data into states
 * that couldn't be captured (live games, postponed games, series in progress). Keep those changes minimal.
 */

function copy<T>(response: unknown): T {
  return JSON.parse(JSON.stringify(response));
}

/**
 * score/2026-03-01, trimmed to 3 finals: VGK 0 @ PIT 5 (regulation), WPG 1 @ SJS 2 (overtime), CGY 2 @ ANA 3 (shootout).
 */
export function mockScoreResponse(): ScoreResponse {
  return copy(scoreWithOvertimeAndShootout);
}

/** Game 2025020947: VGK 0 @ PIT 5, final in regulation. */
export function mockRegulationFinal(): ScoreGame {
  return mockScoreResponse().games[0];
}

/** Game 2025020950: WPG 1 @ SJS 2, final in overtime. */
export function mockOvertimeFinal(): ScoreGame {
  return mockScoreResponse().games[1];
}

/** Game 2025020952: CGY 2 @ ANA 3, final in a shootout. */
export function mockShootoutFinal(): ScoreGame {
  return mockScoreResponse().games[2];
}

/**
 * score/2026-03-15, trimmed to 2 finals: STL @ WPG (game 2025021057, like the gamecenter fixtures) and SJS @ OTT. Both
 * have their recap and condensed game video paths.
 */
export function mockRegularSeasonScoreResponse(): ScoreResponse {
  return copy(scoreRegularSeason);
}

/**
 * score/2026-06-09: Stanley Cup Final game 4, CAR 5 @ VGK 3, series tied 2-2.
 */
export function mockPlayoffScoreResponse(): ScoreResponse {
  return copy(scorePlayoffs);
}

/** Game 2025030414: CAR 5 @ VGK 3, with seriesStatus. */
export function mockPlayoffGame(): ScoreGame {
  return mockPlayoffScoreResponse().games[0];
}

/**
 * score/2026-10-08, trimmed to 2 future games: UTA @ BOS and DAL @ BUF. They have no score, clock or period yet.
 */
export function mockFutureScoreResponse(): ScoreResponse {
  return copy(scoreFuture);
}

/** Game 2026020056: UTA (68) @ BOS, not started. */
export function mockFutureGame(): ScoreGame {
  return mockFutureScoreResponse().games[0];
}

/**
 * score/2026-09-19, the first day of the 2026-27 preseason, trimmed to 2 games that haven't started: DAL @ STL and
 * MTL @ TOR.
 */
export function mockPreseasonScoreResponse(): ScoreResponse {
  return copy(scorePreseason);
}

/** Game 2026010001: DAL @ STL, a preseason game that hasn't started. */
export function mockPreseasonGame(): ScoreGame {
  return mockPreseasonScoreResponse().games[0];
}

/**
 * standings/now between seasons: the final 2025-26 regular season standings, all 32 teams.
 */
export function mockStandingsResponse(): StandingsResponse {
  return copy(standingsNow);
}

export function mockStandingsTeams(): StandingsTeam[] {
  return mockStandingsResponse().standings;
}

/**
 * playoff-series/carousel/20252026/: all 15 series are finished and currentRound is 4.
 */
export function mockPlayoffCarousel(): PlayoffCarousel {
  return copy(playoffCarousel);
}

/**
 * A carousel series by letter ("A" to "O"), without seed ranks.
 */
export function mockCarouselSeries(seriesLetter: string): PlayoffCarouselSeries {
  return mockPlayoffCarousel().rounds.flatMap(round => round.series).find(series => series.seriesLetter === seriesLetter);
}

/**
 * A carousel series by letter with seed ranks from the bracket, as NhlStandingAndPlayoffService.getNhlPlayoffs returns it.
 */
export function mockRankedCarouselSeries(seriesLetter: string): PlayoffCarouselSeries {
  const series = mockCarouselSeries(seriesLetter);
  const bracketSeries = mockPlayoffBracket().series.find(item => item.seriesLetter === seriesLetter);
  [series.topSeed, series.bottomSeed].forEach(seed => {
    seed.rank = seed.id === bracketSeries.topSeedTeam.id ? bracketSeries.topSeedRank : bracketSeries.bottomSeedRank;
  });
  return series;
}

/** Years with a captured playoff-bracket response. */
export type MockBracketYear = 2026 | 2023 | 2021 | 2020 | 2027;

const playoffBrackets = {
  2026: playoffBracket, 2023: playoffBracket2023, 2021: playoffBracket2021, 2020: playoffBracket2020,
  2027: playoffBracket2027
};

/**
 * playoff-bracket/{year}, by the year the season ends in:
 * - 2026 (the default): all 15 series with seed ranks, like BUF D1 (rank 1) vs BOS WC1 (rank 4) in series A.
 * - 2023: all 15 series, finished, with the era's "1st Round" titles.
 * - 2021: 15 series without conferences, and "Stanley Cup Semifinals" in round 3.
 * - 2020: 23 series, the extra 8 (S to Z) being the qualifying round, with playoffRound 0.
 * - 2027: no series yet (the 2026-27 playoffs are months away).
 */
export function mockPlayoffBracket(year: MockBracketYear = 2026): PlayoffBracket {
  return copy(playoffBrackets[year]);
}

/**
 * schedule/playoff-series/20252026/{a|o}/. A: BUF beat BOS 4-2 (Eastern round 1). O: CAR beat VGK 4-2 (Stanley Cup Final).
 */
export function mockPlayoffSeriesSchedule(seriesLetter: 'A' | 'O'): PlayoffSeriesSchedule {
  return copy(seriesLetter === 'A' ? seriesScheduleA : seriesScheduleO);
}

/** Games with captured gamecenter/{id}/landing, play-by-play, boxscore and right-rail responses. */
export type MockGamecenterGameId = 2025021057 | 2025020952 | 2025030414 | 2026020056 | 2026010001 | 2026020010;

const gamecenterResponses = {
  2025021057: {landing: gamecenter2025021057Landing, playByPlay: gamecenter2025021057PlayByPlay, boxscore: gamecenter2025021057Boxscore, rightRail: gamecenter2025021057RightRail},
  2025020952: {landing: gamecenter2025020952Landing, playByPlay: gamecenter2025020952PlayByPlay, boxscore: gamecenter2025020952Boxscore, rightRail: gamecenter2025020952RightRail},
  2025030414: {landing: gamecenter2025030414Landing, playByPlay: gamecenter2025030414PlayByPlay, boxscore: gamecenter2025030414Boxscore, rightRail: gamecenter2025030414RightRail},
  2026020056: {landing: gamecenter2026020056Landing, playByPlay: gamecenter2026020056PlayByPlay, boxscore: gamecenter2026020056Boxscore, rightRail: gamecenter2026020056RightRail},
  2026010001: {landing: gamecenter2026010001Landing, playByPlay: gamecenter2026010001PlayByPlay, boxscore: gamecenter2026010001Boxscore, rightRail: gamecenter2026010001RightRail},
  2026020010: {landing: gamecenter2026020010Landing, playByPlay: gamecenter2026020010PlayByPlay, boxscore: gamecenter2026020010Boxscore, rightRail: gamecenter2026020010RightRail}
};

/**
 * gamecenter/{id}/landing for:
 * - 2025021057: STL 2 @ WPG 3, final in regulation. Goals in the 1st and 3rd, none in the 2nd.
 * - 2025020952: CGY 2 @ ANA 3, final in a shootout. The scoring summary has a goalless OT and the SO goal.
 * - 2025030414: CAR 5 @ VGK 3, Stanley Cup Final game 4. No series status (only in score/2026-06-09).
 * - 2026020056: UTA @ BOS on 2026-10-08, not started. No score, period, clock or summary.
 * - 2026010001: DAL 2 @ STL 1, captured live at the start of the 3rd period (preseason, 2026-09-19). STL is on a
 *   power play carried over from the 2nd, so the landing and play-by-play both have a `situation`. summary.scoring
 *   lists the 3rd period before it has a goal. No one scored in the 3rd, so this is also the final score.
 * - 2026020010: TBL 1 @ NYR 5 on 2026-10-01, final in regulation. NYR's goalie Igor Shesterkin (8478048) scored the
 *   last goal, into an empty net, and won on 24 of 25 shots. The boxscore has no goals or assists for a goalie.
 */
export function mockGameLanding(gameId: MockGamecenterGameId): GameLanding {
  return copy(gamecenterResponses[gameId].landing);
}

/** gamecenter/{id}/play-by-play, with every play and the roster spots. */
export function mockGamePlayByPlay(gameId: MockGamecenterGameId): PlayByPlay {
  return copy(gamecenterResponses[gameId].playByPlay);
}

/** gamecenter/{id}/boxscore. The future game has no playerByGameStats. */
export function mockGameBoxscore(gameId: MockGamecenterGameId): Boxscore {
  return copy(gamecenterResponses[gameId].boxscore);
}

/** gamecenter/{id}/right-rail. The future game has no teamGameStats. */
export function mockGameRightRail(gameId: MockGamecenterGameId): RightRail {
  return copy(gamecenterResponses[gameId].rightRail);
}

/** All gamecenter responses for a game, as NhlGameService.getGameBundle returns them. */
export function mockGameBundle(gameId: MockGamecenterGameId): GameBundle {
  return {
    landing: mockGameLanding(gameId),
    playByPlay: mockGamePlayByPlay(gameId),
    boxscore: mockGameBoxscore(gameId),
    rightRail: mockGameRightRail(gameId)
  };
}

/**
 * gamecenter/2025020191/landing: NJD 4 @ LAK 1 on 2025-11-01. NJD's goalie Jacob Markstrom (8474593) has the primary
 * assist on Dawson Mercer's shorthanded empty net goal, the last of the game. Only the landing was captured.
 */
export function mockGoalieAssistLanding(): GameLanding {
  return copy(gamecenter2025020191Landing);
}

/**
 * gamecenter/2026010001/landing captured during the 1st intermission, with clock.inIntermission true,
 * secondsRemaining counting the intermission down (969s, 60s more than a capture a minute later) and
 * periodDescriptor still the 1st period that just ended.
 */
export function mockIntermissionLanding(): GameLanding {
  return copy(gamecenter2026010001LandingIntermission);
}

/**
 * gamecenter/2026010001/landing captured in the CRIT state, the last minutes of a close game: the 3rd period with
 * 2:59 left and a running clock. Otherwise the same shape as LIVE.
 */
export function mockCriticalLanding(): GameLanding {
  return copy(gamecenter2026010001LandingCritical);
}

/**
 * score/2026-09-19 captured while games were on, trimmed to four: 2026010001 (LIVE, 3rd period), 2026010006 (LIVE,
 * in an intermission), 2026010002 (FUT) and 2026010005 (PRE). The live games have both clock and periodDescriptor.
 */
export function mockLiveScoreResponse(): ScoreResponse {
  return copy(scoreLive);
}

/** The DAL @ STL game from mockLiveScoreResponse, live in the 3rd period. */
export function mockLiveScoreGame(): ScoreGame {
  return mockLiveScoreResponse().games[0];
}

/** Players with a captured player/{id}/landing response. */
export type MockPlayerId = 8476460 | 8477480 | 8476945 | 8470638 | 8477964;

const playerLandings = {
  8476460: playerLanding8476460, 8477480: playerLanding8477480, 8476945: playerLanding8476945,
  8470638: playerLanding8470638, 8477964: playerLanding8477964
};

/**
 * player/{id}/landing for:
 * - 8476460: Mark Scheifele, WPG center, born 1993-03-15 in Canada. Drafted 2011, round 1, 7th overall.
 * - 8477480: Eric Comrie, goalie, born 1995-07-06 in Canada. He played for WPG in 2025021057, but his current team is
 *   now SJS (28). Both played in 2025021057 (STL @ WPG).
 * - 8476945: Connor Hellebuyck, WPG goalie, with goalie featuredStats (save percentage and goals against average).
 * - 8470638: Patrice Bergeron, retired. No currentTeamId, isActive is false, and featuredStats is his last season
 *   (2022-23).
 * - 8477964: Ivan Barbashev, VGK left wing, drafted 2014 round 2, 33rd overall by STL. His stats are
 *   mockPlayerStats(8477964), so the two together make up a whole player page.
 */
export function mockPlayerLanding(playerId: MockPlayerId): PlayerLanding {
  return copy(playerLandings[playerId]);
}

/**
 * skater-stats-leaders/20252026/{gameType}?limit=5: 9 categories of 5 leaders each, like McDavid with 138 points in
 * the regular season. Values are numbers, and the time on ice is in seconds.
 */
export function mockSkaterStatsLeaders(gameType: 2 | 3 = 2): SkaterStatsLeaders {
  return copy(gameType === 2 ? skaterLeaders20252026Regular : skaterLeaders20252026Playoffs);
}

/**
 * goalie-stats-leaders/20252026/{gameType}?limit=5: wins, shutouts, save percentage (0 to 1) and goals against
 * average, 5 leaders each.
 */
export function mockGoalieStatsLeaders(gameType: 2 | 3 = 2): GoalieStatsLeaders {
  return copy(gameType === 2 ? goalieLeaders20252026Regular : goalieLeaders20252026Playoffs);
}

/**
 * skater-stats-leaders/20252026/2?categories=points&limit=25: the regular season's top 25 in points, from Connor McDavid
 * (EDM, 138) to Sebastian Aho (CAR, 80). It has ties: Martin Necas and David Pastrnak at 100 (7th), Cole Caufield, Jake
 * Guentzel and Clayton Keller at 88 (15th), Matt Boldy and Alex DeBrincat at 85 (19th), and Tage Thompson and Zach
 * Werenski at 81 (23rd).
 */
export function mockSkaterPointsLeaders25(): SkaterStatsLeaders {
  return copy(skaterPointsLeaders25);
}

/**
 * goalie-stats-leaders/20252026/2?categories=savePctg&limit=25: the regular season's top 25 in save percentage (0 to 1),
 * from Scott Wedgewood (COL, 0.921317) to Dustin Wolf (CGY, 0.89923).
 */
export function mockGoalieSavePctgLeaders25(): GoalieStatsLeaders {
  return copy(goalieSavePctgLeaders25);
}

/**
 * /api/nhl-stats/season-players?season=20252026&gameType=2&position=skater&ids=..., for the 25 players of
 * mockSkaterPointsLeaders25, in the stats API's order (not by points). The rows have the realtime stats: Connor
 * McDavid has 82 games, 48 goals, 90 assists, +17, 1.68292 points per game and 40 hits. Artemi Panarin's row is
 * "NYR,LAK".
 */
export function mockSeasonPlayersSkaterPoints(): SeasonPlayersResponse {
  return copy(seasonPlayersSkaterPoints);
}

/**
 * /api/nhl-stats/season-players?season=20252026&gameType=2&position=goalie&ids=..., for the 25 goalies of
 * mockGoalieSavePctgLeaders25. Scott Wedgewood has 45 games, 43 starts, 31 wins, a 2.02427 goals against average and 4
 * shutouts.
 */
export function mockSeasonPlayersGoalieSavePctg(): SeasonPlayersResponse {
  return copy(seasonPlayersGoalieSavePctg);
}

/**
 * search.d3.nhle.com/api/v1/search/player?q=mac&limit=10&active=true, through /api/nhl-search/player: 10 active
 * players, starting with Mackenzie Blackwood (COL). Tomas Machu has no lastSeasonId (he hasn't played a game).
 */
export function mockPlayerSearchResults(): PlayerSearchResult[] {
  return copy(searchPlayerMac);
}

/**
 * search.d3.nhle.com/api/v1/search/player?q=makar&limit=10&active=true, captured on 2026-12-01: 4 players, with Taylor
 * Makar before Cale Makar.
 */
export function mockPlayerSearchMakarResults(): PlayerSearchResult[] {
  return copy(searchPlayerMakar);
}

/**
 * /api/nhl-search/players, the header search's player index, captured on 2026-12-01 from a running app and trimmed to
 * 62 of its 1,035 players: the 30 with the highest star score (Connor McDavid, 62, is first) and those named Hughes,
 * Makar, Mac..., Connor, Tkachuk, O'Reilly and a few more. Matt Duchene, Mackenzie MacEachern, Kurtis MacDermid,
 * Cameron Hughes, Connor Mackey and Connor Clattenburg played last season but not this one (current is false).
 */
export function mockPlayerSearchIndex(): PlayerSearchIndexResponse {
  return copy(searchPlayerIndex);
}

/** Players with a captured /api/nhl-stats/player/{id} response. */
export type MockPlayerStatsId = 8477934 | 8477964 | 8477496 | 8476945 | 8483548;

const playerStats = {
  8477934: playerStats8477934, 8477964: playerStats8477964, 8477496: playerStats8477496,
  8476945: playerStats8476945, 8483548: playerStats8483548
};

/**
 * /api/nhl-stats/player/{id}?position={skater|goalie}, as the backend merges it from the stats API reports:
 * - 8477934 (skater): Leon Draisaitl, EDM center. His 10 recent games have faceoffs in every game, both halves of the
 *   assist split, and power play assists and goals, so they exercise every term of the HokMob rating.
 * - 8477964 (skater): Ivan Barbashev, VGK. His 10 recent games are the 2026 playoff run, newest (2025030416) first,
 *   with hits and scores. Game 2025030414 is the one with a captured boxscore.
 * - 8477496 (skater): Elias Lindholm, whose 2023-24 season is the one combined "CGY,VAN" row (75 games, 44 points).
 * - 8476945 (goalie): Connor Hellebuyck, with saves by strength in his recent (regular season) games.
 * - 8483548 (goalie): Brandon Bussi, CAR. He won game 2025030414, so his row can be compared with that boxscore.
 */
export function mockPlayerStats(playerId: MockPlayerStatsId): PlayerStats {
  return copy(playerStats[playerId]);
}

/**
 * /api/nhl-stats/leaders?season=20252026&gameType=2: the top 5 skaters by hits (Yakov Trenin, 413) and by shots
 * (Nathan MacKinnon, 350).
 */
export function mockHitsAndShotsLeaders(): HitsAndShotsLeaders {
  return copy(hitsAndShotsLeaders20252026);
}

/** Seasons with a captured /api/nhl-stats/teams response. */
export type MockTeamStatsSeason = 20252026 | 20262027;

/**
 * /api/nhl-stats/teams?season={season}&gameType=2:
 * - 20252026: all 32 teams, Utah as 68. Boston (6) is 9th on the power play and 24th on the penalty kill.
 * - 20262027: no rows, because no game of that season has been played yet.
 */
export function mockTeamStats(season: MockTeamStatsSeason = 20252026): TeamStatsResponse {
  return copy(season === 20252026 ? teamStats20252026 : teamStats20262027);
}

/**
 * /api/nhl-stats/team-games?season=20262027&gameType=2, captured from a running app on 2026-11-15: every team's games
 * of the 2026-27 regular season through 2026-11-14, 650 rows (325 games) from 2026-09-29 on, as columns. San Jose (28)
 * has played 22 games, with 20 points, 56 goals for and 77 against.
 */
export function mockTeamGames(): TeamGamesResponse {
  return copy(teamGames20262027 as TeamGamesResponse);
}

/**
 * mockTeamGames() as one object per row, the way NhlStatsApiService.getTeamGames resolves them.
 */
export function mockTeamGameRows(): TeamGameStats[] {
  const columns = mockTeamGames().games;
  return columns.gameId.map((gameId, i) => {
    const row = {} as Record<keyof TeamGameStats, unknown>;
    (Object.keys(columns) as (keyof TeamGameStats)[]).forEach(field => row[field] = columns[field][i]);
    return row as unknown as TeamGameStats;
  });
}

/**
 * /api/nhl-stats/league-players?season=20262027&gameType=2&position=skater, captured from a running app on 2026-11-24
 * (789 skaters, mostTeamGames 26) and cut to 50 of them, as columns sorted by player ID. With the minimum of 7 games
 * (26 of 82 games, scaled from 20), 32 forwards and 14 defensemen qualify. Cutter Gauthier (8483445) has the most goals
 * per 60 of the forwards (22 in 24 games), then Leon Draisaitl (8477934: 23 goals, 16 primary assists, 12 hits in 26
 * games). Andrew Mangiapane, Jeff Viel and Ty Dellandrea have no goals. Under the minimum: Vladislav Namestnikov
 * (8476480, C, 6 games), Justin Dowling (C, 4), Justin Holl (D, 4) and Nick Jensen (D, 3). The skater/timeonice,
 * skater/penalties and skater/faceoffwins fields were added on 2026-11-24 from the same queries for the same 50, whose
 * other stats hadn't changed: Draisaitl has 34332 seconds on the ice, 234 faceoffs won and 175 lost, 4 penalties taken
 * and 6 drawn. Kyle Connor (8478398) and Pavel Dorofeyev took no faceoffs, nor did any of the defensemen.
 */
export function mockLeagueSkaters(): LeaguePlayersResponse<LeagueSkaterStats> {
  return copy(leagueSkaters20262027);
}

/**
 * /api/nhl-stats/league-players?season=20262027&gameType=2&position=goalie, captured with mockLeagueSkaters (79
 * goalies) and cut to 15. 14 have at least 7 games. Joel Hofer has the best save percentage of them (.9194), Jordan
 * Binnington the worst (.8465), and Connor Hellebuyck (8476945) is 7th (.8975, 8 wins in 9 decisions). Igor Shesterkin
 * (8478048) has 5 games, under the minimum, with a .9266 save percentage that's better than all of them.
 */
export function mockLeagueGoalies(): LeaguePlayersResponse<LeagueGoalieStats> {
  return copy(leagueGoalies20262027);
}

/**
 * /api/nst/players?season=20262027, captured from a running app on 2026-11-24 (789 skaters, read from Natural Stat
 * Trick's player season page) and cut to the 50 skaters of mockLeagueSkaters(), as columns sorted by player ID. Every
 * one of them has a row. Leon Draisaitl (8477934) has 13.64 expected goals (23 goals, so 9.36 above expected), 29 high
 * danger attempts, 3 rush attempts, 8 rebounds created and 19 hits taken in 34332 seconds, the stats API's
 * time on ice to the second. The on-ice columns (onIceTimeOnIce, onIceExpectedGoalsFor, onIceExpectedGoalsAgainst)
 * were added the same evening from NST's 5v5 on-ice page for the same 50, by then a game further for 4 of them:
 * Draisaitl's 27 games have 25460 seconds at 5v5, with 20.06 xG for and 16.09 against (2.28 against per 60).
 */
export function mockNstPlayers(): NstPlayersResponse {
  return copy<NstPlayersResponse>(nstPlayers20262027);
}

/** mockNstPlayers() as one object per skater, the way NaturalStatTrickService.getPlayers resolves them. */
export function mockNstPlayerRows(): NstPlayerStats[] {
  const columns = mockNstPlayers().players;
  return columns.playerId.map((_, i) => {
    const row = {} as Record<keyof NstPlayerStats, number>;
    (Object.keys(columns) as (keyof NstPlayerStats)[]).forEach(field => row[field] = columns[field][i]);
    return row as NstPlayerStats;
  });
}

/**
 * api-web edge/skater-detail/8477934/20262027/2, captured on 2026-11-24: Leon Draisaitl's NHL EDGE stats through 26
 * games, unchanged. Top speed 22.27 mph (percentile 0.6583), 61 bursts over 20 mph (0.9126), 85.66 miles skated
 * (0.9845), a top shot of 82.54 mph (0.4883) and 49.1% of his ice time in the offensive zone (0.9923).
 */
export function mockEdgeSkaterDetail(): EdgeSkaterDetail {
  return copy<EdgeSkaterDetail>(edgeSkaterDetail8477934);
}

/**
 * api-web edge/goalie-detail/8476945/20262027/2, captured on 2026-11-24: Connor Hellebuyck's NHL EDGE stats through
 * 10 games, unchanged. A .815 save percentage on high danger shots (percentile 0.6481) and a .900 or better save
 * percentage in 60% of his games (0.8704).
 */
export function mockEdgeGoalieDetail(): EdgeGoalieDetail {
  return copy<EdgeGoalieDetail>(edgeGoalieDetail8476945);
}

/**
 * src/assets/edge/20262027-2.json, the 2026-27 NHL EDGE season file written by build-edge-data.js with --partial on
 * 2026-11-24, cut to the 50 skaters of mockLeagueSkaters(), all of them in it.
 * It runs through 2026-11-24 (throughDate), a game further than the league fixture for some: Leon Draisaitl (8477934)
 * has 27 EDGE games, a 22.272 mph top speed and 61 bursts over 20 mph. Connor McDavid (8478402) is the fastest of
 * the 32 forwards with the minimum games (24.013 mph) and has the most bursts per 60.
 */
export function mockEdgeSeasonFile(): EdgeSeasonFile {
  return copy<EdgeSeasonFile>(edgeSeason20262027);
}

/** mockEdgeSeasonFile() as one object per skater, the way EdgeSeasonService.getEdgeSeason resolves it. */
export function mockEdgeSeason(): EdgeSeason {
  const file = mockEdgeSeasonFile();
  const columns = file.skaters;
  const skaters = columns.playerId.map((_, i) => {
    const row = {} as Record<keyof EdgeSeasonSkater, number>;
    (Object.keys(columns) as (keyof EdgeSeasonSkater)[]).forEach(field => row[field] = columns[field][i]);
    return row as EdgeSeasonSkater;
  });
  return {season: file.season, throughDate: file.throughDate, skaters};
}

/**
 * A league players response as one object per row, the way NhlStatsApiService.getLeaguePlayers resolves it.
 */
export function mockLeaguePlayerRows<T>(response: LeaguePlayersResponse<T>): LeaguePlayers<T> {
  const columns = response.players;
  const fields = Object.keys(columns) as (keyof T)[];
  const players = (columns as {playerId: number[]}).playerId.map((_, i) => {
    const row = {} as Record<keyof T, unknown>;
    fields.forEach(field => row[field] = columns[field][i]);
    return row as T;
  });
  return {players, mostTeamGames: response.mostTeamGames};
}

/**
 * /api/nhl-stats/team-players?teamId=6&season=20252026&gameType=2, captured from a running app on 2026-11-10: Boston's
 * 32 skaters and 3 goalies. David Pastrnak (RW) leads with 100 points in 77 games (29 goals, 71 assists, 86 hits); Morgan
 * Geekie has the most goals (39) and Charlie McAvoy (D) took no faceoffs (faceoffWinPct null), like 13 other skaters.
 * Lukas Reichel's row counts only his 10 games for Boston, though his teamAbbrevs is "CHI,VAN,BOS". Jeremy Swayman has
 * 54 starts and 31 wins (.9077, 2.70764 GAA); Michael DiPietro started none and has a 1.000 save percentage.
 */
export function mockTeamPlayers(): TeamPlayersResponse {
  return copy(teamPlayersBos20252026);
}

/**
 * /api/nhl-stats/seasons, captured on 2026-09-16: 2026-27 (first game, a preseason game, on 2026-09-19; no playoff game
 * yet) and 2025-26 (first game 2025-09-20, first playoff game 2026-04-18).
 */
export function mockSeasonDates(): SeasonDatesResponse {
  return copy(seasonDates);
}

/** Draft years and rounds with a captured draft/picks response. "now" is draft/picks/now, captured on 2026-09-17. */
export type MockDraftPicksKey = 'now' | 2006 | 2015 | 2021;

/**
 * Round 1 of draft/picks/{year}/1, captured on 2026-09-17. Every response lists the draft years 1979–2026 and rounds
 * 1–7.
 * - now: the 2026 draft (state "over"), 32 picks. #1 Gavin McKenna (LW) by the Toronto Maple Leafs. None of its
 *   players has an NHL game.
 * - 2006: 30 picks. #3 Toews, #10 Frolik and #13 Tlusty are "F". #19 Mitera, #20 Fischer and #24 Persson never played.
 * - 2015: 30 picks. #1 Connor McDavid (C) by the Edmonton Oilers, #22 Ilya Samsonov (G) by the Washington Capitals.
 * - 2021: 32 picks. #11 (Arizona Coyotes) is forfeited: no firstName or positionCode, lastName "Forfeited".
 */
export function mockDraftPicks(key: MockDraftPicksKey = 'now'): DraftPicksResponse {
  const responses = {now: draftPicksNow, 2006: draftPicks2006, 2015: draftPicks2015, 2021: draftPicks2021};
  return copy(responses[key]);
}

/** Draft years with a captured /api/nhl-stats/draft response for round 1. */
export type MockDraftStatsYear = 2006 | 2015;

/**
 * /api/nhl-stats/draft?year={year}&round=1, captured from the running app on 2026-09-17, sorted by overall pick:
 * - 2006: 27 players (23 skaters, 4 goalies: #11 Bernier 8 A, #15 Helenius 0 A, #23 Varlamov 8 A, #26 Irving 1 A).
 *   Toews (#3) is "C" with 383 G, 529 A, 912 P. No rows for #19, #20 and #24.
 * - 2015: 30 players, one per pick. McDavid (#1) 409 G, 811 A, 1220 P; Samsonov (#22) "G" with 0 G, 5 A, 5 P.
 */
export function mockDraftStats(year: MockDraftStatsYear = 2015): DraftStatsResponse {
  return copy(year === 2006 ? draftStats2006 : draftStats2015);
}

/**
 * src/assets/history/20252026-2.json for 7 games, generated on 2026-09-24 with `npm run build-season-data -- 20252026
 * --games 2025020259,2025021057,2025021061,2025021237,2025021290,2025021292,2025021293 --out ...`: 208 players, 252
 * skater rows and 16 goalie rows. The games overlap the recent games of mockPlayerStats: BOS 5 @ CAR 6 (2025021237)
 * has both Elias Lindholm and Brandon Bussi, Lindholm and Bussi also play 2025021292 and 2025021293, Leon Draisaitl
 * 2025021061 and Connor Hellebuyck 2025021290. STL @ WPG (2025021057) is the captured gamecenter game, and in WSH 4 @
 * CAR 1 (2025020259) Pyotr Kochetkov faced no shots in relief.
 */
export function mockSeasonHistory(): SeasonHistory {
  return copy(seasonHistory20252026);
}

/** The 7 game fixture as a season in progress, through its last game. */
export function derivedSeasonHistoryInProgress(): SeasonHistory {
  return {...mockSeasonHistory(), throughDate: '2026-04-14'};
}

/**
 * The 7 game fixture with one of its games played again `times` more times, a day apart from the day after the
 * fixture's last game (2026-04-15), with the same stat lines, so its winner has a winning streak, its loser a losing
 * one, and its scorers point streaks, for the trends page. The copies get game IDs from 2025021300 up, after the
 * fixture's. A game that isn't in the fixture gives the fixture unchanged.
 *
 * @param gameId - The game to play again, like 2025021292 (NJD 0 @ BOS 4, Jeremy Swayman's shutout).
 * @param times - How many more times.
 */
export function derivedSeasonHistoryWithRepeatedGame(gameId: number, times: number): SeasonHistory {
  const history = mockSeasonHistory();
  const games = history.games;
  const gameIndex = games.id.indexOf(gameId);
  if (gameIndex < 0) {
    return history;
  }
  const tables = [history.skaters, history.goalies] as unknown as Record<string, number[]>[];
  const rowsByTable = tables.map(table => table['game'].map((game, row) => game === gameIndex ? row : -1)
      .filter(row => row >= 0));
  for (let copy = 0; copy < times; copy++) {
    const newIndex = games.id.length;
    games.id.push(2025021300 + copy);
    games.date.push(dayjs('2026-04-15').add(copy, 'day').format('YYYY-MM-DD'));
    games.homeTeamId.push(games.homeTeamId[gameIndex]);
    games.awayTeamId.push(games.awayTeamId[gameIndex]);
    games.homeScore.push(games.homeScore[gameIndex]);
    games.awayScore.push(games.awayScore[gameIndex]);
    tables.forEach((table, tableIndex) => rowsByTable[tableIndex].forEach(row => {
      Object.keys(table).forEach(field => table[field].push(field === 'game' ? newIndex : table[field][row]));
    }));
  }
  return history;
}

/** Teams with captured club-schedule-season responses: the teams of the future game 2026020056 (UTA @ BOS). */
export type MockClubScheduleTeam = 'BOS' | 'UTA';

export type MockClubScheduleSeasonId = 20252026 | 20262027;

const clubScheduleResponses = {
  BOS: {20252026: clubScheduleBos20252026, 20262027: clubScheduleBos20262027},
  UTA: {20252026: clubScheduleUta20252026, 20262027: clubScheduleUta20262027}
};

/**
 * club-schedule-season/{abbrev}/{season} for BOS and UTA:
 * - 20262027 (same games as .../now on 2026-09-15), trimmed to the first 10 games: 4 preseason games, then regular
 *   season games up to 2026020056 and the one after it. None has been played (all FUT), and previousSeason is 20252026.
 * - 20252026, BOS trimmed to its first 8 games (6 preseason games with gameState FINAL, then 2025020005 and 2025020008)
 *   and its last 8 (2025021278 and 2025021292, then the 6-game 1st round loss to BUF, game 5 won in OT). UTA trimmed to
 *   its last 8 (2 regular season games, then the 6-game 1st round loss to VGK, games 4 and 5 lost in OT).
 */
export function mockClubScheduleSeason(teamAbbrev: MockClubScheduleTeam, season: MockClubScheduleSeasonId): ClubScheduleSeason {
  return copy(clubScheduleResponses[teamAbbrev][season]);
}

/** Captured club-stats/{abbrev}/{season}/{gameType} responses, as "{abbrev}-{season}-{gameType}". */
export type MockClubStatsKey = 'BOS-20252026-2' | 'BOS-20262027-2' | 'BOS-20262027-3' | 'UTA-20252026-2' |
    'UTA-20262027-2' | 'CAR-20252026-3' | 'VGK-20252026-3';

const clubStatsResponses: Record<MockClubStatsKey, unknown> = {
  'BOS-20252026-2': clubStatsBos20252026Regular,
  'BOS-20262027-2': clubStatsBos20262027Regular,
  'BOS-20262027-3': clubStatsBos20262027Playoffs,
  'UTA-20252026-2': clubStatsUta20252026Regular,
  'UTA-20262027-2': clubStatsUta20262027Regular,
  'CAR-20252026-3': clubStatsCar20252026Playoffs,
  'VGK-20252026-3': clubStatsVgk20252026Playoffs
};

/**
 * club-stats/{abbrev}/{season}/{gameType}, captured on 2026-10-04, unchanged:
 * - BOS and UTA, the teams of the future game 2026020056 (UTA @ BOS), in 2026-27 after 3 regular season games each.
 *   Mostly ties: BOS forwards JJ Peterka 2-0-2, Elias Lindholm and Fraser Minten 1-1-2 and David Pastrnak 0-2-2 behind
 *   Mark Kastelic's 3 points, defensemen Nikita Zadorov and Mason Lohrei both 0-2-2; UTA forwards Dylan Guenther 3-2-5
 *   and Clayton Keller 0-5-5, and goalies Karel Vejmelka (2 starts) and Sebastian Cossa (1 start) with a win each.
 *   BOS-20262027-3 is the playoffs before they start: no skaters or goalies.
 * - BOS and UTA in 2025-26, a full regular season. BOS: David Pastrnak's 100 points lead the forwards, Charlie
 *   McAvoy's 61 the defensemen and Jeremy Swayman's 31 wins the goalies, and Michael DiPietro played 1 game in relief
 *   (no start, no win). UTA: Clayton Keller's 88 points lead.
 * - CAR and VGK in the 2025-26 playoffs (the teams of the final, 2025030414): 19 and 22 games.
 */
export function mockClubStats(key: MockClubStatsKey): ClubStats {
  return copy(clubStatsResponses[key]);
}

// The live derived helpers below edit finished games so a spec can reuse a fixture it already asserts against. Their
// shape was checked against the live game captured on 2026-09-19 (mockGameBundle(2026010001), mockIntermissionLanding,
// mockCriticalLanding, mockLiveScoreResponse). Use those captures for anything only a live response has, like
// `situation` or a goal without a highlightClip.

/**
 * Derived: the regulation final (STL @ WPG) landing as if live in the 2nd period with 5:32 left, WPG leading 2-0 after
 * its two 1st period goals. A live landing lists the period in progress in summary.scoring with no goals yet, as
 * mockGameLanding(2026010001) does for its 3rd period, so the 2nd is kept with its goals dropped.
 */
export function derivedLiveLanding(): GameLanding {
  const landing = mockGameLanding(2025021057);
  landing.gameState = NhlGameStateEnum.LIVE;
  landing.homeTeam.score = 2;
  landing.awayTeam.score = 0;
  landing.periodDescriptor = {...landing.periodDescriptor, number: 2};
  landing.clock = {timeRemaining: '05:32', secondsRemaining: 332, running: true, inIntermission: false};
  landing.summary.scoring = landing.summary.scoring.slice(0, 2);
  landing.summary.scoring[1] = {...landing.summary.scoring[1], goals: []};
  return landing;
}

/**
 * Derived: the live landing in the 1st intermission with 16:40 left. clock.secondsRemaining counting the intermission
 * down, with periodDescriptor still the period that just ended, matches mockIntermissionLanding.
 */
export function derivedIntermissionLanding(): GameLanding {
  const landing = derivedLiveLanding();
  landing.periodDescriptor = {...landing.periodDescriptor, number: 1};
  landing.clock = {timeRemaining: '16:40', secondsRemaining: 1000, running: false, inIntermission: true};
  landing.summary.scoring = landing.summary.scoring.slice(0, 1);
  return landing;
}

/**
 * Derived: the regulation final (STL @ WPG) play-by-play at the same moment as derivedLiveLanding (2nd period, 5:32
 * left, WPG leading 2-0): only the plays up to 14:28 of the 2nd, and no game outcome.
 */
export function derivedLivePlayByPlay(): PlayByPlay {
  const playByPlay = mockGamePlayByPlay(2025021057);
  playByPlay.gameState = NhlGameStateEnum.LIVE;
  playByPlay.homeTeam.score = 2;
  playByPlay.awayTeam.score = 0;
  playByPlay.periodDescriptor = {...playByPlay.periodDescriptor, number: 2};
  playByPlay.clock = {timeRemaining: '05:32', secondsRemaining: 332, running: true, inIntermission: false};
  delete playByPlay.gameOutcome;
  playByPlay.plays = playByPlay.plays.filter(play => play.periodDescriptor.number === 1 ||
      (play.periodDescriptor.number === 2 && play.timeInPeriod <= '14:28'));
  return playByPlay;
}

/**
 * Derived: the regulation final (VGK 0 @ PIT 5) as if live in the 2nd period with 5:32 left. A live score game
 * carrying both clock and periodDescriptor matches mockLiveScoreGame.
 */
export function derivedLiveGame(): ScoreGame {
  const game = mockRegulationFinal();
  game.gameState = NhlGameStateEnum.LIVE;
  game.periodDescriptor = {...game.periodDescriptor, number: 2, periodType: NhlPeriodTypeEnum.REGULATION};
  game.clock = {timeRemaining: '05:32', secondsRemaining: 332, running: true, inIntermission: false};
  delete game.gameOutcome;
  return game;
}

/**
 * Derived: the future UTA @ BOS game with another schedule state, like TBD or postponed.
 */
export function derivedScheduleStateGame(gameScheduleState: NhlGameScheduleStateEnum): ScoreGame {
  const game = mockFutureGame();
  game.gameScheduleState = gameScheduleState;
  return game;
}

/**
 * Derived: series A (BUF vs BOS) after game 4, with BUF leading 3-1. The carousel series has no winner yet. The schedule
 * keeps games 1-4 and turns game 5 into an unplayed game (no score, period, outcome or series status).
 */
export function derivedSeriesInProgress(): {series: PlayoffCarouselSeries, schedule: PlayoffSeriesSchedule} {
  const series = mockRankedCarouselSeries('A');
  series.topSeed.wins = 3;
  series.bottomSeed.wins = 1;
  delete series.winningTeamId;
  delete series.losingTeamId;

  const schedule = mockPlayoffSeriesSchedule('A');
  schedule.games = schedule.games.slice(0, 5);
  const nextGame = schedule.games[4];
  nextGame.gameState = NhlGameStateEnum.FUTURE;
  delete nextGame.homeTeam.score;
  delete nextGame.awayTeam.score;
  delete nextGame.periodDescriptor;
  delete nextGame.gameOutcome;
  delete nextGame.seriesStatus;
  return {series, schedule};
}

/** Games with a captured /api/nst/game/{id} response, matching the gamecenter-* responses of the same game. */
export type MockNstGameId = 2026020010 | 2025030414;

/**
 * /api/nst/game/{id}: Natural Stat Trick's all situations Corsi and xG, 18 skaters a team, all with NHL player IDs.
 * - 2026020010: TBL @ NYR. Rangers out-attempted 52-63 (45.2% Corsi) but ahead on xG, 4.85-3.66. Highest individual
 *   xG: Marcus Pettersson (8477969, 0.66, on ice for 16-24 Corsi) and Pontus Holmberg (8480995, 0.91, 14-14).
 * - 2025030414: CAR @ VGK, Stanley Cup Final game 4. Corsi tied 52-52, xG 2.49 (VGK) to 3.03 (CAR). Mark Stone
 *   (8475913) had 0.6 xG and 25-18 Corsi.
 *
 * Their shots (each skater's goals, shots on goal and missed shots with their xG) match the gamecenter-* play-by-play:
 * all 76 of 2025030414's, and 74 of 2026020010's 76, which leaves out Jake Guentzel's shot from behind the net
 * (17:34 of the 1st) and Igor Shesterkin's empty net goal (a goalie has no event map). 2026020010 has two shots by
 * Pontus Holmberg at 2:05 of the 2nd, 5ft and 6ft out, both 0.3 xG.
 */
/**
 * /api/nst/team-games?season=20262027, captured from a running app on 2026-11-16 and cut to the 325 games of
 * mockTeamGames() (through 2026-11-14): every team's 5v5 xG for and against per game, 650 rows as columns. San Jose's
 * 22 games add up to 36.56 xG for and 55.96 against (39.5% xGF).
 * NST names St. Louis "St Louis Blues" and Montréal "Montreal Canadiens".
 */
export function mockNstTeamGames(): NstTeamGamesResponse {
  return copy(nstTeamGames20262027);
}

/**
 * mockNstTeamGames() as one object per row with the NHL's team ID, the way NaturalStatTrickService.getTeamGames
 * resolves them.
 */
export function mockNstTeamGameRows(): NstTeamGameStats[] {
  const response = mockNstTeamGames();
  const games = response.games;
  return games.gameId.map((gameId, i) => ({
    gameId,
    teamId: NhlTeamUtils.getTeamIdByName(response.teams[games.team[i]]),
    expectedGoalsFor: games.expectedGoalsFor[i],
    expectedGoalsAgainst: games.expectedGoalsAgainst[i]
  }));
}

/**
 * mockTeamGameRows() with NST's expected goals merged in, the games a page rates the league on when NST answers.
 */
export function mockRatedTeamGameRows(): TeamGameStats[] {
  return TeamRatingUtils.withExpectedGoals(mockTeamGameRows(), mockNstTeamGameRows());
}

export function mockNstGameStats(gameId: MockNstGameId): NstGameStats {
  return copy(gameId === 2026020010 ? nstGame2026020010 : nstGame2025030414);
}

/**
 * /api/nst/game/2026020144: LAK 2 @ WSH 2 on 2026-10-20, captured live 3:04 into the 2nd period, when NST's stats only
 * went to 0:12 of it (period 2, timeInPeriod "0:12", not final). Capitals 16-14 on Corsi and 1.04-0.69 on xG, all of
 * it from the 1st. Its 18 goals and shots on goal are the 1st period's 18 in mockLiveNstPlayByPlay.
 */
export function mockLiveNstGameStats(): NstGameStats {
  return copy(nstGame2026020144Live);
}

/**
 * gamecenter/2026020144/play-by-play, fetched in the same second as mockLiveNstGameStats: LIVE, 3:04 into the 2nd
 * (16:56 left). Of its 22 goals and shots on goal, the 2nd period's 4 (events 501, 515, 516 and 522, from 0:22 to
 * 1:56) are past how far NST had got.
 */
export function mockLiveNstPlayByPlay(): PlayByPlay {
  return copy(gamecenter2026020144PlayByPlayLive);
}

/**
 * /api/espn/game for two ESPN+ games of 2026-12-12: "live" is ANA @ BUF (NHL 2026020518, ESPN 401892913) in the 1st
 * intermission, with its stream in ESPN's player, and "pre" NSH @ SEA (NHL 2026020526, ESPN 401892921) before it
 * started, with only its ESPN game page.
 */
export function mockEspnGameLink(state: "live" | "pre"): EspnGameLink {
  return copy(state === "live" ? espnGame2026020518Live : espnGame2026020526Pre);
}
