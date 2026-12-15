import {
  PendingTag,
  TagGrammarAction,
  TagGrammarContext,
  TagGrammarState,
  TagGrammarUtils
} from "@shared/utils/tag-grammar-utils";
import {TagEvent} from "@shared/models/tagging/tagging-session.model";

describe('TagGrammarUtils', () => {

  /** Calgary and Anaheim, the teams of game 2025020952. */
  const away = 20;
  const home = 24;

  /** A context at `now`, guessing the home team for every event. */
  function contextAt(now: number, changes: Partial<TagGrammarContext> = {}): TagGrammarContext {
    return {
      now,
      guessTeam: () => home,
      switchTeam: teamId => teamId === away ? home : away,
      hasLastTag: false,
      ...changes
    };
  }

  /** Presses keys one after another, a second apart from `start`, and collects every action. */
  function press(keys: string[], start: number = 1000, changes: Partial<TagGrammarContext> = {},
                 state: TagGrammarState = TagGrammarUtils.emptyState): {state: TagGrammarState; actions: TagGrammarAction[]} {
    const actions: TagGrammarAction[] = [];
    keys.forEach((key, index) => {
      const result = TagGrammarUtils.handleKey(state, key, contextAt(start + index * 1000, changes));
      state = result.state;
      actions.push(...result.actions);
    });
    return {state, actions};
  }

  function savedTags(actions: TagGrammarAction[]): PendingTag[] {
    return actions.filter(action => action.kind === 'save').map(action => (action as {tag: PendingTag}).tag);
  }

  describe('toKey', () => {
    function key(init: Partial<KeyboardEvent>): string {
      return TagGrammarUtils.toKey({key: '', code: '', shiftKey: false, ctrlKey: false, altKey: false,
        metaKey: false, ...init});
    }

    it('should name letters in upper case, with Shift ignored except for Shift+P', () => {
      expect(key({key: 'e', code: 'KeyE'})).toBe('E');
      expect(key({key: 'E', code: 'KeyE', shiftKey: true})).toBe('E');
      expect(key({key: 'p', code: 'KeyP'})).toBe('P');
      expect(key({key: 'P', code: 'KeyP', shiftKey: true})).toBe('Shift+P');
    });

    it('should name Space and Shift+Space', () => {
      expect(key({key: ' ', code: 'Space'})).toBe('Space');
      expect(key({key: ' ', code: 'Space', shiftKey: true})).toBe('Shift+Space');
    });

    it('should read digits from the number row and the number pad, but not shifted', () => {
      expect(key({key: '4', code: 'Digit4'})).toBe('4');
      expect(key({key: '8', code: 'Numpad8'})).toBe('8');
      expect(key({key: '$', code: 'Digit4', shiftKey: true})).toBeNull();
    });

    it('should name the control keys, brackets and ?', () => {
      ['Tab', 'Enter', 'Escape', 'Backspace', 'ArrowLeft', 'ArrowRight'].forEach(name =>
          expect(key({key: name, code: name})).toBe(name));
      expect(key({key: '[', code: 'BracketLeft'})).toBe('[');
      expect(key({key: '}', code: 'BracketRight', shiftKey: true})).toBe(']');
      expect(key({key: '?', code: 'Slash', shiftKey: true})).toBe('?');
    });

    it('should leave browser shortcuts and other keys alone', () => {
      expect(key({key: 'r', code: 'KeyR', ctrlKey: true})).toBeNull();
      expect(key({key: 'e', code: 'KeyE', metaKey: true})).toBeNull();
      expect(key({key: 'F5', code: 'F5'})).toBeNull();
      expect(TagGrammarUtils.toKey(null)).toBeNull();
    });
  });

  describe('handleKey', () => {
    it('should stamp the time on the event key and fill in the details after', () => {
      const {state, actions} = press(['E', 'C', '4', '8']);
      expect(actions).toEqual([]);
      expect(state.pending).toEqual({event: 'entry', at: 1000, type: 'carry', teamId: home, digits: '48',
        lastKeyAt: 4000});
    });

    it('should take the details in any order', () => {
      const {state} = press(['X', '7', 'Tab', 'P']);
      expect(state.pending.event).toBe('exit');
      expect(state.pending.type).toBe('pass');
      expect(state.pending.teamId).toBe(away);
      expect(state.pending.digits).toBe('7');
    });

    it('should save the pending tag on the next event key, which starts a new one at its own time', () => {
      const {state, actions} = press(['E', 'D', 'R', 'S']);
      expect(savedTags(actions).map(tag => [tag.event, tag.type, tag.at])).toEqual([['entry', 'dump', 1000]]);
      expect(state.pending.event).toBe('retrieval');
      expect(state.pending.type).toBe('won');
      expect(state.pending.at).toBe(3000);
    });

    it('should pass the tag being saved to the team guess', () => {
      const guessTeam = jasmine.createSpy('guessTeam').and.returnValue(away);
      press(['E', 'X'], 1000, {guessTeam});
      expect(guessTeam).toHaveBeenCalledWith('entry', null);
      expect(guessTeam.calls.mostRecent().args[0]).toBe('exit');
      expect(guessTeam.calls.mostRecent().args[1].event).toBe('entry');
    });

    it('should save with Enter and throw the tag away with Escape', () => {
      expect(savedTags(press(['M', 'Enter']).actions).length).toBe(1);
      const discarded = press(['E', 'C', 'Escape']);
      expect(discarded.actions).toEqual([]);
      expect(discarded.state.pending).toBeNull();
    });

    it('should only take the pending event\'s type keys', () => {
      // L is an exit's clear, not an entry type, and S a retrieval's
      const {state} = press(['E', 'L', 'S']);
      expect(state.pending.type).toBeNull();
      expect(press(['R', 'F']).state.pending.type).toBe('lost');
      expect(press(['X', 'F']).state.pending.type).toBe('failed');
    });

    it('should keep two digits for the number and start over on a third', () => {
      expect(press(['E', '4', '8', '1']).state.pending.digits).toBe('1');
    });

    it('should remove a digit with Backspace, then throw the pending tag away', () => {
      const oneDigit = press(['E', '4', '8', 'Backspace']);
      expect(oneDigit.state.pending.digits).toBe('4');
      const none = press(['E', '4', 'Backspace', 'Backspace']);
      expect(none.state.pending).toBeNull();
      expect(none.actions).toEqual([]);
    });

    it('should undo the last saved tag with Backspace when nothing is pending', () => {
      expect(press(['Backspace'], 1000, {hasLastTag: true}).actions).toEqual([{kind: 'undo'}]);
      expect(press(['Backspace']).actions).toEqual([]);
    });

    it('should move the pending tag with [ and ], or the last saved tag', () => {
      expect(press(['E', '[', '[']).state.pending.at).toBe(-1000);
      expect(press(['E', ']']).state.pending.at).toBe(2000);
      expect(press(['[', ']'], 1000, {hasLastTag: true}).actions).toEqual([
        {kind: 'nudge', ms: -1000}, {kind: 'nudge', ms: 1000}
      ]);
    });

    it('should mark a drop with Space, 3 seconds back with Shift+Space, and keep the pending tag', () => {
      const {state, actions} = press(['E', 'Space', 'Shift+Space']);
      expect(actions).toEqual([{kind: 'drop', at: 2000}, {kind: 'drop', at: 0}]);
      expect(state.pending.event).toBe('entry');
    });

    it('should tell the page about the stream\'s pauses and skips', () => {
      expect(press(['Shift+P', 'ArrowLeft', 'ArrowRight']).actions).toEqual([
        {kind: 'pause', at: 1000},
        {kind: 'skip', at: 2000, seconds: -10},
        {kind: 'skip', at: 3000, seconds: 10}
      ]);
    });

    it('should type a clock check after K and send it with the time of Enter', () => {
      const {state, actions} = press(['E', 'K', '1', '2', '4', '7', 'Enter']);
      expect(savedTags(actions).length).toBe(1);
      expect(actions[1]).toEqual({kind: 'clock-check', at: 7000, digits: '1247'});
      expect(state).toEqual(TagGrammarUtils.emptyState);
    });

    it('should edit, limit and cancel a clock check', () => {
      expect(press(['K', '2', '1', '2', '4', '7', '9']).state.clockDigits).toBe('21247');
      expect(press(['K', '1', '2', 'Backspace']).state.clockDigits).toBe('1');
      expect(press(['K', 'Backspace']).state.clockDigits).toBeNull();
      const cancelled = press(['K', '1', 'Escape']);
      expect(cancelled.state).toEqual(TagGrammarUtils.emptyState);
      expect(cancelled.actions).toEqual([]);
      expect(press(['K', 'Enter']).actions).toEqual([]);
    });

    it('should leave a clock check for an event key or a drop, which play doesn\'t wait for', () => {
      const tagged = press(['K', '1', 'E']);
      expect(tagged.state.clockDigits).toBeNull();
      expect(tagged.state.pending.event).toBe('entry');
      const dropped = press(['K', '1', 'Space']);
      expect(dropped.state.clockDigits).toBeNull();
      expect(dropped.actions).toEqual([{kind: 'drop', at: 3000}]);
    });

    it('should swallow other letters while a tag is pending, and let Tab never leave the page', () => {
      const pending = press(['E']).state;
      expect(TagGrammarUtils.handleKey(pending, 'Z', contextAt(2000)).handled).toBeTrue();
      expect(TagGrammarUtils.handleKey(TagGrammarUtils.emptyState, 'Tab', contextAt(2000)).handled).toBeTrue();
      expect(TagGrammarUtils.handleKey(TagGrammarUtils.emptyState, 'Z', contextAt(2000)).handled).toBeFalse();
      expect(TagGrammarUtils.handleKey(TagGrammarUtils.emptyState, null, contextAt(2000)).handled).toBeFalse();
    });

    it('should switch the cheat sheet with ?, even in a read-only tab, which takes nothing else', () => {
      expect(press(['?']).actions).toEqual([{kind: 'toggle-sheet'}]);
      const readOnly = press(['E', 'Space', '?'], 1000, {readOnly: true});
      expect(readOnly.state.pending).toBeNull();
      expect(readOnly.actions).toEqual([{kind: 'toggle-sheet'}]);
    });
  });

  describe('tick', () => {
    it('should save the pending tag 4 seconds after its last key', () => {
      const {state} = press(['E', 'C']);
      expect(TagGrammarUtils.tick(state, 5999).actions).toEqual([]);
      const saved = TagGrammarUtils.tick(state, 6000);
      expect(saved.state.pending).toBeNull();
      expect(savedTags(saved.actions).map(tag => tag.type)).toEqual(['carry']);
    });

    it('should do nothing without a pending tag', () => {
      expect(TagGrammarUtils.tick(TagGrammarUtils.emptyState, 1e9).actions).toEqual([]);
      expect(TagGrammarUtils.tick(null, 1e9).state).toEqual(TagGrammarUtils.emptyState);
    });
  });

  describe('getValidKeys', () => {
    it('should light the event and sync keys while idle, and undo only with a saved tag', () => {
      const idle = TagGrammarUtils.getValidKeys(TagGrammarUtils.emptyState, false);
      ['E', 'X', 'R', 'M', 'Space', 'Shift+Space', 'K', 'Shift+P', 'ArrowLeft', 'ArrowRight', '?'].forEach(key =>
          expect(idle.has(key)).withContext(key).toBeTrue());
      ['C', '4', 'Tab', 'Enter', 'Backspace'].forEach(key => expect(idle.has(key)).withContext(key).toBeFalse());
      expect(TagGrammarUtils.getValidKeys(TagGrammarUtils.emptyState, true).has('Backspace')).toBeTrue();
    });

    it('should light the pending event\'s types and the detail keys', () => {
      const pending = (event: TagEvent) => TagGrammarUtils.getValidKeys(press([event === 'exit' ? 'X' : 'R']).state, false);
      expect(pending('exit').has('L')).toBeTrue();
      expect(pending('exit').has('D')).toBeFalse();
      expect(pending('retrieval').has('S')).toBeTrue();
      ['4', 'Tab', 'Enter', 'Escape', '[', ']'].forEach(key => expect(pending('exit').has(key)).toBeTrue());
    });

    it('should light only the digits, Enter, Escape and Backspace during a clock check', () => {
      const keys = TagGrammarUtils.getValidKeys(press(['K']).state, true);
      expect(keys.has('7')).toBeTrue();
      expect(keys.has('Enter')).toBeTrue();
      expect(keys.has('E')).toBeFalse();
    });

    it('should light only ? in a read-only tab', () => {
      expect([...TagGrammarUtils.getValidKeys(TagGrammarUtils.emptyState, true, true)]).toEqual(['?']);
    });
  });

  it('should read the number typed', () => {
    expect(TagGrammarUtils.getSweater(press(['E', '0', '8']).state.pending)).toBe(8);
    expect(TagGrammarUtils.getSweater(press(['E']).state.pending)).toBeNull();
    expect(TagGrammarUtils.getSweater(null)).toBeNull();
    expect(TagGrammarUtils.getEvent('R')).toBe('retrieval');
    expect(TagGrammarUtils.getEvent('C')).toBeNull();
    expect(TagGrammarUtils.getType('entry', 'T')).toBe('chip');
    expect(TagGrammarUtils.getType('mark', 'C')).toBeNull();
  });

});
