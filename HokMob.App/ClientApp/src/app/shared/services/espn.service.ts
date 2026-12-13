import {Injectable} from '@angular/core';
import {HttpClient, HttpErrorResponse, HttpParams} from '@angular/common/http';
import {EspnGameLink} from "@shared/models/espn/espn-game-link.model";

/**
 * ESPN's links for a game, for the game page's ESPN+ link, through the backend (/api/espn/game), which reads ESPN's
 * scoreboard and Watch pages and caches them for a minute.
 */
@Injectable()
export class EspnService {

  private readonly espnGameUrl = "/api/espn/game";

  constructor(private http: HttpClient) { }

  /**
   * Gets ESPN's links for a game of today, yesterday or tomorrow. Resolves undefined when ESPN has no such game.
   * Rejects when they can't be loaded.
   *
   * @param gameDate - The NHL's gameDate, like "2026-12-12".
   * @param homeAbbrev - The home team's abbreviation, like "BUF".
   * @param awayAbbrev - The away team's abbreviation, like "ANA".
   */
  public getGameLink(gameDate: string, homeAbbrev: string, awayAbbrev: string): Promise<EspnGameLink> {
    const params = new HttpParams().set("date", gameDate).set("home", homeAbbrev).set("away", awayAbbrev);
    return new Promise((resolve, reject) => {
      return this.http.get<EspnGameLink>(this.espnGameUrl, {params}).subscribe({
        next: (response) => {
          resolve(response?.gameUrl ? response : undefined);
        },
        error: (error: HttpErrorResponse) => {
          if (error?.status === 404) {
            resolve(undefined);
            return;
          }
          console.error(error);
          reject(error);
        }
      });
    });
  }
}
