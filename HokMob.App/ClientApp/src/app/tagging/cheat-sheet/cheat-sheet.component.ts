import {ChangeDetectionStrategy, Component, EventEmitter, Input, Output} from '@angular/core';
import {TagEvent} from "@shared/models/tagging/tagging-session.model";
import {TagKey} from "@shared/utils/tag-grammar-utils";

/** A key cap: the text on it and the key it presses (null for one that only explains, like 0-9). */
export interface CheatSheetCap {
  text: string;
  key: TagKey | null;
}

/** A group of caps with their label, like "C carry" or "← → ±10s". */
export interface CheatSheetItem {
  caps: CheatSheetCap[];
  label: string;
  /** For type keys: the event whose types they are, so they're lit only while that event is pending. */
  event?: TagEvent;
  /** A cap that stands for every digit. */
  digits?: boolean;
  /** Shown in the one line sheet: while a tag of this event is pending, during a clock check, or while idle. */
  brief?: 'pending' | 'clock' | 'idle' | 'always';
}

/**
 * The tagging page's cheat sheet: every key in five lines under 50 characters, with the keys that work right now lit
 * and the rest dimmed, so it's also the "what next" prompt. Clicking a cap does what pressing its key does. ? switches
 * to one line with only the keys that matter right now. See "Cheat sheet" in docs/tagging-page-plan.md.
 */
@Component({
  selector: 'app-cheat-sheet',
  templateUrl: './cheat-sheet.component.html',
  styleUrls: ['./cheat-sheet.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class CheatSheetComponent {

  /** The five lines, each under 50 characters. */
  public static readonly lines: CheatSheetItem[][] = [
    [
      {caps: [{text: 'E', key: 'E'}], label: 'entry', brief: 'idle'},
      {caps: [{text: 'C', key: 'C'}], label: 'carry', event: 'entry', brief: 'pending'},
      {caps: [{text: 'P', key: 'P'}], label: 'pass', event: 'entry', brief: 'pending'},
      {caps: [{text: 'D', key: 'D'}], label: 'dump', event: 'entry', brief: 'pending'},
      {caps: [{text: 'T', key: 'T'}], label: 'chip', event: 'entry', brief: 'pending'},
      {caps: [{text: 'F', key: 'F'}], label: 'fail', event: 'entry', brief: 'pending'}
    ],
    [
      {caps: [{text: 'X', key: 'X'}], label: 'exit', brief: 'idle'},
      {caps: [{text: 'C', key: 'C'}], label: 'carry', event: 'exit', brief: 'pending'},
      {caps: [{text: 'P', key: 'P'}], label: 'pass', event: 'exit', brief: 'pending'},
      {caps: [{text: 'L', key: 'L'}], label: 'clear', event: 'exit', brief: 'pending'},
      {caps: [{text: 'F', key: 'F'}], label: 'fail', event: 'exit', brief: 'pending'}
    ],
    [
      {caps: [{text: 'R', key: 'R'}], label: 'retrieve', brief: 'idle'},
      {caps: [{text: 'S', key: 'S'}], label: 'won', event: 'retrieval', brief: 'pending'},
      {caps: [{text: 'F', key: 'F'}], label: 'lost', event: 'retrieval', brief: 'pending'},
      {caps: [{text: 'M', key: 'M'}], label: 'mark', brief: 'idle'}
    ],
    [
      {caps: [{text: '␣', key: 'Space'}], label: 'drop', brief: 'idle'},
      {caps: [{text: '⇧␣', key: 'Shift+Space'}], label: '3s ago'},
      {caps: [{text: 'K', key: 'K'}], label: 'clock', brief: 'idle'},
      {caps: [{text: '⇧P', key: 'Shift+P'}], label: 'pause'},
      {caps: [{text: '←', key: 'ArrowLeft'}, {text: '→', key: 'ArrowRight'}], label: '±10s'}
    ],
    [
      {caps: [{text: '0-9', key: null}], label: 'player', digits: true, brief: 'always'},
      {caps: [{text: '⇥', key: 'Tab'}], label: 'team', brief: 'pending'},
      {caps: [{text: '⏎', key: 'Enter'}], label: 'save', brief: 'always'},
      {caps: [{text: 'Esc', key: 'Escape'}], label: '✕', brief: 'always'},
      {caps: [{text: '⌫', key: 'Backspace'}], label: 'undo'},
      {caps: [{text: '[', key: '['}, {text: ']', key: ']'}], label: '±1s'}
    ]
  ];

  /** The keys that do something right now, from TagGrammarUtils.getValidKeys. */
  @Input() public validKeys: Set<TagKey> = new Set<TagKey>();

  /** The pending tag's event, which lights its row's types. */
  @Input() public pendingEvent: TagEvent | null = null;

  /** A clock check is being typed. */
  @Input() public isClockCheck: boolean = false;

  /** The clock is stopped or unsynced, so Space is what comes next: it pulses. */
  @Input() public awaitingDrop: boolean = false;

  /** The one line sheet. */
  @Input() public brief: boolean = false;

  /** A cap was clicked: the key it presses. */
  @Output() public keyPress = new EventEmitter<TagKey>();

  /** ? was clicked. */
  @Output() public toggleSize = new EventEmitter<void>();

  public get lines(): CheatSheetItem[][] {
    return CheatSheetComponent.lines;
  }

  /** The one line sheet's items: those lit that matter at this step. */
  public get briefItems(): CheatSheetItem[] {
    const step = this.isClockCheck ? 'clock' : this.pendingEvent ? 'pending' : 'idle';
    return CheatSheetComponent.lines.flat().filter(item => this.isLit(item) &&
        (item.brief === 'always' || item.brief === step || (step === 'clock' && item.caps[0].key === 'Backspace')));
  }

  /** Whether an item does something right now. */
  public isLit(item: CheatSheetItem): boolean {
    if (item.event && item.event !== this.pendingEvent) {
      return false;
    }
    if (item.digits) {
      return this.validKeys?.has('0');
    }
    return item.caps.some(cap => this.isCapLit(cap));
  }

  public isCapLit(cap: CheatSheetCap): boolean {
    return cap.key !== null && !!this.validKeys?.has(cap.key);
  }

  /** Whether an item is the drop key while the page waits for a drop. */
  public isPulsing(item: CheatSheetItem): boolean {
    return this.awaitingDrop && item.caps[0].key === 'Space' && this.isLit(item);
  }

  public press(cap: CheatSheetCap, item: CheatSheetItem): void {
    if (cap.key !== null && this.isLit(item) && this.isCapLit(cap)) {
      this.keyPress.emit(cap.key);
    }
  }

}
