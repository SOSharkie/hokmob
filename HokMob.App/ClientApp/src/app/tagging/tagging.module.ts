import {NgModule} from '@angular/core';
import {CommonModule} from '@angular/common';
import {RouterModule} from '@angular/router';
import {TaggingComponent} from './tagging.component';
import {TagPickerComponent} from './tag-picker/tag-picker.component';
import {SyncBarComponent} from './sync-bar/sync-bar.component';
import {TagPadComponent} from './tag-pad/tag-pad.component';
import {TagFeedComponent} from './tag-feed/tag-feed.component';
import {CheatSheetComponent} from './cheat-sheet/cheat-sheet.component';

/**
 * The tagging page (`/tag/:gameId`) and its game picker (`/tag`), loaded when first opened (the `tag` route's
 * loadChildren), so the page, its key grammar and the clock sync stay out of the main bundle. Unlisted for now. See
 * docs/tagging-page-plan.md.
 */
@NgModule({
  declarations: [
    TaggingComponent,
    TagPickerComponent,
    SyncBarComponent,
    TagPadComponent,
    TagFeedComponent,
    CheatSheetComponent
  ],
  imports: [
    CommonModule,
    RouterModule.forChild([
      {path: '', component: TagPickerComponent},
      {path: ':gameId', component: TaggingComponent}
    ])
  ]
})
export class TaggingModule { }
