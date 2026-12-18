import {Play, PlayByPlay} from "@shared/models/nhl-web-api/play-by-play.model";
import {NhlPeriodTypeEnum} from "@shared/enums/nhl-period-type.enum";
import {NhlPlayTypeEnum} from "@shared/enums/nhl-play-type.enum";
import {
  ClockConfidence,
  GameClockState,
  GameStretch,
  ResolvedAnchor,
  ResolvedMark,
  StreamEvent,
  StreamSkip,
  SyncAnchor,
  SyncInput,
  SyncOptions,
  SyncResolution,
  SyncReviewReason,
  SyncSegment
} from "@shared/models/tagging/game-clock-sync.model";
import {StatsUtils} from "@shared/utils/stats-utils";

/**
 * How the drops are aligned to the stretches. Costs: a stretch played without a drop (skip), a mark after a whistle
 * with no drop to explain it (late), a refused drop (refusal), a pinned anchor that doesn't fit (break), and stoppages
 * of unlikely lengths. Tuned with the simulated tagger in tagging-simulator.ts.
 */
const ALIGNMENT = {
  /** States past the feed's last stretch: faceoffs the live feed doesn't have yet. */
  beyondStates: 3,
  /** At most this many stretches with a missed drop in a row. */
  maxSkips: 3,
  /** At most this many refused drops in a row. */
  maxRefusals: 3,
  skipCost: 2,
  lateCost: 1.5,
  refusalCost: 1.5,
  breakCost: 50,
  /** A stoppage shorter than this many seconds is unlikely: lining up a faceoff takes longer. */
  minStoppage: 4,
  shortStoppageCost: 1,
  /** A TV timeout's commercial break lasts longer than this many seconds live. */
  minTvTimeout: 45,
  tvTimeoutCost: 1.5,
  /** An ordinary whistle (no TV timeout, period end or review) rarely stops play longer than this many seconds. */
  maxStoppage: 150,
  longStoppageCost: 0.75,
  /** A drop whose next best faceoff costs less than this much more is flagged as uncertain. */
  uncertainMargin: 1.5,
  /** A mark this soon before a drop belongs to the drop's stretch: the tag key was quicker than Space. */
  earlyMs: 1000
};

/** A sync anchor in time order, with what the play-by-play allows it to be. */
interface SyncPoint {
  anchor: SyncAnchor;
  /** free: a drop to be matched; drop: pinned to a faceoff; clock and locate: pinned to a clock. */
  type: 'free' | 'drop' | 'clock' | 'locate';
  /** Stream time of the key press. */
  stream: number;
  /** The states it can be in (stretch indices, or past the feed's last one), or null for any (a free drop). */
  candidates: number[] | null;
}

/** A mark in time order, with its stream time. */
interface MarkPoint {
  inputIndex: number;
  at: number;
  stream: number;
}

/** A point's stretch as the clock sees it. */
interface StateInfo {
  period: number | null;
  /** Elapsed seconds at the faceoff (or at the clock check, past the feed), null when unknown. */
  start: number | null;
  end: number | null;
  /** Seconds of play, Infinity when the whistle isn't known. */
  length: number;
  /** The start comes from the feed or a clock check rather than a guess. */
  startKnown: boolean;
}

/** The best way to reach a point in a state, for the alignment. */
interface PathNode {
  cost: number;
  /** The previous used point's index, or -1 from the start. */
  previousPoint: number;
  previousState: number;
}

/** A used point and its state, after the alignment. */
interface UsedPoint {
  point: number;
  state: number;
}

/** Where a guessed drop goes, and the marks it times. */
interface Placement {
  drops: {state: number; stream: number; marks: MarkPoint[]}[];
  leftover: MarkPoint[];
}

/**
 * The tagging page's game clock: builds the stretches of play from the play-by-play and works out every mark's game
 * clock from the tagger's raw key times. Nothing is stored as the clock: it's resolved again from the raw times
 * whenever anything changes, so a late correction re-times everything it affects. See "How the clock stays in sync" in
 * docs/tagging-page-plan.md.
 *
 * Drops (Space) aren't numbered in order: the whole sequence of drops is aligned to the stretches at once, picking the
 * match that best fits the stretches' lengths and where the marks fall. So a missed drop, a double press or an unmarked
 * pause stays inside its own stretch, is flagged, and doesn't shift the stretches after it.
 */
export class GameClockSyncUtils {

  /** Play types that stop the clock. Each is followed by a faceoff at the same clock time, or ends the period. */
  private static readonly stopTypes = new Set<string>([
    'stoppage', NhlPlayTypeEnum.GOAL, NhlPlayTypeEnum.PENALTY, 'period-end'
  ]);

  private static readonly defaults: Required<SyncOptions> = {
    graceMs: 2000,
    toleranceMs: 1500,
    markOffsetMs: 0,
    estimatedLeadMs: 3000
  };

  /**
   * Cuts a game into stretches of continuous play: each runs from a faceoff to the first stop after it (a stoppage, a
   * goal, a penalty or the period's end), with every stop event at that whistle. The shootout is left out. The live
   * feed's last stretch has no end until its whistle comes in.
   *
   * @param playByPlay - The game's play-by-play, finished or live.
   */
  public static buildStretches(playByPlay: PlayByPlay): GameStretch[] {
    const stretches: GameStretch[] = [];
    let current: GameStretch = null;
    (playByPlay?.plays ?? [])
        .filter(play => play.periodDescriptor && play.periodDescriptor.periodType !== NhlPeriodTypeEnum.SHOOTOUT)
        .sort((playA, playB) => playA.sortOrder - playB.sortOrder)
        .forEach(play => {
          if (play.typeDescKey === NhlPlayTypeEnum.FACEOFF) {
            current = GameClockSyncUtils.startStretch(play, stretches.length);
            stretches.push(current);
          } else if (current && GameClockSyncUtils.stopTypes.has(play.typeDescKey) &&
              play.periodDescriptor.number === current.period) {
            const time = GameClockSyncUtils.getSeconds(play.timeInPeriod);
            if (current.end === null) {
              current.end = Math.max(time, current.start);
            }
            if (time === current.end) {
              GameClockSyncUtils.addStop(current, play);
            }
          }
        });
    return stretches;
  }

  /**
   * The tagger's stream time at a tagger time: the tagger time less the stream's pauses before it, plus its skips.
   * Inside a stretch, the game clock moves exactly as fast as the stream time.
   *
   * @param at - Tagger time, in milliseconds.
   * @param timeline - The stream's pauses and skips.
   */
  public static toStreamTime(at: number, timeline: StreamEvent[]): number {
    let stream = at;
    (timeline ?? []).forEach(event => {
      if (event.kind === 'pause' && event.at < at) {
        stream -= Math.min(event.until ?? Infinity, at) - event.at;
      } else if (event.kind === 'skip' && event.at <= at) {
        stream += event.seconds * 1000;
      }
    });
    return stream;
  }

  /**
   * Works out the game clock of every mark from the tagger's anchors, stream pauses and skips, and the stretches.
   *
   * @param input - The tagger's anchors, timeline and marks, with raw times.
   * @param stretches - The game's stretches, from buildStretches.
   * @param options - Tolerances, all optional.
   */
  public static resolve(input: SyncInput, stretches: GameStretch[], options?: SyncOptions): SyncResolution {
    const settings = {...GameClockSyncUtils.defaults, ...(options ?? {})};
    const timeline = input?.timeline ?? [];
    const anchors = input?.anchors ?? [];
    const resolvedAnchors: ResolvedAnchor[] = anchors.map(anchor =>
        ({id: anchor.id, status: 'unmatched', stretchIndex: null, faceoffEventId: null}));
    const points: SyncPoint[] = anchors
        .map((anchor, index) => ({anchor, index}))
        .sort((itemA, itemB) => itemA.anchor.at - itemB.anchor.at || itemA.index - itemB.index)
        .map(item => GameClockSyncUtils.toPoint(item.anchor, timeline, stretches))
        .filter(point => point.candidates === null || point.candidates.length > 0);
    const marks: MarkPoint[] = (input?.marks ?? [])
        .map((mark, inputIndex) => ({
          inputIndex,
          at: mark.at,
          stream: GameClockSyncUtils.toStreamTime(mark.at, timeline) - settings.markOffsetMs
        }))
        .sort((markA, markB) => markA.at - markB.at || markA.inputIndex - markB.inputIndex);
    const resolver = new ClockResolver(points, marks, stretches, settings);
    const path = resolver.align();
    const resolvedMarks = resolver.resolveMarks(path, input?.marks ?? []);
    const usedPoints = new Set(path.map(used => used.point));
    path.forEach(used => {
      const anchorIndex = anchors.indexOf(points[used.point].anchor);
      const stretch = stretches[used.state];
      resolvedAnchors[anchorIndex] = {
        id: points[used.point].anchor.id,
        status: stretch ? 'used' : 'pending',
        stretchIndex: stretch ? used.state : null,
        faceoffEventId: stretch?.faceoffEventId ?? null
      };
    });
    points.filter((point, index) => !usedPoints.has(index)).forEach(point => {
      resolvedAnchors[anchors.indexOf(point.anchor)].status = 'refused';
    });
    GameClockSyncUtils.flagRewatches(resolvedMarks, marks, timeline);
    return {segments: resolver.segments, marks: resolvedMarks, anchors: resolvedAnchors};
  }

  /**
   * The game clock at a tagger time, for the page's clock: running inside a stretch, stopped at its whistle until the
   * next drop.
   *
   * @param resolution - The session's resolution.
   * @param at - Tagger time, in milliseconds.
   * @param timeline - The stream's pauses and skips.
   */
  public static getClockState(resolution: SyncResolution, at: number, timeline: StreamEvent[]): GameClockState {
    const segment = [...(resolution?.segments ?? [])].reverse().find(item => item.from <= at);
    if (!segment) {
      return {state: 'unsynced', period: null, elapsed: null, stretchIndex: null, nextStretchIndex: null,
        confidence: 'unsynced'};
    }
    if (segment.waiting) {
      return {state: 'stopped', period: segment.period, elapsed: segment.start,
        stretchIndex: segment.stretchIndex === null ? null : segment.stretchIndex - 1,
        nextStretchIndex: segment.stretchIndex, confidence: segment.start === null ? 'unsynced' : 'estimated'};
    }
    if (segment.start === null) {
      return {state: 'running', period: segment.period, elapsed: null, stretchIndex: segment.stretchIndex,
        nextStretchIndex: null, confidence: 'unsynced'};
    }
    const confidence = segment.overran || segment.uncertain ? 'estimated' : segment.confidence;
    const elapsed = segment.start + (GameClockSyncUtils.toStreamTime(at, timeline) - segment.syncStream) / 1000;
    if (segment.end !== null && elapsed >= segment.end) {
      return {state: 'stopped', period: segment.period, elapsed: segment.end, stretchIndex: segment.stretchIndex,
        nextStretchIndex: segment.stretchIndex === null ? null : segment.stretchIndex + 1, confidence};
    }
    return {state: 'running', period: segment.period, elapsed: Math.max(elapsed, segment.start),
      stretchIndex: segment.stretchIndex, nextStretchIndex: null, confidence};
  }

  /**
   * Seconds from a clock like "12:47", or 0 when it can't be read.
   */
  public static getSeconds(clock: string): number {
    return StatsUtils.getTimeOnIceSeconds(clock);
  }

  private static startStretch(faceoff: Play, index: number): GameStretch {
    return {
      index,
      faceoffEventId: faceoff.eventId,
      period: faceoff.periodDescriptor.number,
      periodType: faceoff.periodDescriptor.periodType,
      start: GameClockSyncUtils.getSeconds(faceoff.timeInPeriod),
      end: null,
      stops: [],
      endsPeriod: false,
      isTvTimeout: false,
      faceoffZone: faceoff.details?.zoneCode,
      faceoffWinnerTeamId: faceoff.details?.eventOwnerTeamId
    };
  }

  private static addStop(stretch: GameStretch, play: Play): void {
    stretch.stops.push({
      eventId: play.eventId,
      type: play.typeDescKey,
      reason: play.details?.reason,
      secondaryReason: play.details?.secondaryReason,
      teamId: play.details?.eventOwnerTeamId
    });
    stretch.endsPeriod = stretch.endsPeriod || play.typeDescKey === 'period-end';
    stretch.isTvTimeout = stretch.isTvTimeout ||
        play.details?.reason === 'tv-timeout' || play.details?.secondaryReason === 'tv-timeout';
  }

  /**
   * An anchor with what it can be matched to: any stretch for a free drop, its faceoff for a pinned one, the stretches
   * its clock falls in for a clock check. An anchor that matches nothing gets no candidates and is left out.
   */
  private static toPoint(anchor: SyncAnchor, timeline: StreamEvent[], stretches: GameStretch[]): SyncPoint {
    const stream = GameClockSyncUtils.toStreamTime(anchor.at, timeline);
    if (anchor.kind === 'drop' && anchor.faceoffEventId == null) {
      return {anchor, type: 'free', stream, candidates: null};
    }
    if (anchor.faceoffEventId != null) {
      const index = stretches.findIndex(stretch => stretch.faceoffEventId === anchor.faceoffEventId);
      return {anchor, type: anchor.kind === 'locate' ? 'locate' : 'drop', stream,
        candidates: index >= 0 ? [index] : []};
    }
    const period = anchor.period;
    const elapsed = anchor.elapsed;
    if (period == null || elapsed == null) {
      return {anchor, type: anchor.kind === 'locate' ? 'locate' : 'clock', stream, candidates: []};
    }
    const candidates = anchor.kind === 'clock'
        ? stretches.filter(stretch => stretch.period === period && stretch.start <= elapsed &&
            (stretch.end === null || elapsed <= stretch.end)).map(stretch => stretch.index)
        : stretches.filter(stretch => stretch.period === period && Math.abs(stretch.start - elapsed) <= 1)
            .map(stretch => stretch.index);
    if (GameClockSyncUtils.isPastFeed(period, elapsed, stretches)) {
      candidates.push(stretches.length);
    }
    return {anchor, type: anchor.kind === 'locate' ? 'locate' : 'clock', stream, candidates};
  }

  /** Whether a clock comes after everything the feed has, so its faceoff isn't in the feed yet. */
  private static isPastFeed(period: number, elapsed: number, stretches: GameStretch[]): boolean {
    const last = stretches[stretches.length - 1];
    if (!last) {
      return true;
    }
    if (last.end === null) {
      return period > last.period;
    }
    return period > last.period || (period === last.period && elapsed >= last.end && !last.endsPeriod);
  }

  /**
   * Adds "rewatch" to marks made after a skip back, until the stream is past where it was skipped from: they may tag
   * a play that was already tagged.
   */
  private static flagRewatches(resolved: ResolvedMark[], marks: MarkPoint[], timeline: StreamEvent[]): void {
    timeline.filter((event): event is StreamSkip => event.kind === 'skip' && event.seconds < 0).forEach(skip => {
      const skippedFrom = GameClockSyncUtils.toStreamTime(skip.at, timeline) - skip.seconds * 1000;
      marks.filter(mark => mark.at >= skip.at && mark.stream < skippedFrom).forEach(mark => {
        const reasons = resolved[mark.inputIndex].reasons;
        if (!reasons.includes('rewatch')) {
          reasons.push('rewatch');
        }
      });
    });
  }

}

/**
 * One resolution: aligns the anchors to the stretches, then times the marks. Kept apart from GameClockSyncUtils so the
 * alignment's state stays in one place.
 */
class ClockResolver {

  /** The segments the marks were timed with, in the order they take effect. */
  public readonly segments: SyncSegment[] = [];

  private readonly stateCount: number;

  /** Used anchors that another state fits almost as well. */
  private readonly uncertainPoints = new Set<number>();

  /** Transition costs already worked out, by point and state pairs. */
  private readonly transitionCache = new Map<string, number | null>();

  constructor(private readonly points: SyncPoint[],
              private readonly marks: MarkPoint[],
              private readonly stretches: GameStretch[],
              private readonly settings: Required<SyncOptions>) {
    this.stateCount = stretches.length + ALIGNMENT.beyondStates;
  }

  /**
   * Picks the anchors to use and the state of each, for the lowest total cost. Returns the used anchors in time order.
   */
  public align(): UsedPoint[] {
    const count = this.points.length;
    if (!count) {
      return [];
    }
    const best: Map<number, PathNode>[] = this.points.map(() => new Map());
    for (let first = 0; first < count; first++) {
      const refused = this.refusalCost(-1, first);
      if (refused === null) {
        break;
      }
      this.statesOf(first, null).forEach(state => {
        const start = this.points[first].type === 'free' ? state * ALIGNMENT.skipCost : 0;
        this.relax(best[first], state, refused + start, -1, -1);
      });
    }
    for (let point = 0; point < count; point++) {
      best[point].forEach((node, state) => {
        for (let next = point + 1; next < count; next++) {
          const refused = this.refusalCost(point, next);
          if (refused === null) {
            break;
          }
          this.statesOf(next, {point, state}).forEach(nextState => {
            const cost = this.transitionCost(point, state, next, nextState);
            if (cost !== null) {
              this.relax(best[next], nextState, node.cost + refused + cost, point, state);
            }
          });
        }
      });
    }
    let end: {point: number; state: number; cost: number} = null;
    for (let point = count - 1; point >= 0; point--) {
      const refused = this.refusalCost(point, count);
      if (refused === null) {
        break;
      }
      best[point].forEach((node, state) => {
        const cost = node.cost + refused + this.endCost(point, state).cost;
        if (!end || cost < end.cost) {
          end = {point, state, cost};
        }
      });
    }
    const path: UsedPoint[] = [];
    if (end) {
      this.findUncertain(best, end.cost);
    }
    let point = end?.point ?? -1;
    let state = end?.state ?? -1;
    while (point >= 0) {
      path.unshift({point, state});
      const node = best[point].get(state);
      point = node.previousPoint;
      state = node.previousState;
    }
    return path;
  }

  /**
   * Finds the used anchors that another state fits almost as well, with a backward pass: the cheapest cost from each
   * point and state to the end. They're kept in uncertainPoints.
   */
  private findUncertain(best: Map<number, PathNode>[], optimum: number): void {
    const count = this.points.length;
    const after: Map<number, number>[] = this.points.map(() => new Map());
    for (let point = count - 1; point >= 0; point--) {
      best[point].forEach((node, state) => {
        const refusedEnd = this.refusalCost(point, count);
        let cost = refusedEnd === null ? Infinity : refusedEnd + this.endCost(point, state).cost;
        for (let next = point + 1; next < count; next++) {
          const refused = this.refusalCost(point, next);
          if (refused === null) {
            break;
          }
          this.statesOf(next, {point, state}).forEach(nextState => {
            const rest = after[next].get(nextState);
            const step = rest === undefined ? null : this.transitionCost(point, state, next, nextState);
            if (step !== null) {
              cost = Math.min(cost, refused + step + rest);
            }
          });
        }
        after[point].set(state, cost);
      });
    }
    best.forEach((nodes, point) => {
      const costs = [...nodes.entries()].map(([state, node]) => ({state, cost: node.cost + after[point].get(state)}));
      const chosen = costs.find(item => item.cost === Math.min(...costs.map(entry => entry.cost)));
      if (chosen && chosen.cost <= optimum &&
          costs.some(item => item.state !== chosen.state && item.cost < optimum + ALIGNMENT.uncertainMargin)) {
        this.uncertainPoints.add(point);
      }
    });
  }

  /**
   * Times every mark along the alignment, and builds the segments.
   *
   * @param path - The used anchors and their states, from align.
   * @param inputMarks - The marks in the input's order.
   */
  public resolveMarks(path: UsedPoint[], inputMarks: {id: string; at: number}[]): ResolvedMark[] {
    const resolved: ResolvedMark[] = inputMarks.map(mark => ({
      id: mark.id, at: mark.at, stretchIndex: null, period: null, elapsed: null, confidence: 'unsynced',
      reasons: ['no-sync']
    }));
    const pointSegments = path.map(used => ({...this.segmentOf(used.point, used.state),
      uncertain: this.uncertainPoints.has(used.point)}));
    // Marks before the first anchor are timed by it only when they're in its stretch, like play before a clock check.
    const firstFrom = path.length ? this.nextFrom(path[0].point, path[0].state) : null;
    this.marks.filter(mark => path.length && mark.at < this.points[path[0].point].anchor.at)
        .filter(mark => firstFrom !== null && pointSegments[0].start !== null && mark.stream >= firstFrom)
        .forEach(mark => resolved[mark.inputIndex] = this.timeMark(mark, pointSegments[0], []));
    path.forEach((used, index) => {
      const next = path[index + 1];
      const from = this.points[used.point].anchor.at;
      const until = next ? this.points[next.point].anchor.at : Infinity;
      const window = this.marks.filter(mark => mark.at >= from && mark.at < until);
      const segment = pointSegments[index];
      this.segments.push(segment);
      const nextSegment = next ? pointSegments[index + 1] : null;
      const inSegment: MarkPoint[] = [];
      const overflow: MarkPoint[] = [];
      window.forEach(mark => {
        const nextFrom = next ? this.nextFrom(next.point, next.state) : null;
        const belongsToNext = nextFrom !== null && mark.stream >= nextFrom;
        if (belongsToNext) {
          resolved[mark.inputIndex] = this.timeMark(mark, nextSegment, []);
        } else if (!segment.waiting && mark.stream < segment.syncStream - 500) {
          resolved[mark.inputIndex] = this.timeRewound(mark, segment);
        } else if (!segment.waiting && mark.stream <= this.runEnd(segment) + this.settings.graceMs) {
          inSegment.push(mark);
        } else {
          overflow.push(mark);
        }
      });
      const skips = next ? this.skipsBetween(used.point, used.state, next.point, next.state)
          : this.endCost(used.point, used.state).skips;
      if (skips > 0) {
        const nextSync = next ? this.syncOf(next.point, next.state) : Infinity;
        const placement = this.place(used.point, used.state, skips, overflow, nextSync);
        placement.drops.forEach(drop => {
          const guessed = this.guessedSegment(drop.state, drop.stream, drop.marks[0].at);
          this.segments.push(guessed);
          drop.marks.forEach(mark => resolved[mark.inputIndex] = this.timeMark(mark, guessed, ['missed-drop']));
        });
        const last = this.segments[this.segments.length - 1];
        placement.leftover.forEach(mark => resolved[mark.inputIndex] = this.timeLate(mark, last, segment));
      } else {
        overflow.forEach(mark => resolved[mark.inputIndex] = this.timeLate(mark, segment, segment));
      }
      if (segment.overran) {
        inSegment.forEach(mark => resolved[mark.inputIndex] = this.timeMark(mark, segment, ['overran']));
      } else {
        inSegment.forEach(mark => resolved[mark.inputIndex] = this.timeMark(mark, segment, []));
      }
    });
    resolved.forEach((mark, index) => mark.id = inputMarks[index].id);
    this.segments.sort((segmentA, segmentB) => segmentA.from - segmentB.from);
    return resolved;
  }

  /** Keeps the cheaper way to reach a state. Ties keep the first found, which uses the earlier anchors. */
  private relax(nodes: Map<number, PathNode>, state: number, cost: number, previousPoint: number,
                previousState: number): void {
    const current = nodes.get(state);
    if (!current || cost < current.cost) {
      nodes.set(state, {cost, previousPoint, previousState});
    }
  }

  /**
   * The cost of refusing every anchor between two used ones, or null when one of them can't be refused (a pinned
   * anchor) or there are too many.
   */
  private refusalCost(from: number, to: number): number | null {
    const between = this.points.slice(from + 1, to);
    if (between.length > ALIGNMENT.maxRefusals || between.some(point => point.type !== 'free')) {
      return null;
    }
    return between.length * ALIGNMENT.refusalCost;
  }

  /** The states a point can be in, after a previous one (or first, when previous is null). */
  private statesOf(point: number, previous: UsedPoint | null): number[] {
    const target = this.points[point];
    if (target.candidates) {
      return target.candidates;
    }
    const first = previous ? this.firstPending(previous.point, previous.state) : 0;
    const last = previous ? first + ALIGNMENT.maxSkips : this.stateCount - 1;
    const states: number[] = [];
    for (let state = first; state <= Math.min(last, this.stateCount - 1); state++) {
      states.push(state);
    }
    return states;
  }

  /** The first stretch still to be played after a point: its own for a locate, the next one otherwise. */
  private firstPending(point: number, state: number): number {
    return this.points[point].type === 'locate' ? state : state + 1;
  }

  /** How many stretches were played without a drop between two used points. */
  private skipsBetween(point: number, state: number, next: number, nextState: number): number {
    const pending = this.firstPending(point, state);
    if (nextState < pending) {
      return 0;
    }
    return nextState - pending;
  }

  /**
   * The cost of going from one used point to the next, or null when it's impossible: the next drop is sooner than the
   * play in between could have lasted.
   */
  private transitionCost(point: number, state: number, next: number, nextState: number): number | null {
    const key = point + ',' + state + ',' + next + ',' + nextState;
    if (!this.transitionCache.has(key)) {
      this.transitionCache.set(key, this.computeTransitionCost(point, state, next, nextState));
    }
    return this.transitionCache.get(key);
  }

  private computeTransitionCost(point: number, state: number, next: number, nextState: number): number | null {
    const from = this.points[point];
    const to = this.points[next];
    const pending = this.firstPending(point, state);
    if (to.type === 'free' && nextState < pending) {
      return null;
    }
    const isRestart = nextState < pending && !(to.type === 'clock' && nextState === state && from.type !== 'locate');
    if (isRestart) {
      return this.windowCost(point, state, next, nextState, 0);
    }
    const skips = this.skipsBetween(point, state, next, nextState);
    const sameStretch = to.type === 'clock' && nextState === state;
    if (!sameStretch && !this.fits(point, state, next, nextState, skips)) {
      if (to.type === 'free') {
        return null;
      }
      return ALIGNMENT.breakCost + this.windowCost(point, state, next, nextState, skips);
    }
    return this.windowCost(point, state, next, nextState, skips) + this.stoppageCost(point, state, next, nextState,
        skips, sameStretch);
  }

  /** The cost of the stoppage before the next point being too short to be real. */
  private stoppageCost(point: number, state: number, next: number, nextState: number, skips: number,
                       sameStretch: boolean): number {
    const from = this.points[point];
    if (sameStretch || skips > 0 || from.type === 'locate' || this.points[next].type === 'locate') {
      return 0;
    }
    const length = this.infoOf(state, from).length;
    if (length === Infinity) {
      return 0;
    }
    const stoppage = (this.syncOf(next, nextState) - this.syncOf(point, state)) / 1000 - length;
    const stretch = this.stretches[state];
    let cost = stoppage < ALIGNMENT.minStoppage ? ALIGNMENT.shortStoppageCost : 0;
    if (stretch?.isTvTimeout && stoppage < ALIGNMENT.minTvTimeout) {
      cost += ALIGNMENT.tvTimeoutCost;
    } else if (stretch && !stretch.isTvTimeout && !stretch.endsPeriod && !ClockResolver.mayStopLong(stretch) &&
        stoppage > ALIGNMENT.maxStoppage) {
      cost += ALIGNMENT.longStoppageCost;
    }
    return cost;
  }

  /** Whether a whistle can stop play for minutes: a challenge, a video review or an injury. */
  private static mayStopLong(stretch: GameStretch): boolean {
    return stretch.stops.some(stop => /chlg|review|video|injur/.test((stop.reason ?? '') + ' ' +
        (stop.secondaryReason ?? '')));
  }

  /** Whether the play from a point to the next fits in the time between them. */
  private fits(point: number, state: number, next: number, nextState: number, skips: number): boolean {
    const from = this.points[point];
    const ownLength = from.type === 'locate' ? 0 : this.infoOf(state, from).length;
    const pending = this.firstPending(point, state);
    let needed = ownLength;
    for (let skipped = pending; skipped < pending + skips; skipped++) {
      needed += this.infoOf(skipped, null).length;
    }
    if (needed === Infinity) {
      return skips === 0 && ownLength === Infinity;
    }
    const gap = this.syncOf(next, nextState) - (from.type === 'locate' ? from.stream : this.syncOf(point, state));
    return gap >= needed * 1000 - this.settings.toleranceMs * (skips + 1);
  }

  /** The cost of the marks between two used points: late marks, or the missed drops that explain them. */
  private windowCost(point: number, state: number, next: number, nextState: number, skips: number): number {
    const nextPoint = this.points[next];
    const nextSync = this.syncOf(next, nextState);
    const until = nextPoint.anchor.at;
    const overflow = this.overflowOf(point, state, until, this.nextFrom(next, nextState));
    if (skips === 0) {
      return overflow.length * ALIGNMENT.lateCost;
    }
    const placement = this.place(point, state, skips, overflow, nextSync);
    return skips * ALIGNMENT.skipCost + placement.leftover.length * ALIGNMENT.lateCost;
  }

  /** The cheapest way to account for the marks after the last used point. */
  private endCost(point: number, state: number): {cost: number; skips: number} {
    const overflow = this.overflowOf(point, state, Infinity, null);
    let best = {cost: overflow.length * ALIGNMENT.lateCost, skips: 0};
    if (!overflow.length) {
      return best;
    }
    const own = this.points[point].type === 'locate' ? 0 : this.infoOf(state, this.points[point]).length;
    const pending = this.firstPending(point, state);
    for (let skips = 1; skips <= ALIGNMENT.maxSkips && own !== Infinity; skips++) {
      const last = pending + skips - 1;
      if (last >= this.stretches.length || this.stretches[last].end === null) {
        break;
      }
      const placement = this.place(point, state, skips, overflow, Infinity);
      const cost = skips * ALIGNMENT.skipCost +
          placement.leftover.length * ALIGNMENT.lateCost;
      if (cost < best.cost) {
        best = {cost, skips};
      }
    }
    return best;
  }

  /**
   * The stream time from which marks before a point belong to its stretch: a little before a drop (the tag key was
   * quicker than Space), a little more before a clock check. Null after a locate, which has no clock.
   */
  private nextFrom(next: number, nextState: number): number | null {
    const target = this.points[next];
    if (target.type === 'locate') {
      return null;
    }
    const lead = target.type === 'clock' ? this.settings.graceMs : ALIGNMENT.earlyMs;
    return this.syncOf(next, nextState) - lead;
  }

  /**
   * The marks after a point that fall past its stretch's whistle (all of them after a locate), up to the next used
   * point. Marks timed by a following clock check, and marks rewound to before the drop, don't count.
   */
  private overflowOf(point: number, state: number, until: number, nextFrom: number | null): MarkPoint[] {
    const from = this.points[point];
    const sync = this.syncOf(point, state);
    const runEnd = from.type === 'locate' ? -Infinity
        : sync + this.infoOf(state, from).length * 1000 + this.settings.graceMs;
    return this.marks.filter(mark => mark.at >= from.anchor.at && mark.at < until &&
        !(nextFrom !== null && mark.stream >= nextFrom) &&
        (from.type === 'locate' || mark.stream >= sync - 500) &&
        mark.stream > runEnd);
  }

  /**
   * Places guessed drops for the stretches played without one, between a point's whistle and the next sync, so they
   * cover the overflowing marks: each just before its first mark, late enough to take in its last.
   */
  private place(point: number, state: number, skips: number, overflow: MarkPoint[], nextSync: number): Placement {
    const from = this.points[point];
    const pending = this.firstPending(point, state);
    let low = from.type === 'locate' ? from.stream
        : this.syncOf(point, state) + this.infoOf(state, from).length * 1000;
    const drops: Placement['drops'] = [];
    let next = 0;
    for (let skipped = pending; skipped < pending + skips; skipped++) {
      const length = this.infoOf(skipped, null).length * 1000;
      let remaining = 0;
      for (let later = skipped + 1; later < pending + skips; later++) {
        remaining += this.infoOf(later, null).length * 1000;
      }
      let drop = low;
      if (next < overflow.length) {
        const first = overflow[next].stream;
        let last = first;
        for (let index = next; index < overflow.length && overflow[index].stream <= first + length; index++) {
          last = overflow[index].stream;
        }
        drop = Math.min(Math.max(first - this.settings.estimatedLeadMs, last - length), first);
        drop = Math.max(low, Math.min(drop, nextSync - length - remaining));
      }
      const taken: MarkPoint[] = [];
      while (next < overflow.length && overflow[next].stream <= drop + length + this.settings.graceMs) {
        taken.push(overflow[next]);
        next++;
      }
      if (taken.length) {
        drops.push({state: skipped, stream: drop, marks: taken});
      }
      low = drop + length;
    }
    return {drops, leftover: overflow.slice(next)};
  }

  /** The stream time at which a point's stretch was at its start: the drop, or worked back from a clock check. */
  private syncOf(point: number, state: number): number {
    const target = this.points[point];
    if (target.type !== 'clock') {
      return target.stream;
    }
    const info = this.infoOf(state, target);
    return target.stream - (target.anchor.elapsed - info.start) * 1000;
  }

  /**
   * A state's stretch: from the feed, or for a faceoff past it, guessed from the last whistle (or given by a clock
   * check or locate).
   */
  private infoOf(state: number, point: SyncPoint | null): StateInfo {
    const stretch = this.stretches[state];
    if (stretch) {
      return {period: stretch.period, start: stretch.start, end: stretch.end,
        length: stretch.end === null ? Infinity : stretch.end - stretch.start, startKnown: true};
    }
    if (point && (point.type === 'clock' || point.type === 'locate') && point.anchor.elapsed != null) {
      return {period: point.anchor.period, start: point.anchor.elapsed, end: null, length: Infinity,
        startKnown: point.type === 'clock'};
    }
    const last = this.stretches[this.stretches.length - 1];
    if (state === this.stretches.length && !last) {
      return {period: 1, start: 0, end: null, length: Infinity, startKnown: false};
    }
    if (state === this.stretches.length && last.end !== null) {
      return {period: last.endsPeriod ? last.period + 1 : last.period, start: last.endsPeriod ? 0 : last.end,
        end: null, length: Infinity, startKnown: false};
    }
    return {period: null, start: null, end: null, length: Infinity, startKnown: false};
  }

  /** The segment a used point sets. */
  private segmentOf(point: number, state: number): SyncSegment {
    const target = this.points[point];
    const info = this.infoOf(state, target);
    const inFeed = state < this.stretches.length;
    let confidence: ClockConfidence = 'synced';
    if (info.start === null) {
      confidence = 'unsynced';
    } else if (!inFeed && !info.startKnown) {
      confidence = 'estimated';
    }
    return {
      stretchIndex: inFeed ? state : null,
      period: info.period,
      start: info.start,
      end: info.end,
      from: target.anchor.at,
      syncStream: this.syncOf(point, state),
      anchorId: target.anchor.id,
      confidence,
      waiting: target.type === 'locate',
      overran: false,
      uncertain: false
    };
  }

  /** A segment for a stretch whose drop was missed, started at a guessed stream time. */
  private guessedSegment(state: number, stream: number, from: number): SyncSegment {
    const info = this.infoOf(state, null);
    return {stretchIndex: state, period: info.period, start: info.start, end: info.end, from, syncStream: stream,
      anchorId: null, confidence: 'estimated', waiting: false, overran: false,
      uncertain: false};
  }

  /** The end of a segment's play, in stream time. */
  private runEnd(segment: SyncSegment): number {
    if (segment.end === null || segment.start === null) {
      return Infinity;
    }
    return segment.syncStream + (segment.end - segment.start) * 1000;
  }

  /** Times a mark with a segment, clamped to the segment's play. */
  private timeMark(mark: MarkPoint, segment: SyncSegment, reasons: SyncReviewReason[]): ResolvedMark {
    const all = [...reasons];
    let confidence = segment.confidence;
    if (segment.overran && !all.includes('overran')) {
      all.push('overran');
    }
    if (segment.uncertain) {
      all.push('uncertain-faceoff');
    }
    if (all.length && confidence === 'synced') {
      confidence = 'estimated';
    }
    if (segment.stretchIndex === null && segment.start !== null && !segment.waiting && confidence !== 'synced') {
      all.push('faceoff-not-in-feed');
    }
    if (segment.start === null) {
      return {id: null, at: mark.at, stretchIndex: segment.stretchIndex, period: segment.period, elapsed: null,
        confidence: 'unsynced', reasons: all.length ? all : ['faceoff-not-in-feed']};
    }
    const elapsed = Math.min(Math.max(segment.start + (mark.stream - segment.syncStream) / 1000, segment.start),
        segment.end ?? Infinity);
    return {id: null, at: mark.at, stretchIndex: segment.stretchIndex, period: segment.period, elapsed, confidence,
      reasons: all};
  }

  /**
   * Times a mark past its segment's whistle with no drop to explain it: at the whistle, flagged, and the segment is
   * marked as having run over. After a locate it has no clock.
   */
  private timeLate(mark: MarkPoint, segment: SyncSegment, owner: SyncSegment): ResolvedMark {
    if (segment.waiting) {
      return {id: null, at: mark.at, stretchIndex: segment.stretchIndex, period: segment.period, elapsed: null,
        confidence: 'unsynced', reasons: ['missed-drop']};
    }
    segment.overran = true;
    return this.timeMark(mark, segment, segment === owner ? ['overran'] : ['missed-drop', 'overran']);
  }

  /** Times a mark rewound to before its segment's drop: by an earlier segment it falls in, or at the faceoff. */
  private timeRewound(mark: MarkPoint, segment: SyncSegment): ResolvedMark {
    const earlier = [...this.segments].reverse().find(item => item !== segment && !item.waiting &&
        item.start !== null && mark.stream >= item.syncStream - 500 &&
        mark.stream <= this.runEnd(item) + this.settings.graceMs);
    if (earlier) {
      return this.timeMark(mark, earlier, []);
    }
    return {...this.timeMark(mark, segment, ['before-drop']), elapsed: segment.start};
  }
}
