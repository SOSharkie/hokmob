import {TagEvent, TagType} from "@shared/models/tagging/tagging-session.model";

/**
 * A tag being built: its event key stamped the time, and the details follow while play goes on.
 */
export interface PendingTag {
  event: TagEvent;
  /** When the event key was pressed (moved by [ and ]). */
  at: number;
  type: TagType | null;
  teamId: number | null;
  /** The player number typed so far: up to two digits. */
  digits: string;
  /** When the last key went to it, for the auto-save after 4 seconds without one. */
  lastKeyAt: number;
}

/**
 * Where the key grammar is: a pending tag, a clock check being typed (clockDigits isn't null), or neither.
 */
export interface TagGrammarState {
  pending: PendingTag | null;
  /** The clock check's digits while one is being typed after K, null otherwise. */
  clockDigits: string | null;
}

/**
 * What a key asks the page to do. The grammar keeps only the pending tag and the clock check: the page applies these.
 * - save: store the pending tag.
 * - undo: delete the last saved tag.
 * - nudge: move the last saved tag `ms` (negative is earlier).
 * - drop: a puck drop at `at` (Shift+Space is 3 seconds before the press).
 * - clock-check: the clock read `digits` (time remaining, as the score bug shows it) at `at`.
 * - pause: the stream was paused or resumed at `at`.
 * - skip: the stream skipped `seconds` at `at`.
 * - toggle-sheet: switch the cheat sheet between its full and one line sizes.
 */
export type TagGrammarAction =
    {kind: 'save'; tag: PendingTag} |
    {kind: 'undo'} |
    {kind: 'nudge'; ms: number} |
    {kind: 'drop'; at: number} |
    {kind: 'clock-check'; at: number; digits: string} |
    {kind: 'pause'; at: number} |
    {kind: 'skip'; at: number; seconds: number} |
    {kind: 'toggle-sheet'};

/**
 * What the grammar needs from the page for a key.
 */
export interface TagGrammarContext {
  /** The tagger's clock at the key press. */
  now: number;
  /** The likely team for a new event, with the pending tag the key saves first (null when none). */
  guessTeam: (event: TagEvent, saving: PendingTag | null) => number | null;
  /** The team Tab switches a tag to from `teamId` (null when it has none). */
  switchTeam: (teamId: number | null) => number | null;
  /** Whether there's a saved tag for Backspace, [ and ] to work on. */
  hasLastTag: boolean;
  /** A read-only tab (another tab has the game open) takes only ?. */
  readOnly?: boolean;
}

export interface TagGrammarResult {
  state: TagGrammarState;
  actions: TagGrammarAction[];
  /** Whether the key meant something here, so the page stops the browser's own action (scrolling, focus moves). */
  handled: boolean;
}

/** A key the grammar understands, as toKey names it. */
export type TagKey = string;

/** The event keys, which always start a new tag. */
const EVENT_KEYS: Record<string, TagEvent> = {E: 'entry', X: 'exit', R: 'retrieval', M: 'mark'};

/** Each event's type keys. Event and type keys never share a letter, so a key always means one thing. */
const TYPE_KEYS: Record<TagEvent, Record<string, TagType>> = {
  entry: {C: 'carry', P: 'pass', D: 'dump', T: 'chip', F: 'failed'},
  exit: {C: 'carry', P: 'pass', L: 'clear', F: 'failed'},
  retrieval: {S: 'won', F: 'lost'},
  mark: {}
};

/** The sync and stream keys, which work whatever is pending. */
const SYNC_KEYS = ['Space', 'Shift+Space', 'K', 'Shift+P', 'ArrowLeft', 'ArrowRight'];

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * The tagging page's key grammar: the moment first, the details after. An event key (E, X, R, M) stamps the time and
 * starts a pending tag; type letters, player digits and Tab fill it in, in any order; the next event key, Enter or 4
 * seconds without a key saves it. K starts a clock check. Pure: the page applies the actions it returns. See "Key
 * grammar" in docs/tagging-page-plan.md.
 */
export class TagGrammarUtils {

  /** A pending tag is saved after this long without a key. */
  public static readonly autoSaveMs = 4000;

  /** Shift+Space marks a drop this long before the press. */
  public static readonly lateDropMs = 3000;

  /** [ and ] move a tag this much. */
  public static readonly nudgeMs = 1000;

  /** ← and → tell the page the stream skipped this many seconds. */
  public static readonly skipSeconds = 10;

  /** A clock check has at most this many digits: a period and four for the time. */
  public static readonly maxClockDigits = 5;

  public static readonly emptyState: TagGrammarState = {pending: null, clockDigits: null};

  /**
   * The grammar's name for a key press, or null for one it doesn't use (and any with Ctrl, Alt or Meta, so the
   * browser's shortcuts keep working). Letters are upper case, with Shift ignored except for Shift+P; digits come from
   * the number row (unshifted) and the number pad.
   *
   * @param event - The key press.
   */
  public static toKey(event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'>): TagKey {
    if (!event || event.ctrlKey || event.altKey || event.metaKey) {
      return null;
    }
    const code = event.code ?? '';
    const key = event.key ?? '';
    if (code === 'Space' || key === ' ') {
      return event.shiftKey ? 'Shift+Space' : 'Space';
    }
    if (/^Numpad[0-9]$/.test(code) || (/^Digit[0-9]$/.test(code) && !event.shiftKey)) {
      return code.charAt(code.length - 1);
    }
    if (code === 'BracketLeft' || key === '[') {
      return '[';
    }
    if (code === 'BracketRight' || key === ']') {
      return ']';
    }
    if (key === '?') {
      return '?';
    }
    if (['Tab', 'Enter', 'Escape', 'Backspace', 'ArrowLeft', 'ArrowRight'].includes(key)) {
      return key;
    }
    if (key === 'NumpadEnter' || code === 'NumpadEnter') {
      return 'Enter';
    }
    if (/^[a-z]$/i.test(key)) {
      const letter = key.toUpperCase();
      return letter === 'P' && event.shiftKey ? 'Shift+P' : letter;
    }
    return null;
  }

  /**
   * Applies a key to the grammar's state.
   *
   * @param state - The current state.
   * @param key - The key, from toKey.
   * @param context - The time, the team guess and what can be undone.
   */
  public static handleKey(state: TagGrammarState, key: TagKey, context: TagGrammarContext): TagGrammarResult {
    const current = state ?? TagGrammarUtils.emptyState;
    if (!key) {
      return {state: current, actions: [], handled: false};
    }
    if (key === '?') {
      return {state: current, actions: [{kind: 'toggle-sheet'}], handled: true};
    }
    if (context.readOnly) {
      return {state: current, actions: [], handled: key === 'Tab' || key === 'Space'};
    }
    if (current.clockDigits !== null) {
      const result = TagGrammarUtils.handleClockKey(current, key, context);
      if (result) {
        return result;
      }
    }
    const idle: TagGrammarState = {pending: current.pending, clockDigits: null};
    if (EVENT_KEYS[key]) {
      const event = EVENT_KEYS[key];
      const saving = idle.pending;
      const pending: PendingTag = {event, at: context.now, type: null, teamId: context.guessTeam(event, saving),
        digits: '', lastKeyAt: context.now};
      return {state: {pending, clockDigits: null}, actions: TagGrammarUtils.saveActions(saving), handled: true};
    }
    if (key === 'K') {
      return {state: {pending: null, clockDigits: ''}, actions: TagGrammarUtils.saveActions(idle.pending),
        handled: true};
    }
    const syncAction = TagGrammarUtils.syncAction(key, context.now);
    if (syncAction) {
      return {state: idle, actions: [syncAction], handled: true};
    }
    return idle.pending
        ? TagGrammarUtils.handlePendingKey(idle, key, context)
        : TagGrammarUtils.handleIdleKey(idle, key, context);
  }

  /**
   * Saves the pending tag once 4 seconds have gone by without a key. Called on the page's clock tick.
   *
   * @param state - The current state.
   * @param now - The tagger's clock.
   */
  public static tick(state: TagGrammarState, now: number): TagGrammarResult {
    const pending = state?.pending;
    if (pending && now - pending.lastKeyAt >= TagGrammarUtils.autoSaveMs) {
      return {state: {pending: null, clockDigits: state.clockDigits}, actions: [{kind: 'save', tag: pending}],
        handled: false};
    }
    return {state: state ?? TagGrammarUtils.emptyState, actions: [], handled: false};
  }

  /**
   * The keys that do something right now, for the cheat sheet to light.
   *
   * @param state - The current state.
   * @param hasLastTag - Whether there's a saved tag to undo or move.
   * @param readOnly - A read-only tab, which takes only ?.
   */
  public static getValidKeys(state: TagGrammarState, hasLastTag: boolean, readOnly: boolean = false): Set<TagKey> {
    const keys = new Set<TagKey>(['?']);
    if (readOnly) {
      return keys;
    }
    if (state?.clockDigits != null) {
      [...DIGITS, 'Enter', 'Escape', 'Backspace'].forEach(key => keys.add(key));
      return keys;
    }
    [...Object.keys(EVENT_KEYS), ...SYNC_KEYS].forEach(key => keys.add(key));
    const pending = state?.pending;
    if (pending) {
      Object.keys(TYPE_KEYS[pending.event]).forEach(key => keys.add(key));
      [...DIGITS, 'Tab', 'Enter', 'Escape', 'Backspace', '[', ']'].forEach(key => keys.add(key));
    } else if (hasLastTag) {
      ['Backspace', '[', ']'].forEach(key => keys.add(key));
    }
    return keys;
  }

  /**
   * The type a key gives an event, or null when it isn't one of the event's type keys.
   */
  public static getType(event: TagEvent, key: TagKey): TagType | null {
    return TYPE_KEYS[event]?.[key] ?? null;
  }

  /**
   * The event an event key starts, or null when it isn't one.
   */
  public static getEvent(key: TagKey): TagEvent | null {
    return EVENT_KEYS[key] ?? null;
  }

  /** The player number typed into a pending tag, or null without one. */
  public static getSweater(pending: PendingTag): number | null {
    return pending?.digits ? Number(pending.digits) : null;
  }

  /** A clock check's key, or null when the key leaves the clock check for the rest of the grammar. */
  private static handleClockKey(state: TagGrammarState, key: TagKey, context: TagGrammarContext): TagGrammarResult {
    const digits = state.clockDigits;
    if (DIGITS.includes(key)) {
      const next = digits.length < TagGrammarUtils.maxClockDigits ? digits + key : digits;
      return {state: {pending: null, clockDigits: next}, actions: [], handled: true};
    }
    if (key === 'Backspace') {
      return {state: {pending: null, clockDigits: digits ? digits.slice(0, -1) : null}, actions: [], handled: true};
    }
    if (key === 'Enter') {
      const actions: TagGrammarAction[] = digits ? [{kind: 'clock-check', at: context.now, digits}] : [];
      return {state: TagGrammarUtils.emptyState, actions, handled: true};
    }
    if (key === 'Escape') {
      return {state: TagGrammarUtils.emptyState, actions: [], handled: true};
    }
    if (EVENT_KEYS[key] || SYNC_KEYS.includes(key)) {
      return null;
    }
    return {state, actions: [], handled: true};
  }

  private static handlePendingKey(state: TagGrammarState, key: TagKey, context: TagGrammarContext): TagGrammarResult {
    const pending = state.pending;
    const type = TagGrammarUtils.getType(pending.event, key);
    const touched = (changes: Partial<PendingTag>): TagGrammarResult =>
        ({state: {pending: {...pending, ...changes, lastKeyAt: context.now}, clockDigits: null}, actions: [],
          handled: true});
    if (type) {
      return touched({type});
    }
    if (DIGITS.includes(key)) {
      return touched({digits: pending.digits.length >= 2 ? key : pending.digits + key});
    }
    switch (key) {
      case 'Tab':
        return touched({teamId: context.switchTeam(pending.teamId)});
      case 'Enter':
        return {state: TagGrammarUtils.emptyState, actions: [{kind: 'save', tag: pending}], handled: true};
      case 'Escape':
        return {state: TagGrammarUtils.emptyState, actions: [], handled: true};
      case 'Backspace':
        return pending.digits
            ? touched({digits: pending.digits.slice(0, -1)})
            : {state: TagGrammarUtils.emptyState, actions: [], handled: true};
      case '[':
      case ']':
        return touched({at: pending.at + (key === '[' ? -1 : 1) * TagGrammarUtils.nudgeMs});
      default:
        // Any other letter is swallowed, so a slip doesn't type into the page
        return {state, actions: [], handled: /^[A-Z]$/.test(key)};
    }
  }

  private static handleIdleKey(state: TagGrammarState, key: TagKey, context: TagGrammarContext): TagGrammarResult {
    if (key === 'Backspace' && context.hasLastTag) {
      return {state, actions: [{kind: 'undo'}], handled: true};
    }
    if ((key === '[' || key === ']') && context.hasLastTag) {
      return {state, actions: [{kind: 'nudge', ms: (key === '[' ? -1 : 1) * TagGrammarUtils.nudgeMs}], handled: true};
    }
    // Tab never moves the focus off the page, which would stop the keys reaching it
    return {state, actions: [], handled: key === 'Tab'};
  }

  private static syncAction(key: TagKey, now: number): TagGrammarAction {
    switch (key) {
      case 'Space':
        return {kind: 'drop', at: now};
      case 'Shift+Space':
        return {kind: 'drop', at: now - TagGrammarUtils.lateDropMs};
      case 'Shift+P':
        return {kind: 'pause', at: now};
      case 'ArrowLeft':
        return {kind: 'skip', at: now, seconds: -TagGrammarUtils.skipSeconds};
      case 'ArrowRight':
        return {kind: 'skip', at: now, seconds: TagGrammarUtils.skipSeconds};
      default:
        return null;
    }
  }

  private static saveActions(pending: PendingTag | null): TagGrammarAction[] {
    return pending ? [{kind: 'save', tag: pending}] : [];
  }

}
