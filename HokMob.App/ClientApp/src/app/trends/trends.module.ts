import {NgModule} from '@angular/core';
import {RouterModule} from '@angular/router';
import {MatIconModule} from '@angular/material/icon';
import {TrendsComponent} from './trends.component';
import {TrendCardComponent} from './trend-card/trend-card.component';

/**
 * The trends page, loaded when it's first opened (the `trends` route's loadChildren), so it and SeasonTrendsUtils stay
 * out of the main bundle and its 2 MB budget. The standalone TrendCardComponent is shared with the team page's trends
 * tab, which loads it the same way.
 */
@NgModule({
  declarations: [
    TrendsComponent
  ],
  imports: [
    TrendCardComponent,
    RouterModule.forChild([{path: '', component: TrendsComponent}]),
    MatIconModule
  ]
})
export class TrendsModule { }

// The team page's trends tab, which TeamComponent imports from here, so the trends code is one lazy chunk rather than
// a chunk shared by two, which made the main bundle export its internals
export {TeamTrendsTabComponent} from "@app/team/team-trends-tab/team-trends-tab.component";
