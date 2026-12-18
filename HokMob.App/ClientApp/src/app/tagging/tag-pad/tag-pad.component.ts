import {ChangeDetectionStrategy, Component, EventEmitter, Input, Output} from '@angular/core';

/** A likely skater, for a quick pick. */
export interface QuickPick {
  sweater: number;
  name: string;
}

/**
 * What the tag pad shows, worked out by the tagging page.
 * - pending: a tag being built.
 * - clock: a clock check being typed after K.
 * - idle: neither, with the last saved tag.
 */
export interface TagPadView {
  mode: 'pending' | 'clock' | 'idle';
  /** Like "Entry". */
  event?: string;
  /** Like "carry", or null when not given yet. */
  type?: string | null;
  teamAbbrev?: string | null;
  teamColor?: string | null;
  /** Like "#48", or null without a number. */
  sweater?: string | null;
  /** The roster's player with that number, or a note that there's none. */
  playerName?: string | null;
  /** The tag's game clock, like "P2 12:31", or null when unsynced. */
  time?: string | null;
  /** The clock check as typed and read, like "12:47 (P2)". */
  clockCheck?: string;
  /** The last saved tag, like "Entry carry CGY #48 Huberdeau". */
  last?: string | null;
  /** Likely skaters of the pending tag's team. */
  quickPicks?: QuickPick[];
}

/**
 * The tagging page's pending tag, building as keys come in: its event, type, team (in its color, so a wrong guess is
 * obvious) and player. Also shows a clock check being typed, and the last saved tag while nothing is pending.
 */
@Component({
  selector: 'app-tag-pad',
  templateUrl: './tag-pad.component.html',
  styleUrls: ['./tag-pad.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class TagPadComponent {

  @Input() public view: TagPadView;

  /** A quick pick was clicked: its number. */
  @Output() public pickSweater = new EventEmitter<number>();

}
