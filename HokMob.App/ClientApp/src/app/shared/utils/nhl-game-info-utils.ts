import {NhlGameStateEnum} from "@shared/enums/nhl-game-state.enum";
import {SeriesStatus, TvBroadcast} from "@shared/models/nhl-web-api/common.model";
import {NhlGameTypeEnum} from "@shared/enums/nhl-game-type.enum";
import {
  ClubScheduleGame,
  ClubScheduleTeam,
  TeamFormReference
} from "@shared/models/nhl-web-api/club-schedule.model";
import {ScoreGame, ScoreTeam} from "@shared/models/nhl-web-api/score.model";

export class NhlGameInfoUtils {

  /**
   * Returns the league label for a game, like "NHL Regular Season" or "Stanley Cup Final: Tied 2-2". Before a playoff
   * series starts, the matchup ("CAR vs VGK") is shown instead of the status.
   *
   * @param gameType - The game type from the new NHL API.
   * @param seriesStatus - The playoff series status from the score response, if loaded.
   */
  public static getGameDescription(gameType: NhlGameTypeEnum, seriesStatus: SeriesStatus): string {
    switch (gameType) {
      case NhlGameTypeEnum.PLAYOFFS: {
        if (!seriesStatus) {
          return "NHL Playoffs";
        }
        let status = NhlGameInfoUtils.getSeriesStatusShort(seriesStatus);
        if (status === "(0-0)") {
          status = seriesStatus.topSeedTeamAbbrev + " vs " + seriesStatus.bottomSeedTeamAbbrev;
        }
        return (seriesStatus.seriesTitle || "NHL Playoffs") + ": " + status;
      }
      case NhlGameTypeEnum.PRESEASON:
        return "NHL Preseason";
      case NhlGameTypeEnum.REGULAR_SEASON:
        return "NHL Regular Season";
      default:
        return "NHL";
    }
  }

  /**
   * Returns a short label for a game that is not part of the regular season, like "PRE" or "PLAYOFFS", so a
   * scorecard or a form row can be told apart at a glance. A regular season game needs no label and returns an
   * empty string.
   *
   * @param gameType - The game type from the new NHL API.
   */
  public static getGameTypeLabel(gameType: NhlGameTypeEnum): string {
    switch (gameType) {
      case NhlGameTypeEnum.PRESEASON:
        return "PRE";
      case NhlGameTypeEnum.PLAYOFFS:
        return "PLAYOFFS";
      default:
        return "";
    }
  }

  /**
   * Returns a short playoff series status, like "CAR leads 3-1", "Tied 2-2" or "CAR wins 4-2", or "(0-0)" before the
   * series starts.
   *
   * @param seriesStatus - The series status from the new NHL API score response.
   */
  public static getSeriesStatusShort(seriesStatus: SeriesStatus): string {
    if (!seriesStatus) {
      return "";
    }
    let topSeedWins = seriesStatus.topSeedWins ?? 0;
    let bottomSeedWins = seriesStatus.bottomSeedWins ?? 0;
    if (topSeedWins === bottomSeedWins) {
      return topSeedWins === 0 ? "(0-0)" : "Tied " + topSeedWins + "-" + bottomSeedWins;
    }
    let leaderAbbrev = topSeedWins > bottomSeedWins ? seriesStatus.topSeedTeamAbbrev : seriesStatus.bottomSeedTeamAbbrev;
    let leaderWins = Math.max(topSeedWins, bottomSeedWins);
    let trailerWins = Math.min(topSeedWins, bottomSeedWins);
    let verb = leaderWins >= seriesStatus.neededToWin ? " wins " : " leads ";
    return leaderAbbrev + verb + leaderWins + "-" + trailerWins;
  }

  /**
   * Returns a team's last finished games before a point in time, most recent first, for the team form. On the game
   * page that point is the game the form leads up to, on the team page it's now. Preseason games only count when the
   * reference is a preseason game.
   *
   * @param games - Games from the team's club schedule, in any order.
   * @param reference - The game the form is shown for (like its landing), or the season and time of a team page.
   * @param count - The maximum number of games to return.
   */
  public static getTeamFormGames(games: ClubScheduleGame[], reference: TeamFormReference,
                                 count: number = 5): ClubScheduleGame[] {
    if (!reference) {
      return [];
    }
    const referenceStart = Date.parse(reference.startTimeUTC);
    const includePreseason = reference.gameType === NhlGameTypeEnum.PRESEASON;
    return (games ?? [])
        .filter(item => item.id !== reference.id && NhlGameInfoUtils.isCompletedGame(item.gameState) &&
            (includePreseason || item.gameType !== NhlGameTypeEnum.PRESEASON) &&
            Date.parse(item.startTimeUTC) < referenceStart)
        .sort((a, b) => Date.parse(b.startTimeUTC) - Date.parse(a.startTimeUTC))
        .slice(0, count);
  }

  /**
   * Returns a team's next games, the ones that aren't over, soonest first.
   *
   * @param games - Games from the team's club schedule, in any order.
   * @param count - The maximum number of games to return.
   */
  public static getUpcomingGames(games: ClubScheduleGame[], count: number = 5): ClubScheduleGame[] {
    return (games ?? [])
        .filter(game => !NhlGameInfoUtils.isCompletedGame(game.gameState))
        .sort((gameA, gameB) => Date.parse(gameA.startTimeUTC) - Date.parse(gameB.startTimeUTC))
        .slice(0, count);
  }

  /**
   * Converts a club schedule game to the score response shape that app-scorecard and the team page's next game
   * expect. The club schedule names teams with a common name and a place name instead of the score response's single
   * name, and has no clock, period or series status: those come from score/{gameDate} for a live game.
   *
   * @param game - A game from a club schedule.
   */
  public static toScoreGame(game: ClubScheduleGame): ScoreGame {
    if (!game) {
      return undefined;
    }
    return {
      ...game,
      homeTeam: NhlGameInfoUtils.toScoreTeam(game.homeTeam),
      awayTeam: NhlGameInfoUtils.toScoreTeam(game.awayTeam)
    };
  }

  private static toScoreTeam(team: ClubScheduleTeam): ScoreTeam {
    return {
      id: team?.id,
      name: team?.commonName,
      abbrev: team?.abbrev,
      score: team?.score,
      logo: team?.logo
    };
  }

  /**
   * Whether the game hasn't started yet (gameState FUT or PRE).
   */
  public static isFutureGame(gameState: NhlGameStateEnum): boolean {
    return gameState === NhlGameStateEnum.FUTURE || gameState === NhlGameStateEnum.PREGAME;
  }

  /**
   * Whether the game is in progress (gameState LIVE or CRIT). CRIT is the last minutes of a close game, and carries
   * the same clock and periodDescriptor as LIVE.
   */
  public static isLiveGame(gameState: NhlGameStateEnum): boolean {
    return gameState === NhlGameStateEnum.LIVE || gameState === NhlGameStateEnum.CRITICAL;
  }

  /**
   * Whether the game is over (gameState OVER, FINAL or OFF). OVER is the few minutes between the final horn and
   * FINAL, and already has the final score and gameOutcome.
   */
  public static isCompletedGame(gameState: NhlGameStateEnum): boolean {
    return gameState === NhlGameStateEnum.OVER || gameState === NhlGameStateEnum.FINAL ||
        gameState === NhlGameStateEnum.OFF;
  }

  /** The network shown for a game without a US national broadcast, out of the viewer's market. */
  private static readonly espnPlus = "ESPN+";

  /**
   * US national streaming services. They rank below the US national TV networks (ABC, TNT, ESPN, NHL Network), with
   * ESPN+ first by its sequence number.
   */
  private static readonly usStreamingNetworks = new Set(["ESPN+", "HULU", "DISNEY+", "HBO MAX", "MAX"]);

  /**
   * Sorts a game's broadcasts by how widely they air: US national TV networks first (ABC, TNT, ESPN, NHL Network),
   * then US national streaming (ESPN+), then Canadian national networks, then local and team networks. Each group
   * keeps the NHL's sequence number order. Returns a new array, empty when there are no broadcasts.
   *
   * @param broadcasts - The tvBroadcasts of a game in any api-web response.
   */
  public static sortBroadcasts(broadcasts: TvBroadcast[]): TvBroadcast[] {
    return [...(broadcasts ?? [])].filter(broadcast => broadcast?.network?.trim())
      .sort((a, b) => NhlGameInfoUtils.getBroadcastRank(a) - NhlGameInfoUtils.getBroadcastRank(b) ||
        (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0));
  }

  /**
   * The team whose local market the viewer is in, for the ESPN+ fallback: San Jose (the Bay Area), where most
   * visitors are, until the app can tell a visitor's location.
   */
  public static readonly viewerMarketTeamId = 28;

  /**
   * The network of a game's most widely aired broadcast (see sortBroadcasts), like "TNT", or empty if there is none.
   * When the game has broadcasts but none on US national TV or streaming, it's "ESPN+", which streams every game out
   * of the teams' local markets, unless one of the teams is the viewer's (viewerMarketTeamId), where ESPN+ blacks it
   * out. Then the viewer's team's own local network shows, ahead of a Canadian national one the viewer can't watch.
   *
   * @param broadcasts - The tvBroadcasts of a game in any api-web response.
   * @param teamIds - The game's home and away team IDs, in that order.
   */
  public static getPrimaryNetwork(broadcasts: TvBroadcast[], teamIds: number[] = []): string {
    const sorted = NhlGameInfoUtils.sortBroadcasts(broadcasts);
    const hasUsNational = sorted.some(broadcast => NhlGameInfoUtils.getBroadcastRank(broadcast) <= 1);
    const viewerTeamIndex = teamIds?.indexOf(NhlGameInfoUtils.viewerMarketTeamId) ?? -1;
    if (sorted.length && !hasUsNational) {
      if (viewerTeamIndex < 0) {
        return NhlGameInfoUtils.espnPlus;
      }
      const viewerMarket = viewerTeamIndex === 0 ? "H" : "A";
      const local = sorted.find(broadcast => broadcast.market === viewerMarket);
      if (local) {
        return local.network.trim();
      }
    }
    return sorted[0]?.network.trim() ?? "";
  }

  /**
   * A broadcast's group for sortBroadcasts: 0 for US national TV, 1 for US national streaming, 2 for Canadian
   * national, 3 for local (market H or A) and anything else.
   */
  private static getBroadcastRank(broadcast: TvBroadcast): number {
    if (broadcast.market !== "N") {
      return 3;
    }
    if (broadcast.countryCode === "US") {
      return NhlGameInfoUtils.usStreamingNetworks.has(broadcast.network.trim().toUpperCase()) ? 1 : 0;
    }
    return broadcast.countryCode === "CA" ? 2 : 3;
  }
}
