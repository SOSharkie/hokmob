/**
 * The header search's player index (/api/nhl-search/players, built by the backend's NhlPlayerSearchIndexService from
 * the stats API's skater and goalie bios): every NHL player of the current and last regular season, as columns of
 * equally long arrays, sorted by player ID.
 */
export interface PlayerSearchIndexResponse {
  /** The current season, like 20262027. */
  season: number;
  players: PlayerSearchIndexColumns;
}

export interface PlayerSearchIndexColumns {
  playerId: number[];
  /** The full name, like "Tim Stützle". */
  name: string[];
  /** C, L, R, D or G. */
  position: string[];
  /** The player's team today, like "LAK", or null for a player without one. */
  team: string[];
  /** The latest season the player played, like 20262027, for the headshot. */
  season: number[];
  /** Whether the player has played this season (everyone of last season before the season's first game). */
  current: boolean[];
  /**
   * The star score that ranks players with equally good matches: a skater's points this season, or a goalie's wins
   * times 2, padded with last season's pace over the season's first 20 games.
   */
  score: number[];
}
