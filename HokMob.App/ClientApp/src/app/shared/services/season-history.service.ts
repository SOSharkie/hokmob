import {Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {
  HistoryGame,
  HistoryPlayer,
  PositionGroup,
  RatedGame,
  RatedSeason,
  SeasonHistory,
  SeasonHistoryRows
} from "@shared/models/nhl-history/season-history.model";
import {GoalieGameStats, SkaterGameStats} from "@shared/models/nhl-stats-api/player-stats.model";
import {NhlGameTypeEnum} from "@shared/enums/nhl-game-type.enum";
import {StatsUtils} from "@shared/utils/stats-utils";
import {PlayerPercentileUtils} from "@shared/utils/player-percentile-utils";

/**
 * A season the players page has data for.
 */
export interface HistorySeasonOption {
  season: number;
  gameType: number;
}

/**
 * The players page's data: a season's per game stat lines, preloaded into src/assets/history by build-season-data.js,
 * and rated in the browser with the same formulas as the game and player pages. A season in progress is a snapshot of
 * its final games, up to the file's throughDate. The file is a static asset, so it stays out of the main bundle. The
 * players page loads it, and so do the player page for its featured season's rating column, the team page for its
 * players' ratings and a future game's season leaders.
 */
@Injectable()
export class SeasonHistoryService {

  /** The seasons with a file in src/assets/history, newest first. */
  public static readonly seasons: HistorySeasonOption[] = [
    {season: 20262027, gameType: NhlGameTypeEnum.REGULAR_SEASON},
    {season: 20252026, gameType: NhlGameTypeEnum.REGULAR_SEASON},
    {season: 20242025, gameType: NhlGameTypeEnum.REGULAR_SEASON}
  ];

  /** The top of the rating scale, where a rating is capped. */
  private static readonly maxRating = 10;

  private readonly historyUrl = "assets/history/";

  /** Each season's file, shared by every caller for the rest of the session. */
  private readonly seasonFiles = new Map<string, Promise<SeasonHistory>>();

  /** Each season's rating, shared by every caller for the rest of the session. */
  private readonly ratedSeasons = new Map<string, Promise<RatedSeason>>();

  constructor(private http: HttpClient) { }

  /**
   * Gets a season's file as it is, unrated, for the trends page, which reads stats the ratings leave out (shots,
   * power play goals, the teams' Corsi). It's loaded once and kept for the session, and getSeasonHistory rates the
   * same copy; a failed load isn't kept, so the next call tries again.
   *
   * @param season - The season ID, like 20252026.
   * @param gameType - 2 for the regular season (the default), 3 for the playoffs.
   */
  public getSeasonFile(season: number, gameType: number = NhlGameTypeEnum.REGULAR_SEASON): Promise<SeasonHistory> {
    const key = season + "-" + gameType;
    let seasonFile = this.seasonFiles.get(key);
    if (!seasonFile) {
      seasonFile = new Promise((resolve, reject) => {
        return this.http.get<SeasonHistory>(this.historyUrl + key + ".json").subscribe({
          next: (history) => resolve(history),
          error: (error) => {
            console.error(error);
            reject(error);
          }
        });
      });
      this.seasonFiles.set(key, seasonFile);
      seasonFile.catch(() => this.seasonFiles.delete(key));
    }
    return seasonFile;
  }

  /**
   * Gets a season's every game rating. The file is loaded and rated once, and kept for the session; a failed load
   * isn't kept, so the next call tries again.
   *
   * @param season - The season ID, like 20252026.
   * @param gameType - 2 for the regular season (the default), 3 for the playoffs.
   */
  public getSeasonHistory(season: number, gameType: number = NhlGameTypeEnum.REGULAR_SEASON): Promise<RatedSeason> {
    const key = season + "-" + gameType;
    let ratedSeason = this.ratedSeasons.get(key);
    if (!ratedSeason) {
      // getSeasonFile logs a failed load
      ratedSeason = this.getSeasonFile(season, gameType).then(history => {
        try {
          return SeasonHistoryService.rateSeason(history);
        } catch (error) {
          console.error(error);
          throw error;
        }
      });
      this.ratedSeasons.set(key, ratedSeason);
      ratedSeason.catch(() => this.ratedSeasons.delete(key));
    }
    return ratedSeason;
  }

  /**
   * Rates every skater and goalie row of a season's history in one pass. Each row is turned into the stats API game
   * row it came from and rated by StatsUtils.calculateSkaterGameRating / calculateGoalieGameRating, like the player
   * page's recent games. Goalies who faced no shots are left out. A game rated 10 also gets its uncapped rating, a
   * skater's game its 5v5 Corsi counts and a goalie's its goals saved above average, for the player page.
   *
   * @param history - The season's history file.
   */
  public static rateSeason(history: SeasonHistory): RatedSeason {
    const gameColumns = history.games;
    const games: HistoryGame[] = gameColumns.id.map((id, index) => ({
      id,
      date: gameColumns.date[index],
      homeTeamId: gameColumns.homeTeamId[index],
      awayTeamId: gameColumns.awayTeamId[index],
      homeScore: gameColumns.homeScore[index],
      awayScore: gameColumns.awayScore[index]
    }));
    const playerColumns = history.players;
    const players: HistoryPlayer[] = playerColumns.id.map((id, index) => ({
      id,
      name: playerColumns.name[index],
      position: playerColumns.position[index]
    }));

    const ratedGames: RatedGame[] = [];
    const toRatedGame = (row: number, rows: SeasonHistoryRows, rating: number, uncappedRating: () => number,
                         timeOnIce: number): RatedGame => {
      const player = players[rows.player[row]];
      const game = games[rows.game[row]];
      const isHome = rows.home[row] === 1;
      return {
        player,
        game,
        teamId: isHome ? game.homeTeamId : game.awayTeamId,
        opponentId: isHome ? game.awayTeamId : game.homeTeamId,
        position: SeasonHistoryService.getPositionGroup(player.position),
        rating,
        // Only worked out for the few 10s
        uncappedRating: rating >= SeasonHistoryService.maxRating ? uncappedRating() : undefined,
        timeOnIce
      };
    };

    const skaters = history.skaters;
    for (let row = 0; row < skaters.player.length; row++) {
      // Only the fields the rating reads
      const game = {
        playerId: players[skaters.player[row]].id,
        positionCode: players[skaters.player[row]].position,
        timeOnIcePerGame: skaters.timeOnIcePerGame[row],
        goals: skaters.goals[row],
        assists: skaters.assists[row],
        plusMinus: skaters.plusMinus[row],
        penaltyMinutes: skaters.penaltyMinutes[row],
        ppGoals: skaters.ppGoals[row],
        shots: skaters.shots[row],
        faceoffWinPct: skaters.faceoffWinPct[row],
        totalPrimaryAssists: skaters.totalPrimaryAssists[row],
        totalSecondaryAssists: skaters.totalSecondaryAssists[row],
        ppAssists: skaters.ppAssists[row],
        hits: skaters.hits[row],
        blockedShots: skaters.blockedShots[row],
        takeaways: skaters.takeaways[row],
        giveaways: skaters.giveaways[row],
        totalFaceoffs: skaters.totalFaceoffs[row],
        penaltiesDrawn: skaters.penaltiesDrawn[row]
      } as SkaterGameStats;
      const ratedGame = toRatedGame(row, skaters, StatsUtils.calculateSkaterGameRating(game),
          () => StatsUtils.getSkaterGameRawRating(game), game.timeOnIcePerGame);
      ratedGame.satFor = skaters.satFor?.[row];
      ratedGame.satAgainst = skaters.satAgainst?.[row];
      ratedGames.push(ratedGame);
    }

    const goalies = history.goalies;
    for (let row = 0; row < goalies.player.length; row++) {
      const shotsAgainst = goalies.evShotsAgainst[row] + goalies.ppShotsAgainst[row] + goalies.shShotsAgainst[row];
      if (shotsAgainst === 0) {
        continue;
      }
      const saves = goalies.evSaves[row] + goalies.ppSaves[row] + goalies.shSaves[row];
      const game = {
        playerId: players[goalies.player[row]].id,
        timeOnIce: goalies.timeOnIce[row],
        gamesStarted: goalies.gamesStarted[row],
        wins: goalies.wins[row],
        goals: goalies.goals?.[row] ?? 0,
        assists: goalies.assists?.[row] ?? 0,
        evSaves: goalies.evSaves[row],
        evShotsAgainst: goalies.evShotsAgainst[row],
        ppSaves: goalies.ppSaves[row],
        ppShotsAgainst: goalies.ppShotsAgainst[row],
        shSaves: goalies.shSaves[row],
        shShotsAgainst: goalies.shShotsAgainst[row],
        saves,
        shotsAgainst,
        savePct: saves / shotsAgainst
      } as GoalieGameStats;
      const ratedGame = toRatedGame(row, goalies, StatsUtils.calculateGoalieGameRating(game),
          () => StatsUtils.getGoalieGameRawRating(game), game.timeOnIce);
      ratedGame.goalsSavedAboveAverage = StatsUtils.getGoalsSavedAboveAverage(StatsUtils.toBoxscoreGoalie(game));
      ratedGames.push(ratedGame);
    }
    ratedGames.sort((gameA, gameB) => gameA.game.id - gameB.game.id);

    return {
      season: history.season,
      gameType: history.gameType,
      throughDate: history.throughDate,
      players,
      games,
      ratedGames
    };
  }

  /**
   * The position group of a position code: D and G are their own, and C, L and R are forwards.
   */
  public static getPositionGroup(position: string): PositionGroup {
    return PlayerPercentileUtils.getPositionGroup(position);
  }
}
