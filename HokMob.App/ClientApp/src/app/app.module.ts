import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { AppRoutingModule } from '@app/app-routing.module';
import { AppComponent } from '@app/app.component';
import { HomeComponent } from '@home/home.component';
import { NavigationMenuComponent } from '@home/navigation-menu/navigation-menu.component';
import { ScoreboardComponent } from '@home/scoreboard/scoreboard.component';
import { HeaderComponent } from '@header/header.component';
import { SearchInputComponent } from '@shared/components/search-input/search-input.component';
import { ScorecardComponent } from '@shared/components/scorecard/scorecard.component';
import {FormsModule, ReactiveFormsModule} from "@angular/forms";
import {provideHttpClient, withXhr} from "@angular/common/http";
import { MaterialModule } from '@shared/modules/material.module';
import {NgOptimizedImage} from "@angular/common";
import { AboutComponent } from './about/about.component';
import { GameComponent } from './game/game.component';
import { GoalScorersComponent } from './game/goal-scorers/goal-scorers.component';
import {EventTimelineComponent} from "@app/game/event-timeline/event-timeline.component";
import { EventComponent } from './game/event-timeline/event/event.component';
import { FooterComponent } from './footer/footer.component';
import { TeamFormComponent } from './game/team-form/team-form.component';
import { PreviousGameComponent } from './game/team-form/previous-game/previous-game.component';
import { PlayoffsComponent } from './playoffs/playoffs.component';
import { PlayoffSeriesComponent } from './playoffs/playoff-series/playoff-series.component';
import { GameStatsComponent } from './game/game-stats/game-stats.component';
import {NhlStandingAndPlayoffService} from "@shared/services/nhl-standing-and-playoff.service";
import { PlayoffSeriesDialogComponent } from '@app/playoffs/playoff-series-dialog/playoff-series-dialog.component';
import {NhlGameService} from "@shared/services/nhl-game.service";
import {MatDialogModule} from "@angular/material/dialog";
import {RouterExtensionService} from "@shared/services/router-extension.service";
import { StatsComponent } from './stats/stats.component';
import {NhlStatsApiService} from "@shared/services/nhl-stats-api.service";
import {NhlLeadersService} from "@shared/services/nhl-leaders.service";
import { StatLeaderboardComponent } from '@app/stats/stat-leaderboard/stat-leaderboard.component';
import { StatCategoryComponent } from '@app/stats/stat-category/stat-category.component';
import { PlayoffSummaryComponent } from './home/playoff-summary/playoff-summary.component';
import { PlayerComponent } from './player/player.component';
import { MomentumComponent } from './game/momentum/momentum.component';
import { PlayerGameDialogComponent } from './game/player-game-dialog/player-game-dialog.component';
import { PlayerGameStatsComponent } from './game/player-game-stats/player-game-stats.component';
import { HighlightsDialogComponent } from './game/highlights-dialog/highlights-dialog.component';
import { GoalHighlightDialogComponent } from './game/goal-highlight-dialog/goal-highlight-dialog.component';
import { PlayerStatsComponent } from './player/player-stats/player-stats.component';
import { RecentPlayerGamesComponent } from './player/recent-player-games/recent-player-games.component';
import { PlayerBioComponent } from './player/player-bio/player-bio.component';
import { TeamComponent } from './team/team.component';
import { GameHeaderComponent } from '@app/game/game-header/game-header.component';
import {SavePercentagePipe} from "@shared/pipes/save-percentage.pipe";
import {GoalsAgainstAveragePipe} from "@shared/pipes/goals-against-average.pipe";
import {NhlSearchService} from "@shared/services/nhl-search.service";
import {MatAutocompleteModule} from "@angular/material/autocomplete";
import { SearchResultComponent } from './shared/components/search-result/search-result.component';
import { StandingsComponent } from './shared/components/standings/standings.component';
import { TeamLogoComponent } from './shared/components/team-logo/team-logo.component';
import { LoadingSpinnerComponent } from './shared/components/loading-spinner/loading-spinner.component';
import { SkeletonCardComponent } from './shared/components/skeleton-card/skeleton-card.component';
import { LeagueStandingsComponent } from './league-standings/league-standings.component';
import {SingleTeamFormComponent} from "@app/team/single-team-form/single-team-form.component";
import { TeamScheduleComponent } from './team/team-schedule/team-schedule.component';
import { TeamStatsComponent } from './team/team-stats/team-stats.component';
import { TeamStatsTabComponent } from './team/team-stats-tab/team-stats-tab.component';
import { TeamPowerRatingComponent } from './team/team-power-rating/team-power-rating.component';
import { TeamRatingCardComponent } from './team/team-rating-card/team-rating-card.component';
import { TeamRatingViewToggleComponent } from './team/team-rating-view-toggle/team-rating-view-toggle.component';
import { TeamAdvancedStatsComponent } from './team/team-advanced-stats/team-advanced-stats.component';
import { TeamRatingChartComponent } from './shared/components/team-rating-chart/team-rating-chart.component';
import { TeamNextGameComponent } from './team/team-next-game/team-next-game.component';
import { TeamStandingsComponent } from './team/team-standings/team-standings.component';
import { TeamPlayerStatsComponent } from './team/team-player-stats/team-player-stats.component';
import { TeamsComponent } from './teams/teams.component';
import { StandingsSummaryComponent } from './home/standings-summary/standings-summary.component';
import { GameTopPlayersComponent } from './game/game-top-players/game-top-players.component';
import { GameSeasonLeadersComponent } from './game/game-season-leaders/game-season-leaders.component';
import { GamePowerRatingsComponent } from './game/game-power-ratings/game-power-ratings.component';
import { RinkComponent } from './game/rink/rink.component';
import { ShotMapComponent } from './game/shot-map/shot-map.component';
import { PlayerShotMapComponent } from './game/player-shot-map/player-shot-map.component';
import { MiniEventTimelineComponent } from './game/mini-event-timeline/mini-event-timeline.component';
import { MiniEventComponent } from './game/mini-event-timeline/mini-event/mini-event.component';
import { PlayerCareerComponent } from './player/player-career/player-career.component';
import { PlayerTraitsComponent } from './player/player-traits/player-traits.component';
import { PlayerSeasonPerformanceComponent } from './player/player-season-performance/player-season-performance.component';
import { DraftComponent } from './draft/draft.component';
import { RatingsComponent } from './ratings/ratings.component';
import { PlayersComponent } from './players/players.component';
import { RatingDistributionComponent } from './players/rating-distribution/rating-distribution.component';
import { AverageRatingLeadersComponent } from './players/average-rating-leaders/average-rating-leaders.component';
import { BestGamesComponent } from './players/best-games/best-games.component';
import {SeasonHistoryService} from "@shared/services/season-history.service";
import {EdgeSeasonService} from "@shared/services/edge-season.service";
import {NaturalStatTrickService} from "@shared/services/natural-stat-trick.service";
import {EspnService} from "@shared/services/espn.service";
import {TeamRatingService} from "@shared/services/team-rating.service";

@NgModule({
  declarations: [
    AppComponent,
    HomeComponent,
    HeaderComponent,
    SearchInputComponent,
    NavigationMenuComponent,
    ScoreboardComponent,
    ScorecardComponent,
    AboutComponent,
    GameComponent,
    GoalScorersComponent,
    EventTimelineComponent,
    EventComponent,
    FooterComponent,
    TeamFormComponent,
    PreviousGameComponent,
    PlayoffsComponent,
    PlayoffSeriesComponent,
    GameStatsComponent,
    PlayoffSeriesDialogComponent,
    StatsComponent,
    StatLeaderboardComponent,
    StatCategoryComponent,
    PlayoffSummaryComponent,
    PlayerComponent,
    MomentumComponent,
    PlayerGameDialogComponent,
    PlayerGameStatsComponent,
    HighlightsDialogComponent,
    GoalHighlightDialogComponent,
    PlayerStatsComponent,
    RecentPlayerGamesComponent,
    PlayerBioComponent,
    TeamComponent,
    GameHeaderComponent,
    SavePercentagePipe,
    GoalsAgainstAveragePipe,
    SearchResultComponent,
    StandingsComponent,
    TeamLogoComponent,
    LoadingSpinnerComponent,
    SkeletonCardComponent,
    LeagueStandingsComponent,
    SingleTeamFormComponent,
    TeamScheduleComponent,
    TeamStatsComponent,
    TeamStatsTabComponent,
    TeamPowerRatingComponent,
    TeamRatingCardComponent,
    TeamRatingViewToggleComponent,
    TeamAdvancedStatsComponent,
    TeamRatingChartComponent,
    TeamNextGameComponent,
    TeamStandingsComponent,
    TeamPlayerStatsComponent,
    TeamsComponent,
    StandingsSummaryComponent,
    GameTopPlayersComponent,
    GameSeasonLeadersComponent,
    GamePowerRatingsComponent,
    RinkComponent,
    ShotMapComponent,
    PlayerShotMapComponent,
    MiniEventTimelineComponent,
    MiniEventComponent,
    PlayerCareerComponent,
    PlayerTraitsComponent,
    PlayerSeasonPerformanceComponent,
    DraftComponent,
    RatingsComponent,
    PlayersComponent,
    RatingDistributionComponent,
    AverageRatingLeadersComponent,
    BestGamesComponent
  ],
  imports: [
    BrowserModule,
    AppRoutingModule,
    BrowserAnimationsModule,
    FormsModule,
    MaterialModule,
    NgOptimizedImage,
    MatDialogModule,
    MatAutocompleteModule,
    ReactiveFormsModule
  ],
  providers: [
    provideHttpClient(withXhr()),
    NhlGameService,
    NhlStandingAndPlayoffService,
    NhlStatsApiService,
    NhlLeadersService,
    RouterExtensionService,
    NhlSearchService,
    SeasonHistoryService,
    EdgeSeasonService,
    NaturalStatTrickService,
    EspnService,
    TeamRatingService
  ],
  bootstrap: [AppComponent]
})
export class AppModule { }
