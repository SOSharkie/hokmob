import {ChangeDetectionStrategy, Component, OnInit} from '@angular/core';
import {Router} from "@angular/router";
import dayjs from "dayjs";
import {NhlGameService} from "@shared/services/nhl-game.service";
import {ScoreGame} from "@shared/models/nhl-web-api/score.model";
import {TaggingIndexEntry} from "@shared/models/tagging/tagging-session.model";
import {NhlGameInfoUtils} from "@shared/utils/nhl-game-info-utils";
import {NhlTeamUtils} from "@shared/utils/nhl-team-utils";
import {TaggingSessionService} from "../tagging-session.service";

/** A game to pick: a tagged one, or a finished one of the last few days. */
export interface PickerGame {
  gameId: number;
  /** Like "CGY at ANA". */
  matchup: string;
  /** Like "Mar 1". */
  date: string;
  /** Like "Final 3-2" or "42 tags". */
  detail: string;
}

/**
 * The tagging page's game picker (`/tag`): the games already tagged in this browser, the finished games of today and
 * the two days before, and a field for any game ID. Unlisted until the page is linked from the game page.
 */
@Component({
  selector: 'app-tag-picker',
  templateUrl: './tag-picker.component.html',
  styleUrls: ['./tag-picker.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class TagPickerComponent implements OnInit {

  /** How many days of scoreboards, today included. */
  public static readonly days = 3;

  public taggedGames: PickerGame[] = [];

  public recentGames: PickerGame[] = [];

  public isLoading: boolean = true;

  public hasError: boolean = false;

  public gameIdText: string = '';

  constructor(private nhlGameService: NhlGameService,
              private sessionService: TaggingSessionService,
              private router: Router) {
  }

  public ngOnInit(): void {
    this.taggedGames = this.sessionService.getIndex().map(entry => this.fromIndex(entry));
    const today = dayjs().startOf('day');
    const days = Array.from({length: TagPickerComponent.days}, (_, index) => today.subtract(index, 'day').toDate());
    Promise.all(days.map(day => this.nhlGameService.getNhlGames(day))).then(results => {
      this.recentGames = results.flat()
          .filter(game => NhlGameInfoUtils.isCompletedGame(game.gameState))
          .sort((gameA, gameB) => gameB.startTimeUTC.localeCompare(gameA.startTimeUTC))
          .map(game => this.fromScoreGame(game));
      this.isLoading = false;
    }).catch(() => {
      this.isLoading = false;
      this.hasError = true;
    });
  }

  /** Whether the field holds a game ID, like 2025020952. */
  public get isGameIdValid(): boolean {
    return /^20\d{8}$/.test(this.gameIdText.trim());
  }

  public setGameIdText(text: string): void {
    this.gameIdText = text ?? '';
  }

  public openGameId(): void {
    if (this.isGameIdValid) {
      this.router.navigate(['/tag', this.gameIdText.trim()]).catch(() => undefined);
    }
  }

  private fromIndex(entry: TaggingIndexEntry): PickerGame {
    return {
      gameId: entry.gameId,
      matchup: this.getAbbrev(entry.awayTeamId) + ' at ' + this.getAbbrev(entry.homeTeamId),
      date: entry.gameDate ? dayjs(entry.gameDate).format('MMM D, YYYY') : '',
      detail: entry.tagCount + (entry.tagCount === 1 ? ' tag' : ' tags')
    };
  }

  private fromScoreGame(game: ScoreGame): PickerGame {
    return {
      gameId: game.id,
      matchup: game.awayTeam?.abbrev + ' at ' + game.homeTeam?.abbrev,
      date: dayjs(game.gameDate).format('MMM D'),
      detail: 'Final ' + (game.awayTeam?.score ?? 0) + '-' + (game.homeTeam?.score ?? 0)
    };
  }

  private getAbbrev(teamId: number): string {
    return NhlTeamUtils.getTeam(teamId)?.triCode ?? '?';
  }

}
