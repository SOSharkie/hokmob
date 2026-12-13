/**
 * The trends page's trends: what stands out in a season's last two weeks, worked out in the browser from the season's
 * history file (src/assets/history) by SeasonTrendsUtils, so they only change when the file is rebuilt. See "Trends
 * page" in docs/nhl-api.md.
 */

/** Whether a trend is about a team or a player. */
export type TrendSubject = "team" | "player";

/**
 * Whether a trend is good news for its team or player (hot), bad news (cold), or neither (steady): a middling record
 * or league rank, which only a team's trends tab shows when nothing better fills it.
 */
export type TrendDirection = "up" | "down" | "steady";

/** The kind of trend, one per check SeasonTrendsUtils makes. A page shows at most two of a kind. */
export type TrendType =
    "win-streak" | "winless-streak" | "team-point-streak" | "form-swing" | "goal-differential" | "scoring" |
    "goals-against" | "power-play" | "possession" |
    "point-streak" | "goal-streak" | "point-surge" | "goal-surge" | "breakout" | "scoring-slump" | "shooting-slump" |
    "goalie-hot" | "goalie-cold" | "rating" | "ice-time" |
    // Only on a team's trends tab, when nothing else about the team stands out
    "recent-form" | "league-rank";

/**
 * How a trend's recent games are drawn: a team's results (W, OT, L), or one bar per game (a player's stat, or the goals
 * of a team trend about goals).
 */
export type TrendFormKind = "results" | "bars";

/** One game of a trend's recent games strip. */
export interface TrendFormGame {
  gameId: number;
  /** Like "2026-11-25". */
  date: string;
  opponentId: number;
  isHome: boolean;
  /**
   * For results, "W", "OT" (an overtime or shootout loss) or "L". For bars, the game's value as text, like "2" or
   * "+1.4".
   */
  label: string;
  /** For bars, the bar's value: its height, and below the line when negative. */
  value: number;
  /** The game's line for its tooltip, like "W 4-2", "2 points" or "+1.4 goals saved above average". */
  note: string;
  /** Whether the game counts in the trend (its streak or its two weeks), which draws it in the trend's color. */
  inTrend: boolean;
  /** For a rating bar, the rating's color, a `var(--rating-…)` (RatingColorUtils.getColor). */
  color?: string;
}

/** One trend: a team or a player, a top line stat, a headline and a sentence with the numbers behind it. */
export interface SeasonTrend {
  type: TrendType;
  subject: TrendSubject;
  direction: TrendDirection;
  /** The team, or the player's team in their last game. */
  teamId: number;
  /** Only for a player. */
  playerId?: number;
  /** The team's full name or the player's name. */
  name: string;
  /** Only for a player: C, L, R, D or G. */
  position?: string;
  /** The top line stat, like "13", ".948" or "+11". */
  stat: string;
  /** What the stat counts, like "game point streak". */
  statLabel: string;
  /** Whether the stat is a HokMob rating, shown in its rating color. */
  isRating?: boolean;
  /** Like "Quinn Hughes has a point in 13 straight games". */
  headline: string;
  /** The numbers behind it, like "8 goals and 15 assists in the run, 34 points this season". */
  detail: string;
  /** How much the trend stands out, about a standard deviation's worth per point; the page shows the highest. */
  score: number;
  formKind: TrendFormKind;
  /** What the strip shows: "Results", or the bars' stat, like "Points" or "Goals against". */
  formLabel: string;
  /** The subject's last games, oldest first. */
  form: TrendFormGame[];
}

/** One team's trends, for the team page's trends tab, most interesting first. */
export interface TeamTrends extends Omit<SeasonTrends, "teams" | "players"> {
  teamId: number;
  trends: SeasonTrend[];
}

/** A season's trends: the teams' and the players', most interesting first. */
export interface SeasonTrends {
  season: number;
  gameType: number;
  /** The first day of the two weeks, like "2026-11-14". */
  from: string;
  /** The last day: the file's throughDate, or a finished season's last game. */
  through: string;
  /** Whether the season was still in progress when its file was built. */
  inProgress: boolean;
  teams: SeasonTrend[];
  players: SeasonTrend[];
}
