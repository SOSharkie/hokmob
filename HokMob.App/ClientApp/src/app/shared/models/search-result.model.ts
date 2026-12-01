import {SearchResultTypeEnum} from "@shared/enums/search-result-type.enum";

export class SearchResultModel {

  public resultType: SearchResultTypeEnum;

  public link: string = "/";

  /** The team's ID, or a player's current (or last) team ID. */
  public teamId: string;

  /** The full team name, for team results. */
  public teamName: string;

  public playerId: string;

  /** The headshot URL, for player results. */
  public headshot: string;

  /** C, L, R, D or G, for player results. */
  public positionCode: string;

  public displayValue: string;

  /** How well the result matches the query (SearchMatchUtils' tiers), lower being better. */
  public matchTier: number;

  /**
   * Ranks results with equally good matches: teams first, then players of this season, then other players of the
   * index, then the players only the NHL's player search found (NhlSearchService.rankGroups).
   */
  public rankGroup: number;

  /** Ranks players of the same group: the index's star score, higher first. */
  public starScore: number = 0;
}
