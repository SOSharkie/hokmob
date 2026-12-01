import {Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {SearchResultModel} from "@shared/models/search-result.model";
import {SearchResultTypeEnum} from "@shared/enums/search-result-type.enum";
import {PlayerSearchResult} from "@shared/models/nhl-web-api/player-search.model";
import {PlayerSearchIndexResponse} from "@shared/models/nhl-web-api/player-search-index.model";
import {NhlTeamUtils} from "@shared/utils/nhl-team-utils";
import {NhlPlayerHeadshotUtils} from "@shared/utils/nhl-player-headshot-utils";
import {SearchMatchUtils, SearchName} from "@shared/utils/search-match-utils";

/** A player of the index, ready to match. */
interface IndexedPlayer {
  playerId: string;
  name: string;
  positionCode: string;
  teamId: string;
  headshot: string;
  current: boolean;
  score: number;
  searchName: SearchName;
}

/**
 * The header search. Teams are matched against the active teams, and players against the player index
 * (/api/nhl-search/players: every NHL player of this season and last), both in the browser with SearchMatchUtils, so
 * typos are forgiven and the stars come first. The NHL's player search (search.d3.nhle.com, through
 * NhlSearchController) finds the active players the index doesn't have, like prospects, and has no typo tolerance.
 */
@Injectable()
export class NhlSearchService {

  /** The rank groups of SearchResultModel.rankGroup. */
  public static readonly rankGroups = {team: 0, currentPlayer: 1, indexPlayer: 2, searchedPlayer: 3};

  private readonly playerSearchUrl = "/api/nhl-search/player";

  private readonly playerIndexUrl = "/api/nhl-search/players";

  private readonly defaultPlayerLimit = 10;

  /** How long a failed index load keeps the search from asking again, so an outage isn't asked on every query. */
  private readonly indexRetryDelayMs = 60 * 1000;

  private teamNames: {teamId: number, searchName: SearchName}[];

  private playerIndex: IndexedPlayer[] = null;

  private playerIndexById = new Map<string, IndexedPlayer>();

  private playerIndexLoad: Promise<void> = null;

  private playerIndexFailedAt: number = null;

  constructor(private http: HttpClient) { }

  /** Whether the player index has loaded, so searchIndexedPlayers can match players. */
  public get isPlayerIndexLoaded(): boolean {
    return this.playerIndex !== null;
  }

  /**
   * Loads the player index once, which every later search reuses. A failed load is retried on a call a minute or
   * more later.
   */
  public loadPlayerIndex(): Promise<void> {
    if (this.playerIndexLoad) {
      return this.playerIndexLoad;
    }
    if (this.playerIndexFailedAt !== null && Date.now() - this.playerIndexFailedAt < this.indexRetryDelayMs) {
      return Promise.reject(new Error("The player index failed to load less than a minute ago."));
    }
    this.playerIndexLoad = new Promise((resolve, reject) => {
      this.http.get<PlayerSearchIndexResponse>(this.playerIndexUrl).subscribe({
        next: (response) => {
          this.setPlayerIndex(response);
          resolve();
        },
        error: (error) => {
          console.error(error);
          this.playerIndexLoad = null;
          this.playerIndexFailedAt = Date.now();
          reject(error);
        }
      });
    });
    return this.playerIndexLoad;
  }

  /**
   * Finds the active teams whose full name, place name, team name or abbreviation matches the query, ignoring case
   * and accents and forgiving typos, best match first. No request is made.
   *
   * @param query - The search text, like "bos", "maple" or "pengiuns".
   */
  public searchTeams(query: string): SearchResultModel[] {
    const search = SearchMatchUtils.normalize(query);
    if (!search) {
      return [];
    }
    this.teamNames ??= NhlTeamUtils.getActiveTeamIds().map(teamId => {
      const team = NhlTeamUtils.getTeam(teamId);
      return {teamId, searchName: SearchMatchUtils.toSearchName(team.name, team.shortName, team.teamName, team.triCode)};
    });
    const results: SearchResultModel[] = [];
    for (const {teamId, searchName} of this.teamNames) {
      const tier = SearchMatchUtils.getMatchTier(search, searchName);
      if (tier !== null) {
        const team = NhlTeamUtils.getTeam(teamId);
        const result = new SearchResultModel();
        result.resultType = SearchResultTypeEnum.TEAM;
        result.teamId = team.id.toString();
        result.teamName = team.name;
        result.displayValue = team.name;
        result.link = "team/" + team.id;
        result.matchTier = tier;
        result.rankGroup = NhlSearchService.rankGroups.team;
        results.push(result);
      }
    }
    return NhlSearchService.rankResults(results);
  }

  /**
   * Finds the players of the index whose name matches the query, ignoring case and accents and forgiving typos, best
   * match first, and this season's stars before other players. Empty until the index has loaded. No request is made.
   *
   * @param query - The search text, like "mcdavd" or "connor mc".
   */
  public searchIndexedPlayers(query: string): SearchResultModel[] {
    const search = SearchMatchUtils.normalize(query);
    if (!search || !this.playerIndex) {
      return [];
    }
    const results: SearchResultModel[] = [];
    for (const player of this.playerIndex) {
      const tier = SearchMatchUtils.getMatchTier(search, player.searchName);
      if (tier !== null) {
        const result = this.toIndexResult(player);
        result.matchTier = tier;
        results.push(result);
      }
    }
    return NhlSearchService.rankResults(results);
  }

  /**
   * Whether the NHL's player search can add anything to the local results of a query: unless the index has loaded
   * and fills the results with whole or started words, a player only it has (a prospect) could rank among them.
   *
   * @param localResults - The query's teams and indexed players.
   * @param limit - The number of results shown.
   */
  public needsPlayerSearch(localResults: SearchResultModel[], limit: number): boolean {
    return !this.isPlayerIndexLoaded
        || localResults.filter(result => result.matchTier === SearchMatchUtils.prefixTier).length < limit;
  }

  /**
   * Searches active players by name with the NHL's player search. A player whose name SearchMatchUtils doesn't
   * match is left out: the NHL's search adds loose matches, like Connor Bedard for "connor mc". A player who is in
   * the index is ranked like one, and the others after the index's players of the same match tier.
   *
   * @param query - The search text, like "mac".
   * @param limit - The maximum number of players.
   */
  public searchPlayers(query: string, limit: number = this.defaultPlayerLimit): Promise<SearchResultModel[]> {
    const url = this.playerSearchUrl + "?q=" + encodeURIComponent(query?.trim() ?? "") + "&limit=" + limit
        + "&active=true";
    const search = SearchMatchUtils.normalize(query);
    return new Promise((resolve, reject) => {
      return this.http.get<PlayerSearchResult[]>(url).subscribe({
        next: (response) => {
          const results: SearchResultModel[] = [];
          for (const player of response ?? []) {
            const indexed = this.playerIndexById.get(String(player.playerId));
            const tier = SearchMatchUtils.getMatchTier(search, SearchMatchUtils.toSearchName(player.name));
            if (tier === null) {
              continue;
            }
            const result = indexed ? this.toIndexResult(indexed) : this.toPlayerResult(player);
            result.matchTier = tier;
            results.push(result);
          }
          resolve(results);
        },
        error: (error) => {
          console.error(error);
          reject(error);
        }
      });
    });
  }

  /**
   * Ranks search results: the best match first, then by rank group (teams first, then this season's players), then
   * by star score, keeping the given order otherwise. A player found twice is kept once, where he ranks best.
   *
   * @param results - The results, with their match tier and rank group.
   * @param limit - The most results to return, or all of them.
   */
  public static rankResults(results: SearchResultModel[], limit?: number): SearchResultModel[] {
    const seen = new Set<string>();
    return [...results]
        .sort((a, b) => (a.matchTier - b.matchTier) || (a.rankGroup - b.rankGroup) || (b.starScore - a.starScore))
        .filter(result => {
          if (result.resultType !== SearchResultTypeEnum.PLAYER) {
            return true;
          }
          if (seen.has(result.playerId)) {
            return false;
          }
          seen.add(result.playerId);
          return true;
        })
        .slice(0, limit ?? results.length);
  }

  /** Reads the index's columns into players, ready to match. */
  private setPlayerIndex(response: PlayerSearchIndexResponse): void {
    const columns = response?.players;
    const players: IndexedPlayer[] = (columns?.playerId ?? []).map((playerId, index) => {
      const teamAbbrev = columns.team?.[index];
      const name = columns.name?.[index] ?? "";
      return {
        playerId: String(playerId),
        name,
        positionCode: columns.position?.[index],
        teamId: teamAbbrev ? NhlTeamUtils.getTeamIdByAbbrev(teamAbbrev)?.toString() : undefined,
        headshot: NhlPlayerHeadshotUtils.getHeadshotUrl(columns.season?.[index], teamAbbrev, playerId),
        current: columns.current?.[index] ?? false,
        score: columns.score?.[index] ?? 0,
        searchName: SearchMatchUtils.toSearchName(name)
      };
    }).filter(player => player.name);
    this.playerIndex = players;
    this.playerIndexById = new Map(players.map(player => [player.playerId, player]));
  }

  /** Converts a player of the index. */
  private toIndexResult(player: IndexedPlayer): SearchResultModel {
    const result = new SearchResultModel();
    result.resultType = SearchResultTypeEnum.PLAYER;
    result.playerId = player.playerId;
    result.teamId = player.teamId;
    result.positionCode = player.positionCode;
    result.headshot = player.headshot;
    result.displayValue = player.name;
    result.link = "player/" + player.playerId;
    result.rankGroup = player.current ? NhlSearchService.rankGroups.currentPlayer
        : NhlSearchService.rankGroups.indexPlayer;
    result.starScore = player.score;
    return result;
  }

  /**
   * Converts a player search result. The headshot is the one of the player's last team and season, or the blank
   * headshot for a player who hasn't played a game.
   */
  private toPlayerResult(player: PlayerSearchResult): SearchResultModel {
    const result = new SearchResultModel();
    result.resultType = SearchResultTypeEnum.PLAYER;
    result.playerId = player.playerId;
    result.teamId = player.teamId ?? player.lastTeamId;
    result.positionCode = player.positionCode;
    result.headshot = NhlPlayerHeadshotUtils.getHeadshotUrl(Number(player.lastSeasonId), player.lastTeamAbbrev,
        Number(player.playerId));
    result.displayValue = player.name;
    result.link = "player/" + player.playerId;
    result.rankGroup = NhlSearchService.rankGroups.searchedPlayer;
    return result;
  }
}
