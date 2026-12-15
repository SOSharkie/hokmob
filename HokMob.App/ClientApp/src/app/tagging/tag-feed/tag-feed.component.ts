import {ChangeDetectionStrategy, Component, EventEmitter, Input, Output} from '@angular/core';
import {ClockConfidence} from "@shared/models/tagging/game-clock-sync.model";

/**
 * A line of the feed: a tag, or one of the NHL's own events.
 */
export interface FeedItem {
  id: string;
  kind: 'tag' | 'nhl';
  /** Like "P2 12:31", or "--:--" for a tag with no clock yet. */
  time: string;
  /** Like "Entry" or "Shot on goal". */
  label: string;
  /** Like "carry CGY #48 Huberdeau". */
  detail: string;
  /** Tags only: how sure their clock is, and why they need review. */
  confidence?: ClockConfidence;
  reasons?: string[];
}

/**
 * The tagging page's feed: the tags and the NHL's events up to the page's clock, newest first. The NHL's events drift
 * against the stream when the clock is out of sync, which shows it. A tag can be deleted from here.
 */
@Component({
  selector: 'app-tag-feed',
  templateUrl: './tag-feed.component.html',
  styleUrls: ['./tag-feed.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class TagFeedComponent {

  @Input() public items: FeedItem[] = [];

  /** A read-only tab can't delete. */
  @Input() public readOnly: boolean = false;

  /** A tag's delete button was clicked: its ID. */
  @Output() public deleteTag = new EventEmitter<string>();

  public trackItem(index: number, item: FeedItem): string {
    return item.kind + item.id;
  }

}
