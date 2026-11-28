import {ChangeDetectionStrategy, Component, OnInit} from '@angular/core';
import dayjs from "dayjs";
import {SeasonTrend, SeasonTrends} from "@shared/models/nhl-history/season-trend.model";
import {HistorySeasonOption, SeasonHistoryService} from "@shared/services/season-history.service";
import {SeasonTrendsUtils} from "@shared/utils/season-trends-utils";
import {DateTimeUtils} from "@shared/utils/date-time-utils";

/**
 * The trends page (`/trends`): the five most interesting team trends and the five most interesting player trends of
 * the newest season's last two weeks, from its history file (SeasonTrendsUtils). The file is a snapshot, so the
 * trends only change when it's rebuilt (the update-history-season skill), not as games finish. See "Trends page" in
 * docs/nhl-api.md.
 */
@Component({
    selector: 'app-trends',
    templateUrl: './trends.component.html',
    styleUrls: ['./trends.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class TrendsComponent implements OnInit {

  /** The placeholder cards of each column while the season loads. */
  public readonly placeholders: number[] =
      Array.from({length: SeasonTrendsUtils.trendsPerSubject}, (_, index) => index);

  /** The newest season with a history file. */
  public readonly season: HistorySeasonOption = SeasonHistoryService.seasons[0];

  public trends: SeasonTrends;

  public isLoading: boolean = true;

  public hasError: boolean = false;

  constructor(private seasonHistoryService: SeasonHistoryService) {
  }

  /**
   * The two weeks the trends cover, like "November 14 to 27" or "March 28 to April 10".
   */
  public get rangeLabel(): string {
    if (!this.trends?.from) {
      return null;
    }
    const from = dayjs(this.trends.from);
    const through = dayjs(this.trends.through);
    return from.format("MMMM D") + " to " + through.format(from.month() === through.month() ? "D" : "MMMM D");
  }

  /**
   * What the page covers, like "The last two weeks of the 2026-27 season, November 14 to 27", or the final two weeks
   * of a finished season.
   */
  public get subtitle(): string {
    if (!this.rangeLabel) {
      return null;
    }
    const years = DateTimeUtils.getNhlSeasonDisplayValue(String(this.season.season));
    const shortYears = years.substring(0, 5) + years.substring(7);
    return (this.trends.inProgress ? "The last two weeks of the " : "The final two weeks of the ") + shortYears +
        " regular season, " + this.rangeLabel;
  }

  /** How far the data goes, like "Through November 27". */
  public get throughLabel(): string {
    return this.trends?.through ? "Through " + dayjs(this.trends.through).format("MMMM D") : null;
  }

  public get hasTrends(): boolean {
    return !!(this.trends?.teams.length || this.trends?.players.length);
  }

  public ngOnInit(): void {
    const {season, gameType} = this.season;
    // Both share one request: the rating reads the same file
    Promise.all([
      this.seasonHistoryService.getSeasonFile(season, gameType),
      this.seasonHistoryService.getSeasonHistory(season, gameType)
    ]).then(([history, ratedSeason]) => {
      this.trends = SeasonTrendsUtils.getTrends(history, ratedSeason);
      this.isLoading = false;
    }).catch(() => {
      // The service logs the error
      this.hasError = true;
      this.isLoading = false;
    });
  }

  public trackTrend(index: number, trend: SeasonTrend): string {
    return trend.type + "-" + (trend.playerId ?? trend.teamId);
  }
}
