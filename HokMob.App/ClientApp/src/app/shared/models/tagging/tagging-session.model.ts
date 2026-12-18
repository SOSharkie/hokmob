import {NhlGameTypeEnum} from "@shared/enums/nhl-game-type.enum";
import {
  ClockConfidence,
  StreamEvent,
  SyncAnchor,
  SyncReviewReason
} from "@shared/models/tagging/game-clock-sync.model";

/**
 * - entry: the puck carried, passed, dumped or chipped into the offensive zone (E).
 * - exit: the puck carried, passed or cleared out of the defensive zone (X).
 * - retrieval: a defensive zone retrieval after a dump-in (R).
 * - mark: a moment to come back to in review (M).
 */
export type TagEvent = 'entry' | 'exit' | 'retrieval' | 'mark';

/**
 * How an event happened. Entries: carry, pass, dump, chip, failed. Exits: carry, pass, clear, failed. Retrievals: won,
 * lost. Marks have none.
 */
export type TagType = 'carry' | 'pass' | 'dump' | 'chip' | 'failed' | 'clear' | 'won' | 'lost';

/**
 * A tagged play. Only the raw time is stored: its game clock is worked out by GameClockSyncUtils.resolve whenever
 * anything changes.
 */
export interface Tag {
  id: string;
  /** When the event key was pressed: the tagger's clock, `performance.timeOrigin + performance.now()`. */
  at: number;
  event: TagEvent;
  /** null when it wasn't given before the tag was saved. */
  type: TagType | null;
  teamId: number | null;
  /** The number typed, or null when none was. */
  sweater: number | null;
  /** The roster's player with that number on the tag's team, or null when there's none. */
  playerId: number | null;
  note: string | null;
}

/**
 * Everything tagged for one game, as saved in localStorage under `hokmob.tagging.{gameId}`. The game clock is never
 * stored: the anchors, the stream's timeline and the tags keep their raw times.
 */
export interface TaggingSession {
  gameId: number;
  season: number;
  gameType: NhlGameTypeEnum;
  gameDate: string;
  awayTeamId: number;
  homeTeamId: number;
  anchors: SyncAnchor[];
  timeline: StreamEvent[];
  tags: Tag[];
  /** The next anchor or tag ID's number. */
  nextId: number;
  /** When it was created and last changed, in epoch milliseconds. */
  createdAt: number;
  updatedAt: number;
}

/**
 * A tagged game in the index of tagged games (`hokmob.tagging.index`), for the /tag picker.
 */
export interface TaggingIndexEntry {
  gameId: number;
  gameDate: string;
  awayTeamId: number;
  homeTeamId: number;
  tagCount: number;
  updatedAt: number;
}

/**
 * A tag in the export file: the raw tag, plus its game clock as resolved at export.
 */
export interface ExportedTag extends Tag {
  period: number | null;
  /** Elapsed seconds in the period, to a tenth, or null when unsynced. */
  elapsed: number | null;
  clock: ClockConfidence;
  /** Why it needs review (see SyncReviewReason), empty when it doesn't. */
  reasons: SyncReviewReason[];
  /** The play-by-play's situation code (like "1551") at the tag's clock, or null when unsynced. */
  situationCode: string | null;
  /** The players on the ice, from the shift charts. Always null until the on-ice check is built (phase 4). */
  onIce: number[] | null;
}

/**
 * The export file (`hokmob-tags-{gameId}.json`): the raw record, so it can always be re-timed, and the resolved tags,
 * so it's usable as is. See "The export file" in docs/tagging-page-plan.md.
 */
export interface TaggingExport {
  format: 'hokmob-tagging';
  version: 1;
  gameId: number;
  season: number;
  gameType: NhlGameTypeEnum;
  gameDate: string;
  awayTeamId: number;
  homeTeamId: number;
  exportedAt: string;
  sync: {
    anchors: SyncAnchor[];
    timeline: StreamEvent[];
  };
  tags: ExportedTag[];
}
