import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import {HomeComponent} from "@home/home.component";
import {AboutComponent} from "@app/about/about.component";
import {GameComponent} from "@app/game/game.component";
import {PlayoffsComponent} from "@app/playoffs/playoffs.component";
import {StatsComponent} from "@app/stats/stats.component";
import {StatCategoryComponent} from "@app/stats/stat-category/stat-category.component";
import {PlayerComponent} from "@app/player/player.component";
import {TeamComponent} from "@app/team/team.component";
import {LeagueStandingsComponent} from "@app/league-standings/league-standings.component";
import {DraftComponent} from "@app/draft/draft.component";
import {RatingsComponent} from "@app/ratings/ratings.component";
import {PlayersComponent} from "@app/players/players.component";
import {TeamsComponent} from "@app/teams/teams.component";

const routes: Routes = [
  { path: '', component: HomeComponent, data: {routeIdx: 0} },
  { path: 'game/:id', component: GameComponent, data: {routeIdx: 1} },
  { path: 'about', component: AboutComponent, data: {routeIdx: 2} },
  { path: 'playoffs', component: PlayoffsComponent, data: {routeIdx: 3} },
  { path: 'stats', component: StatsComponent, data: {routeIdx: 4} },
  { path: 'player/:id', component: PlayerComponent, data: {routeIdx: 5} },
  { path: 'team/:id', component: TeamComponent, data: {routeIdx: 6} },
  { path: 'standings', component: LeagueStandingsComponent, data: {routeIdx: 7} },
  { path: 'draft', component: DraftComponent, data: {routeIdx: 8} },
  { path: 'ratings', component: RatingsComponent, data: {routeIdx: 9} },
  { path: 'players', component: PlayersComponent, data: {routeIdx: 10} },
  { path: 'stats/:category', component: StatCategoryComponent, data: {routeIdx: 11} },
  { path: 'teams', component: TeamsComponent, data: {routeIdx: 12} },
  // Loaded when first opened, to keep it out of the main bundle
  { path: 'trends', loadChildren: () => import('./trends/trends.module').then(m => m.TrendsModule),
    data: {routeIdx: 13} },
  // The tagging page and its game picker, unlisted for now and loaded only when opened (docs/tagging-page-plan.md)
  { path: 'tag', loadChildren: () => import('./tagging/tagging.module').then(m => m.TaggingModule),
    data: {routeIdx: 14} },
  // The page's old address while it was local only; the redirect keeps a game's stat line in the query parameters
  { path: 'dev', redirectTo: 'ratings' },
  // The players page's old name; the redirect keeps the season and filters in the query parameters
  { path: 'history', redirectTo: 'players' },
  { path: '**', redirectTo: '' }
];

@NgModule({
  imports: [RouterModule.forRoot(routes, {scrollPositionRestoration: 'enabled', canceledNavigationResolution: 'computed'})],
  exports: [RouterModule]
})
export class AppRoutingModule { }
