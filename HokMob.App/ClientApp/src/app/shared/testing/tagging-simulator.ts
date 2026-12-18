import {GameStretch, SyncAnchor, StreamEvent, SyncInput, TimedMark} from "@shared/models/tagging/game-clock-sync.model";

/**
 * Slips to put in a simulated session, by stretch index.
 */
export interface SimulatedSlips {
  /** Space never pressed at these faceoffs. */
  missedDrops?: number[];
  /** No tags in these stretches (combine with missedDrops for a missed drop nobody could notice). */
  untagged?: number[];
  /** Space pressed a second time during these stretches. */
  doublePresses?: number[];
  /** The stream paused during play for `seconds`, with Shift+P. */
  reportedPauses?: {stretch: number; seconds: number}[];
  /** The stream paused during play for `seconds`, without Shift+P. */
  forgottenPauses?: {stretch: number; seconds: number}[];
  /** The stream skipped 10 seconds back during play (with ←), and the tags in those 10 seconds made again. */
  rewinds?: number[];
  /** Stoppages before these faceoffs cut to 2 seconds, like a replay scrubbed to the faceoff. */
  scrubbedStoppages?: number[];
  /** A replay with the commercial breaks cut: TV timeouts stop play for only 10 to 30 seconds. */
  cutBreaks?: boolean;
}

export interface SimulationOptions {
  seed?: number;
  /** The first and last stretch watched (default: all of them; an open one is played for 20 seconds). */
  first?: number;
  last?: number;
  slips?: SimulatedSlips;
}

/** Where a simulated tag really happened. */
export interface SimulatedTruth {
  stretchIndex: number;
  period: number;
  elapsed: number;
  /** Made again while rewatching after a rewind. */
  duplicate: boolean;
}

export interface SimulatedSession {
  input: SyncInput;
  /** Each tag's real clock, by mark id. */
  truth: Map<string, SimulatedTruth>;
  /** The Space presses, by the stretch they were pressed at (a double press has two). */
  dropsByStretch: Map<number, string[]>;
}

/** Tagger time of the simulated session's start. */
export const SIMULATION_START = 1_765_000_000_000;

/**
 * A simulated tagger for the clock sync: watches a real game's stretches on a stream, presses Space at each faceoff
 * and tags plays inside the stretches, each key 0.1 to 0.4 seconds after what it marks, with realistic stoppages and
 * commercial breaks in between. Slips are put in where asked. Seeded, so a session is the same every run.
 *
 * @param stretches - The game's stretches, from GameClockSyncUtils.buildStretches.
 * @param options - The seed, the stretches watched and the slips.
 */
export function simulateTagging(stretches: GameStretch[], options?: SimulationOptions): SimulatedSession {
  const random = seededRandom(options?.seed ?? 1);
  const slips = options?.slips ?? {};
  const between = (low: number, high: number) => low + (high - low) * random();
  const reaction = () => between(100, 400);
  const first = options?.first ?? 0;
  const last = options?.last ?? stretches.length - 1;

  const anchors: SyncAnchor[] = [];
  const marks: TimedMark[] = [];
  const timeline: StreamEvent[] = [];
  const truth = new Map<string, SimulatedTruth>();
  const dropsByStretch = new Map<number, string[]>();
  // Content time is the broadcast's own time; the tagger sees content `content` at `content + delay`.
  let content = 0;
  let delay = SIMULATION_START;
  let markCount = 0;

  for (let index = first; index <= last; index++) {
    const stretch = stretches[index];
    const previous = stretches[index - 1];
    const length = (stretch.end ?? stretch.start + 20) - stretch.start;
    let stoppage: number;
    if (index === first) {
      stoppage = 5000;
    } else if (slips.scrubbedStoppages?.includes(index)) {
      stoppage = 2000;
    } else if (previous?.endsPeriod) {
      stoppage = between(60000, 120000);
    } else if (previous?.isTvTimeout && slips.cutBreaks) {
      stoppage = between(10000, 30000);
    } else if (previous?.isTvTimeout) {
      stoppage = between(90000, 150000);
    } else {
      stoppage = between(8000, 40000);
    }
    content += stoppage;
    const dropContent = content;

    // What happens in the stretch, in content time: tags, and at most one interruption.
    const tagElapsed: number[] = [];
    if (!slips.untagged?.includes(index)) {
      const count = Math.max(slips.missedDrops?.includes(index) ? 1 : 0, Math.floor(between(0, 5)));
      for (let tag = 0; tag < count; tag++) {
        tagElapsed.push(stretch.start + between(0, length));
      }
      tagElapsed.sort((elapsedA, elapsedB) => elapsedA - elapsedB);
    }
    const pause = slips.reportedPauses?.find(item => item.stretch === index) ??
        slips.forgottenPauses?.find(item => item.stretch === index);
    const isReportedPause = !!slips.reportedPauses?.find(item => item.stretch === index);
    const rewinds = slips.rewinds?.includes(index) && length >= 14;
    const breakAt = pause ? stretch.start + between(0.2, 0.8) * length
        : rewinds ? stretch.start + between(12, length) : null;
    const extra = pause ? pause.seconds * 1000 : rewinds ? 10000 : 0;
    // A tag key can't be pressed in the same instant as the pause or rewind: the tagger presses one, then the other.
    const tags = breakAt === null ? tagElapsed
        : tagElapsed.filter(elapsed => elapsed < breakAt - 0.5 || elapsed >= breakAt);
    const contentOf = (elapsed: number) => dropContent + (elapsed - stretch.start) * 1000;
    const seenAt = (elapsed: number) =>
        contentOf(elapsed) + delay + (breakAt !== null && elapsed >= breakAt ? extra : 0);

    if (!slips.missedDrops?.includes(index)) {
      addDrop(index, seenAt(stretch.start) + reaction());
    }
    if (slips.doublePresses?.includes(index) && length >= 6) {
      addDrop(index, seenAt(stretch.start + between(2, length - 4)) + reaction());
    }
    if (breakAt !== null) {
      const breakSeen = contentOf(breakAt) + delay;
      if (pause && isReportedPause) {
        timeline.push({kind: 'pause', at: breakSeen, until: breakSeen + pause.seconds * 1000});
      } else if (rewinds) {
        timeline.push({kind: 'skip', at: breakSeen, seconds: -10});
      }
    }
    tags.forEach(elapsed => {
      addMark(index, stretch, elapsed, seenAt(elapsed) + reaction(), false);
      if (rewinds && elapsed < breakAt && elapsed >= breakAt - 10) {
        addMark(index, stretch, elapsed, contentOf(elapsed) + delay + 10000 + reaction(), true);
      }
    });

    delay += extra;
    content = contentOf(stretch.start + length);
  }

  function addDrop(index: number, at: number): void {
    const id = `a${anchors.length + 1}`;
    anchors.push({id, at, kind: 'drop'});
    dropsByStretch.set(index, [...(dropsByStretch.get(index) ?? []), id]);
  }

  function addMark(index: number, stretch: GameStretch, elapsed: number, at: number, duplicate: boolean): void {
    const id = `t${++markCount}`;
    marks.push({id, at});
    truth.set(id, {stretchIndex: index, period: stretch.period, elapsed, duplicate});
  }

  anchors.sort((anchorA, anchorB) => anchorA.at - anchorB.at);
  marks.sort((markA, markB) => markA.at - markB.at);
  return {input: {anchors, timeline, marks}, truth, dropsByStretch};
}

/** A small seeded random number generator (mulberry32), between 0 and 1. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
