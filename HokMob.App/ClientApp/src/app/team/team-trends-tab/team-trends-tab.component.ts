import {ChangeDetectionStrategy, Component, Input, OnChanges, SimpleChanges} from '@angular/core';
import {RouterLink} from '@angular/router';
import {MatIconModule} from '@angular/material/icon';
import dayjs from "dayjs";
import {SeasonTrend, TeamTrends} from "@shared/models/nhl-history/season-trend.model";
import {SeasonHistoryService} from "@shared/services/season-history.service";
import {SeasonTrendsUtils} from "@shared/utils/season-trends-utils";
import {NhlTeamUtils} from "@shared/utils/nhl-team-utils";
import {TrendCardComponent} from "@app/trends/trend-card/trend-card.component";

/**
 * The team page's trends tab: the team's three most interesting trends of the newest season's last two weeks
 * (SeasonTrendsUtils.getTeamTrends), only the team's own, from the season's history file, like the trends page. It's
 * standalone, and TeamComponent imports it when the tab is first opened, so it and the trends code stay out of the main
 * bundle. See "Team page" in docs/nhl-api.md.
 */
@Component({
    selector: 'app-team-trends-tab',
    templateUrl: './team-trends-tab.component.html',
    styleUrls: ['./team-trends-tab.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [TrendCardComponent, RouterLink, MatIconModule]
})
export class TeamTrendsTabComponent implements OnChanges {

  @Input()
  public teamId: number;

  /** The placeholder cards while the season loads. */
  public readonly placeholders: number[] =
      Array.from({length: SeasonTrendsUtils.trendsPerTeam}, (_, index) => index);

  /** The newest season with a history file. */
  public readonly season: number = SeasonHistoryService.seasons[0].season;

  public teamTrends: TeamTrends;

  public isLoading: boolean = true;

  public hasError: boolean = false;

  /** Counts the loads, so a team opened before the last one can't replace it. */
  private loadId: number = 0;

  constructor(private seasonHistoryService: SeasonHistoryService) {
  }

  /** The two weeks, like "November 14 to 27" or "March 28 to April 10". */
  public get rangeLabel(): string {
    if (!this.teamTrends?.from) {
      return null;
    }
    const from = dayjs(this.teamTrends.from);
    const through = dayjs(this.teamTrends.through);
    return from.format("MMMM D") + " to " + through.format(from.month() === through.month() ? "D" : "MMMM D");
  }

  /** Like "No trends: the Kraken haven't played in the last two weeks". */
  public get emptyMessage(): string {
    return "No trends: the " + (NhlTeamUtils.getTeam(this.teamId)?.teamName ?? "team") +
        " haven't played in the last two weeks";
  }

  public ngOnChanges(changes: SimpleChanges): void {
    if (changes["teamId"]) {
      this.load();
    }
  }

  public trackTrend(index: number, trend: SeasonTrend): string {
    return trend.type + "-" + trend.statLabel;
  }

  private load(): void {
    const loadId = ++this.loadId;
    this.teamTrends = undefined;
    this.hasError = false;
    this.isLoading = true;
    // The team trends don't read the ratings, so the file is enough
    this.seasonHistoryService.getSeasonFile(this.season).then(history => {
      if (loadId === this.loadId) {
        this.teamTrends = SeasonTrendsUtils.getTeamTrends(history, null, this.teamId);
        this.isLoading = false;
      }
    }).catch(() => {
      // The service logs the error
      if (loadId === this.loadId) {
        this.hasError = true;
        this.isLoading = false;
      }
    });
  }
}
