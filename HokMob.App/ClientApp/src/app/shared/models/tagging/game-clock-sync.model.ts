import {NhlPeriodTypeEnum} from "@shared/enums/nhl-period-type.enum";

/**
 * One of the play-by-play's stop events at a stretch's whistle. A whistle often has more than one, like a penalty and
 * the TV timeout taken with it.
 */
export interface StretchStop {
  eventId: number;
  /** The play's typeDescKey: "stoppage", "goal", "penalty" or "period-end". */
  type: string;
  /** details.reason, like "icing", "offside" or "tv-timeout". */
  reason?: string;
  secondaryReason?: string;
  /** details.eventOwnerTeamId, like the team that iced the puck or took the penalty. */
  teamId?: number;
}

/**
 * A stretch of continuous play, from a faceoff to the next whistle, built from the play-by-play by
 * GameClockSyncUtils.buildStretches. Inside one the game clock runs at the speed of real time.
 */
export interface GameStretch {
  /** Position in the game, from 0. */
  index: number;
  faceoffEventId: number;
  period: number;
  periodType: NhlPeriodTypeEnum;
  /** Elapsed seconds in the period at the faceoff. */
  start: number;
  /** Elapsed seconds in the period at the whistle, or null while the live feed doesn't have the whistle yet. */
  end: number | null;
  /** The stop events at the whistle, empty while it's still going. */
  stops: StretchStop[];
  /** The period ended at the whistle, so the next faceoff starts the next period. */
  endsPeriod: boolean;
  /** A TV timeout (commercial break) was taken at the whistle. */
  isTvTimeout: boolean;
  /** The faceoff's details.zoneCode ("O", "D" or "N"), from the winning team's side. */
  faceoffZone?: string;
  faceoffWinnerTeamId?: number;
}

/**
 * - drop: Space at the puck drop. Without faceoffEventId it's matched to the stretches; with one (resuming at a picked
 *   faceoff) it's pinned there.
 * - clock: a clock check during play: the clock read `period` / `elapsed` at `at`.
 * - locate: a clock check during a stoppage, or a faceoff picked from a list: play is stopped and the next faceoff is
 *   `faceoffEventId`, or the one at `period` / `elapsed`. It has no time of its own.
 */
export type SyncAnchorKind = 'drop' | 'clock' | 'locate';

/**
 * A sync input from the tagger. Every time is the tagger's clock, `performance.timeOrigin + performance.now()`, in
 * milliseconds, stored raw so the game clock can always be worked out again.
 */
export interface SyncAnchor {
  id: string;
  /** When the key was pressed. Shift+Space is stored 3 seconds before the press. */
  at: number;
  kind: SyncAnchorKind;
  faceoffEventId?: number;
  period?: number;
  /** Elapsed seconds in the period (not the time remaining the score bug shows). */
  elapsed?: number;
}

/**
 * The tagger's stream stopped (Shift+P) from `at` until `until`, or is still paused while `until` is null.
 */
export interface StreamPause {
  kind: 'pause';
  at: number;
  until: number | null;
}

/**
 * The tagger's stream jumped `seconds` back (negative) or ahead (positive) at `at`, like ESPN+'s 10 second buttons.
 */
export interface StreamSkip {
  kind: 'skip';
  at: number;
  seconds: number;
}

export type StreamEvent = StreamPause | StreamSkip;

/**
 * Something timed by the tagger, like a tag: only its id and raw time matter to the clock.
 */
export interface TimedMark {
  id: string;
  at: number;
}

export interface SyncInput {
  anchors: SyncAnchor[];
  /** The stream's pauses and skips, in any order. */
  timeline?: StreamEvent[];
  marks: TimedMark[];
}

export interface SyncOptions {
  /** How long after the clock should have stopped a mark still counts as the end of the stretch. Default 2000. */
  graceMs?: number;
  /** How much sooner than a stretch's length the next drop can come. Default 1500. */
  toleranceMs?: number;
  /** Taken off every mark's time, for a tagger whose tags are systematically late against their drops. Default 0. */
  markOffsetMs?: number;
  /** How long before its first mark a guessed drop is put. Default 3000. */
  estimatedLeadMs?: number;
}

/**
 * - synced: the mark's stretch has a drop or clock check, so its clock is right to about a second.
 * - estimated: the clock is a guess (the drop was missed, the stretch ran past its whistle, or the feed doesn't have
 *   the faceoff yet), so the mark needs review.
 * - unsynced: there's no clock at all yet.
 */
export type ClockConfidence = 'synced' | 'estimated' | 'unsynced';

/**
 * Why a mark is listed for review.
 * - no-sync: before the first sync point.
 * - missed-drop: in a stretch whose drop wasn't marked, or after a locate without a drop.
 * - overran: its stretch ran longer than the play-by-play says, like a pause that wasn't marked.
 * - before-drop: rewound to before its stretch's faceoff.
 * - faceoff-not-in-feed: the live feed doesn't have its faceoff yet, so the faceoff's time is a guess.
 * - rewatch: made after the stream was skipped back, so it may tag a play again.
 * - uncertain-faceoff: its drop fits another faceoff almost as well, so the stretch may be the wrong one.
 */
export type SyncReviewReason = 'no-sync' | 'missed-drop' | 'overran' | 'before-drop' | 'faceoff-not-in-feed' |
    'rewatch' | 'uncertain-faceoff';

export interface ResolvedMark {
  id: string;
  at: number;
  /** The stretch it's in, or null when unknown or not in the feed yet. */
  stretchIndex: number | null;
  period: number | null;
  /** Elapsed seconds in the period, to the millisecond, or null when unsynced. */
  elapsed: number | null;
  confidence: ClockConfidence;
  reasons: SyncReviewReason[];
}

/**
 * - used: it times its stretch.
 * - pending: used, but its faceoff isn't in the live feed yet.
 * - refused: a drop sooner than the play before it could have lasted, like Space pressed twice.
 * - unmatched: its faceoff or clock isn't in the play-by-play.
 */
export type SyncAnchorStatus = 'used' | 'pending' | 'refused' | 'unmatched';

export interface ResolvedAnchor {
  id: string;
  status: SyncAnchorStatus;
  stretchIndex: number | null;
  faceoffEventId: number | null;
}

/**
 * How the game clock runs from a sync point: at stream time `syncStream` it read `start`, and it runs until `end`.
 */
export interface SyncSegment {
  /** The stretch, or null for a faceoff the live feed doesn't have yet. */
  stretchIndex: number | null;
  period: number | null;
  /** Elapsed seconds when the stream was at syncStream, or null when not known. */
  start: number | null;
  /** Elapsed seconds at the whistle, or null when not known yet. */
  end: number | null;
  /** The tagger time from which it applies. */
  from: number;
  syncStream: number;
  /** The anchor that set it, or null for a guessed drop. */
  anchorId: string | null;
  confidence: ClockConfidence;
  /** Play is stopped until stretchIndex's faceoff (after a locate). */
  waiting: boolean;
  /** Marks came after its whistle without a new drop. */
  overran: boolean;
  /** Its drop fits another faceoff almost as well. */
  uncertain: boolean;
}

export interface SyncResolution {
  /** In the order they take effect. */
  segments: SyncSegment[];
  /** In the input's order. */
  marks: ResolvedMark[];
  /** In the input's order. */
  anchors: ResolvedAnchor[];
}

/**
 * The game clock at a moment, for the page's clock and auto-stop.
 */
export interface GameClockState {
  state: 'unsynced' | 'running' | 'stopped';
  period: number | null;
  elapsed: number | null;
  /** The stretch being played, or the last one played while stopped. */
  stretchIndex: number | null;
  /** While stopped: the stretch whose faceoff comes next. */
  nextStretchIndex: number | null;
  confidence: ClockConfidence;
}
