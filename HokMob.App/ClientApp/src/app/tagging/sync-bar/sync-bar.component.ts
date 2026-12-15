import {ChangeDetectionStrategy, Component, Input} from '@angular/core';
import {ClockConfidence} from "@shared/models/tagging/game-clock-sync.model";

/**
 * What the sync bar shows, worked out by the tagging page on each clock tick.
 */
export interface SyncBarView {
  awayAbbrev: string;
  homeAbbrev: string;
  /** The score as of the page's clock: only what the tagger has seen. */
  awayScore: number;
  homeScore: number;
  /** Like "P2", or empty before the first sync. */
  periodLabel: string;
  /** Time remaining, as the score bug shows it, like "12:47". */
  clock: string;
  state: 'unsynced' | 'running' | 'stopped' | 'paused' | 'final';
  /** The state line's first part, like "Stopped at 12:47". */
  stateLabel: string;
  /** Why play stopped and what comes next, like "icing (LAK) · TV timeout, commercial break". */
  detail: string;
  /** The next action, like "Space when the puck drops". */
  hint: string;
  confidence: ClockConfidence;
}

/**
 * The tagging page's top bar: the game clock, the score as of the clock, a state line with why play stopped and what to
 * press next, and how sure the clock is. See "Where the page sits" in docs/tagging-page-plan.md.
 */
@Component({
  selector: 'app-sync-bar',
  templateUrl: './sync-bar.component.html',
  styleUrls: ['./sync-bar.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class SyncBarComponent {

  @Input() public view: SyncBarView;

  /** A short message that replaces the hint for a moment, like a refused drop. */
  @Input() public flash: string = null;

  public get confidenceLabel(): string {
    switch (this.view?.confidence) {
      case 'synced':
        return 'synced';
      case 'estimated':
        return 'estimated';
      default:
        return 'not synced';
    }
  }

}
