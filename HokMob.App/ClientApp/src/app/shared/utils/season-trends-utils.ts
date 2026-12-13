import dayjs from "dayjs";
import {RatedSeason, SeasonHistory} from "@shared/models/nhl-history/season-history.model";
import {
  SeasonTrend,
  SeasonTrends,
  TeamTrends,
  TrendDirection,
  TrendFormGame,
  TrendType
} from "@shared/models/nhl-history/season-trend.model";
import {NhlTeamUtils} from "@shared/utils/nhl-team-utils";
import {RatingColorUtils} from "@shared/utils/rating-color-utils";
import {StatsUtils} from "@shared/utils/stats-utils";
import {PlayerPercentileUtils} from "@shared/utils/player-percentile-utils";

/** A game's result for one team: a win, an overtime or shootout loss, or a loss in regulation. */
type GameResult = "W" | "OT" | "L";

/** One team's line in one game, summed from the history file's skater rows. */
interface TeamGameLine {
  gameId: number;
  date: string;
  teamId: number;
  opponentId: number;
  isHome: boolean;
  goalsFor: number;
  goalsAgainst: number;
  result: GameResult;
  /** The 5v5 shot attempts of every skater's time on ice, so about five times the team's: only their share counts. */
  corsiFor: number;
  corsiAgainst: number;
  powerPlayGoals: number;
}

/** The fields every player line has. */
interface PlayerGameLine {
  gameId: number;
  date: string;
  teamId: number;
  opponentId: number;
  isHome: boolean;
  rating: number;
}

interface SkaterGameLine extends PlayerGameLine {
  goals: number;
  assists: number;
  points: number;
  shots: number;
  /** Seconds. */
  timeOnIce: number;
}

interface GoalieGameLine extends PlayerGameLine {
  saves: number;
  shotsAgainst: number;
  goalsSavedAboveAverage: number;
  result: GameResult;
}

/** A player and their games, oldest first. */
interface PlayerLog<T extends PlayerGameLine> {
  playerId: number;
  name: string;
  position: string;
  games: T[];
}

/**
 * How far a team has to stand out for a trend: the trends page's bars, or the lower ones of a team's trends tab, which
 * shows a team's best three whatever they are.
 */
interface TeamThresholds {
  /** The least z-score against the league. */
  minZ: number;
  /** The shortest winning or winless streak. */
  minStreak: number;
  /** The shortest point streak. */
  minPointStreak: number;
  /** The least change in points percentage from before the two weeks. */
  minFormChange: number;
}

/** A trend's words: its stat, headline and the sentence behind it. */
type TrendText = Pick<SeasonTrend, "stat" | "statLabel" | "headline" | "detail" | "isRating">;

/** A game's bar in a player trend's strip. */
type TrendBarValue = Pick<TrendFormGame, "value" | "label" | "note" | "color">;

/** The two weeks the trends look at. */
interface TrendWindow {
  from: string;
  through: string;
  /** The first day as the sentences write it, like "Nov 14". */
  fromLabel: string;
}

/** A team's games in the two weeks and before them, with the league wide numbers its trends compare. */
interface TeamWindowStats {
  teamId: number;
  games: TeamGameLine[];
  recent: TeamGameLine[];
  before: TeamGameLine[];
  goalsForPerGame: number;
  goalsAgainstPerGame: number;
  goalDifferentialPerGame: number;
  powerPlayGoalsPerGame: number;
  corsiPct: number;
  corsiPctBefore: number;
}

/**
 * The trends page's trends (see "Trends page" in docs/nhl-api.md): the five most interesting team trends and the five
 * most interesting player trends of a season's last two weeks, from its history file. Each check below turns a team or
 * player into a candidate with a score, about a standard deviation's worth per point, either from how far they are
 * from the rest of the league over the two weeks (a z-score) or from how unlikely a streak is. The highest scores win,
 * with one trend per team or player and at most two of a kind, so the page doesn't read as five winning streaks.
 */
export class SeasonTrendsUtils {

  /** The days the trends look back over, the last one included. */
  public static readonly windowDays = 14;

  /** The trends a team's trends tab shows. */
  public static readonly trendsPerTeam = 3;

  /** The trends page's bars for a team trend. */
  private static readonly leagueThresholds: TeamThresholds = {
    minZ: 1.5, minStreak: 4, minPointStreak: 6, minFormChange: 0.25
  };

  /** A team's trends tab's lower bars, so most teams have three. */
  private static readonly teamPageThresholds: TeamThresholds = {
    minZ: 0.75, minStreak: 3, minPointStreak: 5, minFormChange: 0.15
  };

  /** The trends shown for teams, and again for players. */
  public static readonly trendsPerSubject = 5;

  /** The most trends of one kind in a list. */
  public static readonly maxPerType = 2;

  /** The games a trend's strip shows. */
  public static readonly formGames = 10;

  /**
   * The team trends about a count of goals, whose strip is one bar per game of those goals rather than the results:
   * a team scoring a bunch or leaking goals shows how many in each game. Also a league rank in one of these stats.
   */
  private static readonly teamGoalBars: Partial<Record<TrendType, {
    formLabel: string,
    value: (game: TeamGameLine) => number,
    /** What the tooltip adds to the game's score, if the score doesn't already tell it. */
    note?: (game: TeamGameLine) => string
  }>> = {
    "scoring": {formLabel: "Goals for", value: game => game.goalsFor},
    "goals-against": {formLabel: "Goals against", value: game => game.goalsAgainst},
    "power-play": {
      formLabel: "Power play goals",
      value: game => game.powerPlayGoals,
      note: game => SeasonTrendsUtils.count(game.powerPlayGoals, "power play goal")
    }
  };

  /** The lowest score a trend can have and still be shown, while there are enough above it. */
  public static readonly minScore = 1;

  /**
   * A cold trend's lowest score to take the last spot from a hot one, when every trend shown is hot, so a list
   * isn't all good news while something has gone badly wrong somewhere.
   */
  public static readonly minColdScore = 1.5;

  /** The fewest games in the two weeks for a team or player to be compared with the league. */
  private static readonly minRecentGames = 3;

  /** The fewest games before the two weeks for a change from them to count. */
  private static readonly minGamesBefore = 8;

  /** A regulation game's minutes, in seconds: a winning goalie's time past it means overtime. */
  private static readonly regulationSeconds = 3600;

  /** About the standard deviation of a team's points per game (0, 0.5 or 1), for the form swing's z-score. */
  private static readonly pointsPerGameDeviation = 0.45;

  /**
   * About the league's shooting percentage, which a skater's own is pulled toward by priorShots, so a few lucky
   * goals don't make a shooter.
   */
  private static readonly leagueShootingPct = 0.1;

  private static readonly priorShots = 40;

  /**
   * An ordinary skater's points per game, which a scorer's rate is pulled toward by priorGames before his slump is
   * scored.
   */
  private static readonly priorPointsPerGame = 0.45;

  private static readonly priorGames = 10;

  /**
   * Finds a season's trends. The two weeks end on the file's throughDate, or a finished season's last game, and the
   * streaks are the ones still going then.
   *
   * @param history - The season's history file.
   * @param ratedSeason - The same file rated (SeasonHistoryService.rateSeason), for the players' ratings and goals
   * saved above average.
   */
  public static getTrends(history: SeasonHistory, ratedSeason: RatedSeason): SeasonTrends {
    const season = SeasonTrendsUtils.getSeasonLogs(history, ratedSeason);
    if (!season.window) {
      return season.empty;
    }
    return {
      ...season.empty,
      teams: SeasonTrendsUtils.pickTrends(
          SeasonTrendsUtils.getTeamCandidates(season.teamStats, season.window, SeasonTrendsUtils.leagueThresholds)),
      players: SeasonTrendsUtils.pickTrends([
        ...SeasonTrendsUtils.getSkaterTrends(season.skaters, season.window),
        ...SeasonTrendsUtils.getGoalieTrends(season.goalies, season.window)
      ])
    };
  }

  /**
   * Finds one team's trends, for the team page's trends tab: only the team's own, not its players'. The bars are lower
   * than the trends page's (a 3 game streak, half the z-score), so a team that doesn't stand out still shows what does
   * most, and its record over the two weeks is the last resort, when it has no change in form to tell. A team can
   * have fewer than three, and has none without a game in the two weeks.
   *
   * @param history - The season's history file.
   * @param ratedSeason - The same file rated (only the players' trends read it, so it can be null here).
   * @param teamId - The team.
   * @param count - How many trends, 3 by default.
   */
  public static getTeamTrends(history: SeasonHistory, ratedSeason: RatedSeason, teamId: number,
                              count: number = SeasonTrendsUtils.trendsPerTeam): TeamTrends {
    const season = SeasonTrendsUtils.getSeasonLogs(history, ratedSeason, false);
    const {teams, players, ...shell} = season.empty;
    const team = season.teamStats.find(stats => stats.teamId === teamId);
    if (!season.window || !team?.recent.length) {
      return {...shell, teamId, trends: []};
    }
    const compared = season.teamStats.filter(stats => stats.recent.length >= SeasonTrendsUtils.minRecentGames);
    const candidates = [
      ...SeasonTrendsUtils.getTeamCandidates(season.teamStats, season.window, SeasonTrendsUtils.teamPageThresholds)
          .filter(trend => trend.teamId === teamId),
      SeasonTrendsUtils.getRecentFormTrend(team, season.window),
      ...SeasonTrendsUtils.getLeagueRankTrends(team, compared, season.window)
    ];
    // One trend per stat: the record over the two weeks only when its form swing isn't there, a rank only when
    // the stat isn't already a trend
    const picks = candidates.sort((trendA, trendB) => trendB.score - trendA.score)
        .filter((trend, index, sorted) => sorted.findIndex(other => other.statLabel === trend.statLabel) === index)
        .slice(0, count);
    return {...shell, teamId, trends: picks};
  }

  /**
   * A season's logs and two weeks, before any trend is found. Without games, the window is null and the lists are
   * empty.
   *
   * @param withPlayers - Whether to read the players' games too, which only the players' trends need.
   */
  private static getSeasonLogs(history: SeasonHistory, ratedSeason: RatedSeason, withPlayers: boolean = true): {
    empty: SeasonTrends,
    window: TrendWindow,
    teamStats: TeamWindowStats[],
    skaters: PlayerLog<SkaterGameLine>[],
    goalies: PlayerLog<GoalieGameLine>[]
  } {
    const dates = history?.games?.date ?? [];
    const through = history?.throughDate ?? dates.reduce((last, date) => date > last ? date : last, "");
    const empty: SeasonTrends = {
      season: history?.season,
      gameType: history?.gameType,
      from: null,
      through: through || null,
      inProgress: !!history?.throughDate,
      teams: [],
      players: []
    };
    if (!through) {
      return {empty, window: null, teamStats: [], skaters: [], goalies: []};
    }
    const from = dayjs(through).subtract(SeasonTrendsUtils.windowDays - 1, "day").format("YYYY-MM-DD");
    const window: TrendWindow = {from, through, fromLabel: dayjs(from).format("MMM D")};

    const teamLogs = SeasonTrendsUtils.getTeamLogs(history);
    const {skaters, goalies} = withPlayers ? SeasonTrendsUtils.getPlayerLogs(history, ratedSeason, teamLogs)
        : {skaters: [], goalies: []};
    return {
      empty: {...empty, from},
      window,
      teamStats: SeasonTrendsUtils.getTeamStats(teamLogs, window),
      skaters,
      goalies
    };
  }

  /**
   * Picks the trends a list shows from its candidates: the highest scores, one per team or player and at most
   * maxPerType of a kind, leaving out scores under minScore while there are enough above it. When every pick is hot
   * and a cold trend scores minColdScore or more, it takes the last spot.
   *
   * @param candidates - Every candidate trend, in any order.
   */
  public static pickTrends(candidates: SeasonTrend[]): SeasonTrend[] {
    const sorted = [...candidates].sort((trendA, trendB) => trendB.score - trendA.score);
    const subjectKey = (trend: SeasonTrend) => trend.playerId ? "p" + trend.playerId : "t" + trend.teamId;
    const picks: SeasonTrend[] = [];
    const take = (pool: SeasonTrend[]) => {
      for (const trend of pool) {
        if (picks.length >= SeasonTrendsUtils.trendsPerSubject) {
          return;
        }
        const isTaken = picks.some(pick => pick === trend || subjectKey(pick) === subjectKey(trend));
        const typeCount = picks.filter(pick => pick.type === trend.type).length;
        if (!isTaken && typeCount < SeasonTrendsUtils.maxPerType) {
          picks.push(trend);
        }
      }
    };
    take(sorted.filter(trend => trend.score >= SeasonTrendsUtils.minScore));
    take(sorted);

    if (picks.length === SeasonTrendsUtils.trendsPerSubject && picks.every(pick => pick.direction === "up")) {
      const others = picks.slice(0, -1);
      const cold = sorted.find(trend => trend.direction === "down" && trend.score >= SeasonTrendsUtils.minColdScore &&
          !others.some(pick => subjectKey(pick) === subjectKey(trend)) &&
          others.filter(pick => pick.type === trend.type).length < SeasonTrendsUtils.maxPerType);
      if (cold) {
        picks[picks.length - 1] = cold;
      }
    }
    return picks.sort((trendA, trendB) => trendB.score - trendA.score);
  }

  /**
   * Whether each game went past regulation, by its index: the winning team's goalies played more than 60 minutes.
   * The file has no periods, and a winning team doesn't pull its goalie, so its goalies' time is the game's length
   * (65 minutes after a shootout). It matches every one goal game's overtime in 2025-26 (317 games, 24%).
   *
   * @param history - The season's history file.
   */
  public static getOvertimeGames(history: SeasonHistory): boolean[] {
    const games = history.games;
    const winnerSeconds: number[] = games.id.map(() => 0);
    const goalies = history.goalies;
    for (let row = 0; row < goalies.player.length; row++) {
      const game = goalies.game[row];
      const isHome = goalies.home[row] === 1;
      const homeWon = games.homeScore[game] > games.awayScore[game];
      if (isHome === homeWon) {
        winnerSeconds[game] += goalies.timeOnIce[row];
      }
    }
    return winnerSeconds.map(seconds => seconds > SeasonTrendsUtils.regulationSeconds);
  }

  /**
   * Every team's games, oldest first, by team ID.
   */
  private static getTeamLogs(history: SeasonHistory): Map<number, TeamGameLine[]> {
    const games = history.games;
    const overtime = SeasonTrendsUtils.getOvertimeGames(history);
    // The skaters' sums, by game index and side (1 home, 0 away)
    const sums = new Map<string, {corsiFor: number, corsiAgainst: number, powerPlayGoals: number}>();
    const skaters = history.skaters;
    for (let row = 0; row < skaters.player.length; row++) {
      const key = skaters.game[row] + "-" + skaters.home[row];
      const sum = sums.get(key) ?? {corsiFor: 0, corsiAgainst: 0, powerPlayGoals: 0};
      sum.corsiFor += skaters.satFor?.[row] ?? 0;
      sum.corsiAgainst += skaters.satAgainst?.[row] ?? 0;
      sum.powerPlayGoals += skaters.ppGoals[row];
      sums.set(key, sum);
    }

    const logs = new Map<number, TeamGameLine[]>();
    games.id.forEach((gameId, index) => {
      for (const isHome of [true, false]) {
        const teamId = isHome ? games.homeTeamId[index] : games.awayTeamId[index];
        const goalsFor = isHome ? games.homeScore[index] : games.awayScore[index];
        const goalsAgainst = isHome ? games.awayScore[index] : games.homeScore[index];
        const sum = sums.get(index + "-" + (isHome ? 1 : 0));
        const line: TeamGameLine = {
          gameId,
          date: games.date[index],
          teamId,
          opponentId: isHome ? games.awayTeamId[index] : games.homeTeamId[index],
          isHome,
          goalsFor,
          goalsAgainst,
          result: goalsFor > goalsAgainst ? "W" : overtime[index] ? "OT" : "L",
          corsiFor: sum?.corsiFor ?? 0,
          corsiAgainst: sum?.corsiAgainst ?? 0,
          powerPlayGoals: sum?.powerPlayGoals ?? 0
        };
        logs.set(teamId, [...(logs.get(teamId) ?? []), line]);
      }
    });
    logs.forEach(lines => lines.sort(SeasonTrendsUtils.byDate));
    return logs;
  }

  /**
   * Every skater's and goalie's games, oldest first, with their HokMob ratings. Goalies who faced no shots aren't
   * rated (SeasonHistoryService.rateSeason), so those games are left out.
   */
  private static getPlayerLogs(history: SeasonHistory, ratedSeason: RatedSeason,
                               teamLogs: Map<number, TeamGameLine[]>):
      {skaters: PlayerLog<SkaterGameLine>[], goalies: PlayerLog<GoalieGameLine>[]} {
    const games = history.games;
    const players = history.players;
    const ratedGames = new Map((ratedSeason?.ratedGames ?? [])
        .map(game => [game.player.id + "-" + game.game.id, game]));
    const results = new Map<string, GameResult>();
    teamLogs.forEach(lines => lines.forEach(line => results.set(line.gameId + "-" + line.teamId, line.result)));

    const baseLine = (rows: {player: number[], game: number[], home: number[]}, row: number) => {
      const game = rows.game[row];
      const isHome = rows.home[row] === 1;
      const playerId = players.id[rows.player[row]];
      const gameId = games.id[game];
      return {
        gameId,
        date: games.date[game],
        teamId: isHome ? games.homeTeamId[game] : games.awayTeamId[game],
        opponentId: isHome ? games.awayTeamId[game] : games.homeTeamId[game],
        isHome,
        rated: ratedGames.get(playerId + "-" + gameId)
      };
    };
    const addLine = <T extends PlayerGameLine>(logs: Map<number, PlayerLog<T>>, playerIndex: number, line: T) => {
      let log = logs.get(playerIndex);
      if (!log) {
        log = {playerId: players.id[playerIndex], name: players.name[playerIndex],
          position: players.position[playerIndex], games: []};
        logs.set(playerIndex, log);
      }
      log.games.push(line);
    };

    const skaterLogs = new Map<number, PlayerLog<SkaterGameLine>>();
    const skaters = history.skaters;
    for (let row = 0; row < skaters.player.length; row++) {
      const {rated, ...line} = baseLine(skaters, row);
      addLine(skaterLogs, skaters.player[row], {
        ...line,
        rating: rated?.rating,
        goals: skaters.goals[row],
        assists: skaters.assists[row],
        points: skaters.goals[row] + skaters.assists[row],
        shots: skaters.shots[row],
        timeOnIce: skaters.timeOnIcePerGame[row]
      });
    }

    const goalieLogs = new Map<number, PlayerLog<GoalieGameLine>>();
    const goalies = history.goalies;
    for (let row = 0; row < goalies.player.length; row++) {
      const {rated, ...line} = baseLine(goalies, row);
      if (!rated) {
        continue;
      }
      addLine(goalieLogs, goalies.player[row], {
        ...line,
        rating: rated.rating,
        saves: goalies.evSaves[row] + goalies.ppSaves[row] + goalies.shSaves[row],
        shotsAgainst: goalies.evShotsAgainst[row] + goalies.ppShotsAgainst[row] + goalies.shShotsAgainst[row],
        goalsSavedAboveAverage: rated.goalsSavedAboveAverage ?? 0,
        result: results.get(line.gameId + "-" + line.teamId)
      });
    }

    const sortLogs = <T extends PlayerGameLine>(logs: Map<number, PlayerLog<T>>) => {
      const list = Array.from(logs.values());
      list.forEach(log => log.games.sort(SeasonTrendsUtils.byDate));
      return list;
    };
    return {skaters: sortLogs(skaterLogs), goalies: sortLogs(goalieLogs)};
  }

  // Team trends

  /**
   * Every team's candidate trends: its streak still going, its record against the one before the two weeks, and
   * where its goals, power play goals and 5v5 shot share over the two weeks stand in the league.
   */
  private static getTeamCandidates(stats: TeamWindowStats[], window: TrendWindow,
                                   thresholds: TeamThresholds): SeasonTrend[] {
    const compared = stats.filter(team => team.recent.length >= SeasonTrendsUtils.minRecentGames);

    const trends: SeasonTrend[] = [];
    for (const team of stats) {
      trends.push(...[
        SeasonTrendsUtils.getWinStreakTrend(team, thresholds),
        SeasonTrendsUtils.getWinlessStreakTrend(team, thresholds),
        SeasonTrendsUtils.getTeamPointStreakTrend(team, thresholds),
        SeasonTrendsUtils.getFormSwingTrend(team, window, thresholds)
      ].filter(trend => trend));
    }
    const minZ = thresholds.minZ;
    trends.push(
        ...SeasonTrendsUtils.getTeamLeagueTrends(compared, window, "goal-differential",
            team => team.goalDifferentialPerGame, 0.9, minZ),
        ...SeasonTrendsUtils.getTeamLeagueTrends(compared, window, "scoring", team => team.goalsForPerGame, 0.8,
            minZ),
        ...SeasonTrendsUtils.getTeamLeagueTrends(compared, window, "goals-against",
            team => -team.goalsAgainstPerGame, 0.8, minZ),
        ...SeasonTrendsUtils.getTeamLeagueTrends(compared, window, "power-play",
            team => team.powerPlayGoalsPerGame, 0.7, minZ),
        ...SeasonTrendsUtils.getPossessionTrends(compared, window, minZ)
    );
    return trends;
  }

  /** Every team's games in the two weeks and before them, with its per game numbers over the two weeks. */
  private static getTeamStats(teamLogs: Map<number, TeamGameLine[]>, window: TrendWindow): TeamWindowStats[] {
    return Array.from(teamLogs.entries()).map(([teamId, games]) => {
      const recent = games.filter(game => game.date >= window.from);
      const before = games.filter(game => game.date < window.from);
      const perGame = (lines: TeamGameLine[], value: (line: TeamGameLine) => number) =>
          lines.length ? SeasonTrendsUtils.sum(lines, value) / lines.length : 0;
      return {
        teamId,
        games,
        recent,
        before,
        goalsForPerGame: perGame(recent, line => line.goalsFor),
        goalsAgainstPerGame: perGame(recent, line => line.goalsAgainst),
        goalDifferentialPerGame: perGame(recent, line => line.goalsFor - line.goalsAgainst),
        powerPlayGoalsPerGame: perGame(recent, line => line.powerPlayGoals),
        corsiPct: SeasonTrendsUtils.getCorsiPct(recent),
        corsiPctBefore: SeasonTrendsUtils.getCorsiPct(before)
      };
    });
  }

  private static getWinStreakTrend(team: TeamWindowStats, thresholds: TeamThresholds): SeasonTrend {
    const length = SeasonTrendsUtils.getStreak(team.games, game => game.result === "W");
    if (length < thresholds.minStreak) {
      return null;
    }
    const streak = team.games.slice(-length);
    const goalsFor = SeasonTrendsUtils.sum(streak, game => game.goalsFor);
    const goalsAgainst = SeasonTrendsUtils.sum(streak, game => game.goalsAgainst);
    return SeasonTrendsUtils.teamTrend(team, "win-streak", "up", 0.7 * (length - 2), {
      stat: String(length),
      statLabel: "straight wins",
      headline: "The " + SeasonTrendsUtils.teamName(team) + " have won " + length + " straight",
      detail: "Outscoring opponents " + goalsFor + "-" + goalsAgainst + " in the run, and " +
          SeasonTrendsUtils.getRecord(team.games) + " on the season."
    }, length);
  }

  private static getWinlessStreakTrend(team: TeamWindowStats, thresholds: TeamThresholds): SeasonTrend {
    const length = SeasonTrendsUtils.getStreak(team.games, game => game.result !== "W");
    if (length < thresholds.minStreak) {
      return null;
    }
    const streak = team.games.slice(-length);
    const goalsFor = SeasonTrendsUtils.sum(streak, game => game.goalsFor);
    const goalsAgainst = SeasonTrendsUtils.sum(streak, game => game.goalsAgainst);
    return SeasonTrendsUtils.teamTrend(team, "winless-streak", "down", 0.7 * (length - 2), {
      stat: String(length),
      statLabel: "games without a win",
      headline: "The " + SeasonTrendsUtils.teamName(team) + " are winless in " + length,
      detail: SeasonTrendsUtils.getRecord(streak) + " since " + SeasonTrendsUtils.formatDate(streak[0].date) +
          ", outscored " + goalsAgainst + "-" + goalsFor + "."
    }, length);
  }

  /** A run of games with a point that isn't mostly wins, which the win streak already tells. */
  private static getTeamPointStreakTrend(team: TeamWindowStats, thresholds: TeamThresholds): SeasonTrend {
    const length = SeasonTrendsUtils.getStreak(team.games, game => game.result !== "L");
    const streak = team.games.slice(-length);
    // It tells more than the win streak only when it runs at least two games past it
    const winStreak = SeasonTrendsUtils.getStreak(team.games, game => game.result === "W");
    if (length < thresholds.minPointStreak || length < winStreak + 2) {
      return null;
    }
    const goalsFor = SeasonTrendsUtils.sum(streak, game => game.goalsFor);
    const goalsAgainst = SeasonTrendsUtils.sum(streak, game => game.goalsAgainst);
    return SeasonTrendsUtils.teamTrend(team, "team-point-streak", "up", 0.55 * (length - 3), {
      stat: String(length),
      statLabel: "game point streak",
      headline: "The " + SeasonTrendsUtils.teamName(team) + " keep banking points",
      detail: SeasonTrendsUtils.getRecord(streak) + " since " + SeasonTrendsUtils.formatDate(streak[0].date) +
          ", outscoring opponents " + goalsFor + "-" + goalsAgainst + "."
    }, length);
  }

  /** A record over the two weeks far from the one before them. */
  private static getFormSwingTrend(team: TeamWindowStats, window: TrendWindow,
                                   thresholds: TeamThresholds): SeasonTrend {
    if (team.recent.length < 5 || team.before.length < SeasonTrendsUtils.minGamesBefore) {
      return null;
    }
    const recentPct = SeasonTrendsUtils.getPointsPct(team.recent);
    const beforePct = SeasonTrendsUtils.getPointsPct(team.before);
    const change = recentPct - beforePct;
    if (Math.abs(change) < thresholds.minFormChange) {
      return null;
    }
    const z = change / (SeasonTrendsUtils.pointsPerGameDeviation / Math.sqrt(team.recent.length));
    const isUp = change > 0;
    if (isUp ? recentPct <= 0.5 : recentPct >= 0.5) {
      return null;
    }
    const name = SeasonTrendsUtils.teamName(team);
    return SeasonTrendsUtils.teamTrend(team, "form-swing", isUp ? "up" : "down", 0.9 * Math.abs(z), {
      stat: SeasonTrendsUtils.getRecord(team.recent),
      statLabel: "last two weeks",
      headline: isUp ? "The " + name + " have turned it around" : "The " + name + " are sliding",
      detail: "A " + SeasonTrendsUtils.formatShare(recentPct) + " points percentage since " + window.fromLabel +
          ", after a " + SeasonTrendsUtils.getRecord(team.before) + " start (" +
          SeasonTrendsUtils.formatShare(beforePct) + ")."
    });
  }

  /**
   * A team's record over the two weeks, for its trends tab when nothing else fills it, scored below every other
   * trend. It's hot from a .600 points percentage, cold to .400 and steady between, when it's also scored below a
   * league rank that stands out, which says more than a middling record.
   */
  private static getRecentFormTrend(team: TeamWindowStats, window: TrendWindow): SeasonTrend {
    const pointsPct = SeasonTrendsUtils.getPointsPct(team.recent);
    const goalsFor = SeasonTrendsUtils.sum(team.recent, game => game.goalsFor);
    const goalsAgainst = SeasonTrendsUtils.sum(team.recent, game => game.goalsAgainst);
    const name = SeasonTrendsUtils.teamName(team);
    const headline = pointsPct >= 0.6 ? " are winning" : pointsPct >= 0.5 ? " are holding steady"
        : pointsPct >= 0.4 ? " are treading water" : " are struggling";
    const direction: TrendDirection = pointsPct >= 0.6 ? "up" : pointsPct <= 0.4 ? "down" : "steady";
    return SeasonTrendsUtils.teamTrend(team, "recent-form", direction, direction === "steady" ? 0.18 : 0.3, {
      stat: SeasonTrendsUtils.getRecord(team.recent),
      statLabel: "last two weeks",
      headline: "The " + name + headline,
      detail: (goalsFor > goalsAgainst ? "Outscoring opponents " + goalsFor + "-" + goalsAgainst
          : goalsFor < goalsAgainst ? "Outscored " + goalsAgainst + "-" + goalsFor
          : "Even with opponents at " + goalsFor + "-" + goalsAgainst) + " in " + team.recent.length + " games since " +
          window.fromLabel + ", and " + SeasonTrendsUtils.getRecord(team.games) + " on the season."
    });
  }

  /**
   * Where a team ranks in the league over the two weeks in each stat the league trends compare, for its trends tab
   * when its real trends don't fill it: "The Kraken rank 5th in scoring". Scored below its record, by how far it is
   * from the league. Its 5v5 shot share is ranked as it is, not by its change.
   *
   * @param team - The team, with a game in the two weeks.
   * @param teams - The teams with enough games in the two weeks to compare.
   * @param window - The two weeks.
   */
  private static getLeagueRankTrends(team: TeamWindowStats, teams: TeamWindowStats[],
                                     window: TrendWindow): SeasonTrend[] {
    if (!teams.includes(team)) {
      return [];
    }
    const stats: {type: TrendType, name: string, value: (stats: TeamWindowStats) => number}[] = [
      {type: "goal-differential", name: "goal differential", value: stats => stats.goalDifferentialPerGame},
      {type: "scoring", name: "scoring", value: stats => stats.goalsForPerGame},
      {type: "goals-against", name: "goals against", value: stats => -stats.goalsAgainstPerGame},
      {type: "power-play", name: "power play goals", value: stats => stats.powerPlayGoalsPerGame},
      {type: "possession", name: "5v5 shot share", value: stats => stats.corsiPct ?? 0.5}
    ];
    const name = SeasonTrendsUtils.teamName(team);
    return stats.map(stat => {
      const values = teams.map(stat.value);
      const z = SeasonTrendsUtils.getZScores(values)[teams.indexOf(team)];
      // Ties share the better rank
      const rank = values.filter(value => value > stat.value(team)).length + 1;
      const isUp = rank <= teams.length / 2;
      const leagueRank = SeasonTrendsUtils.getRankText(isUp ? rank : teams.length + 1 - rank,
          isUp ? "best" : "worst");
      // Hot in the league's top quarter, cold in its bottom quarter, steady in between
      const quarter = Math.max(1, teams.length / 4);
      const direction: TrendDirection = rank <= quarter ? "up" : rank > teams.length - quarter ? "down" : "steady";
      const text = stat.type === "possession" ? {
        stat: SeasonTrendsUtils.formatPct(team.corsiPct ?? 0.5, 1) + "%",
        statLabel: "5v5 shot attempt share",
        detail: "A " + SeasonTrendsUtils.formatPct(team.corsiPct ?? 0.5, 1) + "% share of the 5v5 shot attempts " +
            "(Corsi) in " + team.recent.length + " games since " + window.fromLabel + ", " + leagueRank + "."
      } : SeasonTrendsUtils.getTeamLeagueText(team, stat.type, isUp, leagueRank, window);
      return SeasonTrendsUtils.teamTrend(team, "league-rank", direction,
          Math.min(0.29, 0.05 + 0.15 * Math.abs(z)), {
            ...text,
            headline: "The " + name + " rank " + SeasonTrendsUtils.getOrdinal(rank) + " in " + stat.name
          }, undefined, stat.type);
    });
  }

  /**
   * The teams furthest from the league over the two weeks in one stat, best and worst, with their z-score times the
   * kind's weight as the score.
   *
   * @param teams - The teams with enough games in the two weeks.
   * @param window - The two weeks.
   * @param type - The kind of trend.
   * @param value - The stat, higher being better.
   * @param weight - How much the kind counts against the others.
   * @param minZ - The least z-score, either way.
   */
  private static getTeamLeagueTrends(teams: TeamWindowStats[], window: TrendWindow, type: TrendType,
                                     value: (team: TeamWindowStats) => number, weight: number,
                                     minZ: number): SeasonTrend[] {
    const zScores = SeasonTrendsUtils.getZScores(teams.map(value));
    const ranked = [...teams].sort((teamA, teamB) => value(teamB) - value(teamA));
    return teams.map((team, index) => {
      const z = zScores[index];
      if (Math.abs(z) < minZ) {
        return null;
      }
      const isUp = z > 0;
      const rank = isUp ? ranked.indexOf(team) + 1 : teams.length - ranked.indexOf(team);
      const leagueRank = SeasonTrendsUtils.getRankText(rank, isUp ? "best" : "worst");
      return SeasonTrendsUtils.teamTrend(team, type, isUp ? "up" : "down", weight * Math.abs(z),
          SeasonTrendsUtils.getTeamLeagueText(team, type, isUp, leagueRank, window));
    }).filter(trend => trend);
  }

  /** The stat, headline and detail of a team's league trend. */
  private static getTeamLeagueText(team: TeamWindowStats, type: TrendType, isUp: boolean, leagueRank: string,
                                   window: TrendWindow): TrendText {
    const name = SeasonTrendsUtils.teamName(team);
    const games = team.recent.length;
    const goalsFor = SeasonTrendsUtils.sum(team.recent, game => game.goalsFor);
    const goalsAgainst = SeasonTrendsUtils.sum(team.recent, game => game.goalsAgainst);
    const span = " in " + games + " games since " + window.fromLabel;
    const beforePerGame = (value: (line: TeamGameLine) => number) => {
      if (!team.before.length) {
        return "";
      }
      const before = SeasonTrendsUtils.sum(team.before, value) / team.before.length;
      const recent = SeasonTrendsUtils.sum(team.recent, value) / team.recent.length;
      return ", " + (recent >= before ? "up" : "down") + " from " + before.toFixed(1) + " a game before";
    };
    switch (type) {
      case "goal-differential":
        return {
          stat: SeasonTrendsUtils.formatSigned(goalsFor - goalsAgainst, 0),
          statLabel: "goal differential",
          headline: isUp ? "The " + name + " are outscoring everyone"
              : "The " + name + " are getting outscored",
          detail: SeasonTrendsUtils.getRecord(team.recent) + span + ", " + leagueRank +
              " over that span."
        };
      case "scoring":
        return {
          stat: team.goalsForPerGame.toFixed(1),
          statLabel: "goals per game",
          headline: isUp ? "The " + SeasonTrendsUtils.possessive(name) + " offense is surging"
              : "The " + SeasonTrendsUtils.possessive(name) + " offense has stalled",
          detail: goalsFor + " goals" + span + beforePerGame(game => game.goalsFor) + ", " + leagueRank + "."
        };
      case "goals-against":
        return {
          stat: team.goalsAgainstPerGame.toFixed(1),
          statLabel: "goals against per game",
          headline: isUp ? "The " + name + " have tightened up" : "The " + name + " are leaking goals",
          detail: goalsAgainst + " goals allowed" + span + beforePerGame(game => game.goalsAgainst) + ", " +
              leagueRank + "."
        };
      case "power-play": {
        const powerPlayGoals = SeasonTrendsUtils.sum(team.recent, game => game.powerPlayGoals);
        return {
          stat: String(powerPlayGoals),
          statLabel: "power play goals",
          headline: isUp ? "The " + SeasonTrendsUtils.possessive(name) + " power play is on fire"
              : "The " + SeasonTrendsUtils.possessive(name) + " power play has cooled",
          detail: powerPlayGoals + " power play " + (powerPlayGoals === 1 ? "goal" : "goals") + span + ", " +
              leagueRank + "."
        };
      }
      default:
        return null;
    }
  }

  /** The teams whose 5v5 shot share over the two weeks moved the furthest from the one before. */
  private static getPossessionTrends(teams: TeamWindowStats[], window: TrendWindow, minZ: number): SeasonTrend[] {
    const eligible = teams.filter(team => team.before.length >= SeasonTrendsUtils.minGamesBefore &&
        team.corsiPct !== null && team.corsiPctBefore !== null);
    const changes = eligible.map(team => team.corsiPct - team.corsiPctBefore);
    const zScores = SeasonTrendsUtils.getZScores(changes);
    return eligible.map((team, index) => {
      const z = zScores[index];
      const isUp = z > 0;
      if (Math.abs(z) < minZ || Math.abs(changes[index]) < 0.04 ||
          (isUp ? team.corsiPct < 0.52 : team.corsiPct > 0.48)) {
        return null;
      }
      const name = SeasonTrendsUtils.teamName(team);
      return SeasonTrendsUtils.teamTrend(team, "possession", isUp ? "up" : "down", 0.75 * Math.abs(z), {
        stat: SeasonTrendsUtils.formatPct(team.corsiPct, 1) + "%",
        statLabel: "5v5 shot attempt share",
        headline: isUp ? "The " + name + " are controlling play" : "The " + name + " are getting outshot",
        detail: (isUp ? "Up" : "Down") + " from " + SeasonTrendsUtils.formatPct(team.corsiPctBefore, 1) +
            "% of the 5v5 shot attempts (Corsi) before " + window.fromLabel + ", over " + team.recent.length +
            " games."
      });
    }).filter(trend => trend);
  }

  /**
   * A team trend, with its last games as the strip: their results, or for a trend about a count of goals
   * (`teamGoalBars`), one bar per game of those goals.
   *
   * @param streakLength - For a streak, its games, which the strip highlights; otherwise the two weeks' games are.
   * @param stat - The stat the strip draws, when it isn't the trend's own type: a league rank's.
   */
  private static teamTrend(team: TeamWindowStats, type: TrendType, direction: TrendDirection, score: number,
                           text: TrendText,
                           streakLength?: number, stat: TrendType = type): SeasonTrend {
    const games = team.games.slice(-SeasonTrendsUtils.formGames);
    const recentIds = new Set((streakLength ? team.games.slice(-streakLength) : team.recent).map(game => game.gameId));
    const goalBars = SeasonTrendsUtils.teamGoalBars[stat];
    return {
      type,
      subject: "team",
      direction,
      teamId: team.teamId,
      name: NhlTeamUtils.getTeam(team.teamId)?.name,
      score,
      ...text,
      formKind: goalBars ? "bars" : "results",
      formLabel: goalBars?.formLabel ?? "Results",
      form: games.map(game => {
        const score = game.result + " " + game.goalsFor + "-" + game.goalsAgainst;
        const value = goalBars ? goalBars.value(game) : game.goalsFor - game.goalsAgainst;
        return {
          gameId: game.gameId,
          date: game.date,
          opponentId: game.opponentId,
          isHome: game.isHome,
          label: goalBars ? String(value) : game.result,
          value,
          note: goalBars?.note ? score + ", " + goalBars.note(game) : score,
          inTrend: recentIds.has(game.gameId)
        };
      })
    };
  }

  // Skater trends

  /**
   * Every skater's candidate trends: his streaks still going, his points and goals over the two weeks against the
   * league's and his own before them, his ice time, and the best average rating at each position.
   */
  private static getSkaterTrends(skaters: PlayerLog<SkaterGameLine>[], window: TrendWindow): SeasonTrend[] {
    // Only skaters still playing: a streak or slump of a player out hurt isn't news
    const active = skaters.filter(log => log.games[log.games.length - 1].date >= window.from);
    const recentGames = (log: PlayerLog<SkaterGameLine>) => log.games.filter(game => game.date >= window.from);
    const compared = active.filter(log => recentGames(log).length >= SeasonTrendsUtils.minRecentGames);

    const trends: SeasonTrend[] = [];
    for (const log of active) {
      trends.push(...[
        SeasonTrendsUtils.getPointStreakTrend(log),
        SeasonTrendsUtils.getGoalStreakTrend(log),
        SeasonTrendsUtils.getScoringSlumpTrend(log),
        SeasonTrendsUtils.getBreakoutTrend(log, recentGames(log), window),
        SeasonTrendsUtils.getShootingSlumpTrend(log, recentGames(log), window),
        SeasonTrendsUtils.getIceTimeTrend(log, recentGames(log), window)
      ].filter(trend => trend));
    }
    trends.push(
        ...SeasonTrendsUtils.getSurgeTrends(compared, recentGames, window, "point-surge"),
        ...SeasonTrendsUtils.getSurgeTrends(compared, recentGames, window, "goal-surge"),
        ...SeasonTrendsUtils.getRatingTrends(compared, recentGames, window)
    );
    return trends;
  }

  private static getPointStreakTrend(log: PlayerLog<SkaterGameLine>): SeasonTrend {
    const length = SeasonTrendsUtils.getStreak(log.games, game => game.points > 0);
    if (length < 5) {
      return null;
    }
    const streak = log.games.slice(-length);
    const goals = SeasonTrendsUtils.sum(streak, game => game.goals);
    const assists = SeasonTrendsUtils.sum(streak, game => game.assists);
    return SeasonTrendsUtils.skaterTrend(log, "point-streak", "up", 0.45 * (length - 2), {
      stat: String(length),
      statLabel: "game point streak",
      headline: SeasonTrendsUtils.lastName(log.name) + " has a point in " + length + " straight",
      detail: SeasonTrendsUtils.count(goals, "goal") + " and " + SeasonTrendsUtils.count(assists, "assist") +
          " in the run, and " + SeasonTrendsUtils.count(SeasonTrendsUtils.sum(log.games, game => game.points),
              "point") + " in " + log.games.length + " games this season."
    }, "points", length);
  }

  private static getGoalStreakTrend(log: PlayerLog<SkaterGameLine>): SeasonTrend {
    const length = SeasonTrendsUtils.getStreak(log.games, game => game.goals > 0);
    if (length < 3) {
      return null;
    }
    const streak = log.games.slice(-length);
    const goals = SeasonTrendsUtils.sum(streak, game => game.goals);
    const before = log.games.slice(0, -length);
    return SeasonTrendsUtils.skaterTrend(log, "goal-streak", "up", 0.9 * (length - 1.5), {
      stat: String(length),
      statLabel: "straight games with a goal",
      headline: SeasonTrendsUtils.lastName(log.name) + " has scored in " + length + " straight",
      detail: SeasonTrendsUtils.count(goals, "goal") + " in the run, " + (before.length
          ? "after " + SeasonTrendsUtils.count(SeasonTrendsUtils.sum(before, game => game.goals), "goal") + " in " +
          SeasonTrendsUtils.count(before.length, "game") + " before it."
          : "a goal in every game this season.")
    }, "goals", length);
  }

  /** A scorer gone without a point for a run of games, scored by the points he'd have been expected to get. */
  private static getScoringSlumpTrend(log: PlayerLog<SkaterGameLine>): SeasonTrend {
    const length = SeasonTrendsUtils.getStreak(log.games, game => game.points === 0);
    const before = log.games.slice(0, -length);
    if (length < 4 || before.length < SeasonTrendsUtils.minGamesBefore) {
      return null;
    }
    const pointsBefore = SeasonTrendsUtils.sum(before, game => game.points);
    // Pulled toward an ordinary rate, so a hot first 8 games doesn't make a scorer
    const pointsPerGame = (pointsBefore + SeasonTrendsUtils.priorPointsPerGame * SeasonTrendsUtils.priorGames) /
        (before.length + SeasonTrendsUtils.priorGames);
    if (pointsPerGame < 0.7) {
      return null;
    }
    return SeasonTrendsUtils.skaterTrend(log, "scoring-slump", "down", 0.55 * pointsPerGame * length, {
      stat: String(length),
      statLabel: "games without a point",
      headline: SeasonTrendsUtils.lastName(log.name) + " is in a scoring slump",
      detail: "No points in " + length + " games, after " + SeasonTrendsUtils.count(pointsBefore, "point") +
          " in the first " + before.length + " games of the season."
    }, "points", length);
  }

  /**
   * A player scoring well above his own rate before the two weeks, without being a scorer already (those are the
   * point surge's). Scored by how far his points are from the ones his old rate expected, as a Poisson z-score.
   */
  private static getBreakoutTrend(log: PlayerLog<SkaterGameLine>, recent: SkaterGameLine[],
                                  window: TrendWindow): SeasonTrend {
    const before = log.games.filter(game => game.date < window.from);
    if (recent.length < SeasonTrendsUtils.minRecentGames || before.length < SeasonTrendsUtils.minGamesBefore) {
      return null;
    }
    const points = SeasonTrendsUtils.sum(recent, game => game.points);
    const pointsBefore = SeasonTrendsUtils.sum(before, game => game.points);
    const rateBefore = pointsBefore / before.length;
    if (points < 6 || rateBefore >= 0.7) {
      return null;
    }
    const expected = Math.max(rateBefore, 0.15) * recent.length;
    const z = (points - expected) / Math.sqrt(expected);
    return SeasonTrendsUtils.skaterTrend(log, "breakout", "up", 0.5 * z, {
      stat: String(points),
      statLabel: "points in two weeks",
      headline: SeasonTrendsUtils.lastName(log.name) + " is breaking out",
      detail: SeasonTrendsUtils.count(points, "point") + " in " + recent.length + " games since " + window.fromLabel +
          ", after " + pointsBefore + " in the first " + before.length + " games."
    }, "points", undefined, window);
  }

  /**
   * Lots of shots and no goals over the two weeks, scored by how unlikely that is at his shooting percentage before
   * them (the league's, without 20 shots).
   */
  private static getShootingSlumpTrend(log: PlayerLog<SkaterGameLine>, recent: SkaterGameLine[],
                                       window: TrendWindow): SeasonTrend {
    const shots = SeasonTrendsUtils.sum(recent, game => game.shots);
    if (shots < 15 || recent.some(game => game.goals > 0)) {
      return null;
    }
    const before = log.games.filter(game => game.date < window.from);
    const shotsBefore = SeasonTrendsUtils.sum(before, game => game.shots);
    const goalsBefore = SeasonTrendsUtils.sum(before, game => game.goals);
    const shootingPct = (goalsBefore + SeasonTrendsUtils.leagueShootingPct * SeasonTrendsUtils.priorShots) /
        (shotsBefore + SeasonTrendsUtils.priorShots);
    // How unlikely no goals on that many shots is, in nats
    const surprise = -shots * Math.log(1 - shootingPct);
    return SeasonTrendsUtils.skaterTrend(log, "shooting-slump", "down", 0.5 * surprise, {
      stat: String(shots),
      statLabel: "shots without a goal",
      headline: SeasonTrendsUtils.lastName(log.name) + " can't buy a goal",
      detail: "No goals on " + shots + " shots in " + recent.length + " games since " + window.fromLabel +
          (shotsBefore >= 20 ? ", after scoring on " + SeasonTrendsUtils.formatPct(goalsBefore / shotsBefore) +
              "% of shots before." : ".")
    }, "shots", undefined, window);
  }

  /** A big jump or drop in ice time a game, a role changing. Capped, since it's a minor trend on its own. */
  private static getIceTimeTrend(log: PlayerLog<SkaterGameLine>, recent: SkaterGameLine[],
                                 window: TrendWindow): SeasonTrend {
    const before = log.games.filter(game => game.date < window.from);
    if (recent.length < 4 || before.length < 6) {
      return null;
    }
    const perGame = (games: SkaterGameLine[]) => SeasonTrendsUtils.sum(games, game => game.timeOnIce) / games.length;
    const change = (perGame(recent) - perGame(before)) / 60;
    if (Math.abs(change) < 3) {
      return null;
    }
    const isUp = change > 0;
    const points = SeasonTrendsUtils.sum(recent, game => game.points);
    return SeasonTrendsUtils.skaterTrend(log, "ice-time", isUp ? "up" : "down",
        Math.min(2, 0.5 * (Math.abs(change) - 2)), {
          stat: StatsUtils.formatSeconds(Math.round(perGame(recent))),
          statLabel: "ice time per game",
          headline: SeasonTrendsUtils.lastName(log.name) + " is getting " + (isUp ? "more" : "less") +
              " ice time",
          detail: (isUp ? "Up" : "Down") + " from " + StatsUtils.formatSeconds(Math.round(perGame(before))) +
              " a game before " + window.fromLabel + ", with " + SeasonTrendsUtils.count(points, "point") + " in " +
              recent.length + " games since."
        }, "timeOnIce", undefined, window);
  }

  /**
   * The skaters with the most points (or goals) over the two weeks, by their z-score against every skater with
   * enough games.
   */
  private static getSurgeTrends(skaters: PlayerLog<SkaterGameLine>[],
                                recentGames: (log: PlayerLog<SkaterGameLine>) => SkaterGameLine[],
                                window: TrendWindow, type: "point-surge" | "goal-surge"): SeasonTrend[] {
    const isPoints = type === "point-surge";
    const totals = skaters.map(log => SeasonTrendsUtils.sum(recentGames(log),
        game => isPoints ? game.points : game.goals));
    const zScores = SeasonTrendsUtils.getZScores(totals);
    const sortedTotals = [...totals].sort((totalA, totalB) => totalB - totalA);
    return skaters.map((log, index) => {
      const z = zScores[index];
      if (z < 3) {
        return null;
      }
      const recent = recentGames(log);
      const total = totals[index];
      const rank = sortedTotals.indexOf(total) + 1;
      const isTied = sortedTotals.filter(value => value === total).length > 1;
      const leagueRank = rank === 1 ? (isTied ? "tied for the most" : "the most") + " in the NHL"
          : SeasonTrendsUtils.getRankText(rank, "most");
      const goals = SeasonTrendsUtils.sum(recent, game => game.goals);
      const shots = SeasonTrendsUtils.sum(recent, game => game.shots);
      const assists = SeasonTrendsUtils.sum(recent, game => game.assists);
      return SeasonTrendsUtils.skaterTrend(log, type, "up", 0.55 * z, isPoints ? {
        stat: String(total),
        statLabel: "points in two weeks",
        // Told apart from another point surge by how the points came, so two cards don't read the same
        headline: SeasonTrendsUtils.lastName(log.name) +
            (assists >= 3 * Math.max(goals, 1) ? " is racking up assists" : " is piling up points"),
        detail: SeasonTrendsUtils.count(goals, "goal") + " and " + SeasonTrendsUtils.count(assists, "assist") +
            " in " + recent.length + " games since " + window.fromLabel + ", " + leagueRank + "."
      } : {
        stat: String(total),
        statLabel: "goals in two weeks",
        headline: SeasonTrendsUtils.lastName(log.name) + " is filling the net",
        detail: SeasonTrendsUtils.count(goals, "goal") + " on " + shots + " shots in " + recent.length +
            " games since " + window.fromLabel + ", " + leagueRank + "."
      }, isPoints ? "points" : "goals", undefined, window);
    }).filter(trend => trend);
  }

  /**
   * The forward and the defenseman with the best average HokMob rating over the two weeks (4 games or more), when
   * it stands out from the others at their position.
   */
  private static getRatingTrends(skaters: PlayerLog<SkaterGameLine>[],
                                 recentGames: (log: PlayerLog<SkaterGameLine>) => SkaterGameLine[],
                                 window: TrendWindow): SeasonTrend[] {
    const trends: SeasonTrend[] = [];
    for (const group of ["F", "D"]) {
      const players = skaters.filter(log => PlayerPercentileUtils.getPositionGroup(log.position) === group &&
          recentGames(log).length >= 4 && recentGames(log).every(game => game.rating !== undefined));
      const averages = players.map(log => SeasonTrendsUtils.sum(recentGames(log), game => game.rating) /
          recentGames(log).length);
      const zScores = SeasonTrendsUtils.getZScores(averages);
      const best = averages.indexOf(Math.max(...averages));
      if (best < 0 || zScores[best] < 2.5) {
        continue;
      }
      const log = players[best];
      const recent = recentGames(log);
      const average = StatsUtils.roundRating(averages[best]);
      const points = SeasonTrendsUtils.sum(recent, game => game.points);
      trends.push(SeasonTrendsUtils.skaterTrend(log, "rating", "up", 0.6 * zScores[best], {
        stat: average.toFixed(1),
        statLabel: "average HokMob rating",
        isRating: true,
        headline: SeasonTrendsUtils.lastName(log.name) + " is the top-rated " +
            (group === "F" ? "forward" : "defenseman"),
        detail: "Over " + recent.length + " games since " + window.fromLabel + ", with " +
            SeasonTrendsUtils.count(points, "point") + " and a " +
            StatsUtils.formatSeconds(Math.round(SeasonTrendsUtils.sum(recent, game => game.timeOnIce) /
                recent.length)) + " average ice time."
      }, "rating", undefined, window));
    }
    return trends;
  }

  /**
   * A skater trend, with his last games' bars of one stat as the strip.
   *
   * @param bar - The stat the bars show.
   * @param streakLength - For a streak, its games, which the strip highlights.
   * @param window - Otherwise the two weeks, whose games the strip highlights.
   */
  private static skaterTrend(log: PlayerLog<SkaterGameLine>, type: TrendType, direction: TrendDirection,
                             score: number, text: TrendText,
                             bar: "points" | "goals" | "shots" | "timeOnIce" | "rating", streakLength?: number,
                             window?: TrendWindow): SeasonTrend {
    const labels = {points: "Points", goals: "Goals", shots: "Shots", timeOnIce: "Ice time", rating: "HokMob rating"};
    // A scorer's trend is bigger news than a depth player's
    const pointsPerGame = SeasonTrendsUtils.sum(log.games, game => game.points) / log.games.length;
    const prominence = Math.min(1.3, Math.max(0.8, 0.7 + 0.4 * pointsPerGame));
    return SeasonTrendsUtils.playerTrend(log, type, direction, score * prominence, text, labels[bar], game => {
      const value = game[bar] ?? 0;
      const units = {points: "point", goals: "goal", shots: "shot"};
      const label = bar === "timeOnIce" ? StatsUtils.formatSeconds(value)
          : bar === "rating" ? value.toFixed(1) : String(value);
      return {
        value: bar === "timeOnIce" ? value / 60 : value,
        label,
        note: bar === "timeOnIce" ? label + " ice time" : bar === "rating" ? label + " HokMob rating"
            : SeasonTrendsUtils.count(value, units[bar]),
        color: bar === "rating" ? RatingColorUtils.getColor(value, "game") : undefined
      };
    }, streakLength, window);
  }

  // Goalie trends

  /** The goalies who saved the most goals above average over the two weeks, and the fewest, in 3 games or more. */
  private static getGoalieTrends(goalies: PlayerLog<GoalieGameLine>[], window: TrendWindow): SeasonTrend[] {
    return goalies.map(log => {
      const recent = log.games.filter(game => game.date >= window.from);
      if (recent.length < SeasonTrendsUtils.minRecentGames) {
        return null;
      }
      const saved = SeasonTrendsUtils.sum(recent, game => game.goalsSavedAboveAverage);
      if (Math.abs(saved) < 3) {
        return null;
      }
      const isUp = saved > 0;
      const saves = SeasonTrendsUtils.sum(recent, game => game.saves);
      const shots = SeasonTrendsUtils.sum(recent, game => game.shotsAgainst);
      const record = SeasonTrendsUtils.getRecord(recent);
      // Three games is a short run for a goalie, so it counts a little less than four or more
      const sample = Math.sqrt(Math.min(1, recent.length / 4));
      return SeasonTrendsUtils.playerTrend(log, isUp ? "goalie-hot" : "goalie-cold", isUp ? "up" : "down",
          sample * Math.abs(saved) / 2.2, {
            stat: SeasonTrendsUtils.formatShare(saves / shots),
            statLabel: "save percentage",
            headline: SeasonTrendsUtils.lastName(log.name) +
                (isUp ? " is standing tall in net" : " is struggling in net"),
            detail: (isUp ? "Saved " + saved.toFixed(1) + " goals more" : "Allowed " + (-saved).toFixed(1) +
                    " goals more") + " than an average goalie in " + recent.length + " games since " +
                window.fromLabel + ", stopping " + saves + " of " + shots + " shots (" + record + ")."
          }, "Saves above average", game => ({
            value: game.goalsSavedAboveAverage,
            label: SeasonTrendsUtils.formatSigned(game.goalsSavedAboveAverage, 1),
            note: SeasonTrendsUtils.formatSigned(game.goalsSavedAboveAverage, 1) + " goals saved above average, " +
                game.saves + " of " + game.shotsAgainst + " shots"
          }), undefined, window);
    }).filter(trend => trend);
  }

  /**
   * A player trend, with his last games' bars as the strip.
   *
   * @param formLabel - What the bars show, like "Points".
   * @param bar - A game's bar.
   * @param streakLength - For a streak, its games, which the strip highlights.
   * @param window - Otherwise the two weeks, whose games the strip highlights.
   */
  private static playerTrend<T extends PlayerGameLine>(log: PlayerLog<T>, type: TrendType, direction: TrendDirection,
                                                       score: number,
                                                       text: TrendText,
                                                       formLabel: string,
                                                       bar: (game: T) => TrendBarValue,
                                                       streakLength?: number, window?: TrendWindow): SeasonTrend {
    const games = log.games.slice(-SeasonTrendsUtils.formGames);
    const streakIds = streakLength ? new Set(log.games.slice(-streakLength).map(game => game.gameId)) : null;
    return {
      type,
      subject: "player",
      direction,
      teamId: log.games[log.games.length - 1].teamId,
      playerId: log.playerId,
      name: log.name,
      position: log.position,
      score,
      ...text,
      formKind: "bars",
      formLabel,
      form: games.map(game => ({
        gameId: game.gameId,
        date: game.date,
        opponentId: game.opponentId,
        isHome: game.isHome,
        ...bar(game),
        inTrend: streakIds ? streakIds.has(game.gameId) : game.date >= window?.from
      }))
    };
  }

  // Helpers

  /** The games at the end of a list that all pass a test. */
  private static getStreak<T>(games: T[], test: (game: T) => boolean): number {
    let length = 0;
    while (length < games.length && test(games[games.length - 1 - length])) {
      length++;
    }
    return length;
  }

  /** A record, like "5-2-1": wins, regulation losses, then overtime and shootout losses. */
  public static getRecord(games: {result: GameResult}[]): string {
    const count = (result: GameResult) => games.filter(game => game.result === result).length;
    return count("W") + "-" + count("L") + "-" + count("OT");
  }

  /** The share of the points available a team took, 0 to 1: 2 for a win, 1 for an overtime loss. */
  private static getPointsPct(games: TeamGameLine[]): number {
    const points = SeasonTrendsUtils.sum(games, game => game.result === "W" ? 2 : game.result === "OT" ? 1 : 0);
    return games.length ? points / (2 * games.length) : 0;
  }

  /** A team's share of the 5v5 shot attempts in some games, 0 to 1, or null without any. */
  private static getCorsiPct(games: TeamGameLine[]): number {
    const corsiFor = SeasonTrendsUtils.sum(games, game => game.corsiFor);
    const total = corsiFor + SeasonTrendsUtils.sum(games, game => game.corsiAgainst);
    return total ? corsiFor / total : null;
  }

  /** Each value's z-score against all of them, or 0 when they don't vary. */
  public static getZScores(values: number[]): number[] {
    if (!values.length) {
      return [];
    }
    const mean = values.reduce((total, value) => total + value, 0) / values.length;
    const deviation = Math.sqrt(values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length);
    return values.map(value => deviation ? (value - mean) / deviation : 0);
  }

  /** Like "the best in the NHL", "the second best in the NHL" or "the 4th worst in the NHL". */
  private static getRankText(rank: number, word: string): string {
    const ordinals = ["", "", "second ", "third "];
    const ordinal = rank < ordinals.length ? ordinals[rank] : SeasonTrendsUtils.getOrdinal(rank) + " ";
    return "the " + ordinal + word + " in the NHL";
  }

  /** Like "1st", "2nd", "11th", "21st" or "32nd". */
  public static getOrdinal(rank: number): string {
    const lastTwo = rank % 100;
    const suffix = lastTwo >= 11 && lastTwo <= 13 ? "th" : ["th", "st", "nd", "rd"][rank % 10] ?? "th";
    return rank + suffix;
  }

  private static teamName(team: TeamWindowStats): string {
    return NhlTeamUtils.getTeam(team.teamId)?.teamName;
  }

  private static sum<T>(items: T[], value: (item: T) => number): number {
    return items.reduce((total, item) => total + (value(item) ?? 0), 0);
  }

  private static byDate(lineA: {date: string, gameId: number}, lineB: {date: string, gameId: number}): number {
    return lineA.date.localeCompare(lineB.date) || lineA.gameId - lineB.gameId;
  }

  /** Like "1 goal" or "3 goals". */
  private static count(value: number, noun: string): string {
    return value + " " + noun + (value === 1 ? "" : "s");
  }

  /** Like "Nov 14". */
  private static formatDate(date: string): string {
    return dayjs(date).format("MMM D");
  }

  /** A share as a percentage, like 0.625 to "62.5" with one decimal, or "63" without. */
  private static formatPct(share: number, decimals: number = 0): string {
    return (share * 100).toFixed(decimals);
  }

  /** A save or points percentage the NHL's way, like ".948". */
  private static formatShare(share: number): string {
    return share >= 1 ? "1.000" : share.toFixed(3).replace(/^0/, "");
  }

  /** Like "+11", "-3" or "+1.4", and "0" or "0.0" without a sign (and never "-0.0"). */
  private static formatSigned(value: number, decimals: number): string {
    const text = Math.abs(value).toFixed(decimals);
    if (Number(text) === 0) {
      return text;
    }
    return (value > 0 ? "+" : "-") + text;
  }

  /**
   * A player's name without the first name, for a headline, since the card shows the full name above it: "Hughes",
   * "Eriksson Ek" or "van Riemsdyk".
   */
  private static lastName(name: string): string {
    const space = name.indexOf(" ");
    return space > 0 ? name.substring(space + 1) : name;
  }

  /** A team name's possessive: "Blues'" and "Avalanche's". */
  private static possessive(name: string): string {
    return name.endsWith("s") ? name + "'" : name + "'s";
  }
}
