/**
 * ESPN's links for an NHL game, from /api/espn/game (EspnController), which finds it on ESPN's scoreboard.
 */
export interface EspnGameLink {
  /** ESPN's game ID, like "401892913". */
  espnId: string;
  /** ESPN's game state: "pre", "in" or "post". */
  state: string;
  /** Whether ESPN lists ESPN+ among the game's broadcasts. */
  onEspnPlus: boolean;
  /** The game's page on espn.com, which has a watch button once ESPN+ streams it. */
  gameUrl: string;
  /** The game's stream in ESPN's player while it's live on ESPN+, else null. */
  streamUrl: string | null;
}
