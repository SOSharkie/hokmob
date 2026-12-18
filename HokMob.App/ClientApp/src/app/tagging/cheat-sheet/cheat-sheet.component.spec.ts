import {CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {AppTestingModule} from '@shared/testing/app-testing.module';
import {TagGrammarUtils} from '@shared/utils/tag-grammar-utils';
import {CheatSheetComponent} from './cheat-sheet.component';

describe('CheatSheetComponent', () => {
  let component: CheatSheetComponent;
  let fixture: ComponentFixture<CheatSheetComponent>;

  /** The grammar's valid keys with an entry pending. */
  function entryPendingKeys(): Set<string> {
    const pending = TagGrammarUtils.handleKey(TagGrammarUtils.emptyState, 'E', {
      now: 0, guessTeam: () => null, switchTeam: () => null, hasLastTag: true
    }).state;
    return TagGrammarUtils.getValidKeys(pending, true);
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppTestingModule],
      declarations: [CheatSheetComponent],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();
    fixture = TestBed.createComponent(CheatSheetComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  function render(inputs: Partial<CheatSheetComponent>): void {
    Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
  }

  function lines(): string[] {
    return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.sheet-line'))
        .map(line => Array.from<HTMLElement>(line.querySelectorAll('.cap, .label'))
            .map(part => part.textContent.trim()).join(' '));
  }

  function litLabels(): string[] {
    return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.sheet-item.lit .label'))
        .map(label => label.textContent.trim());
  }

  it('should show every key in five lines under 50 characters', () => {
    render({validKeys: TagGrammarUtils.getValidKeys(TagGrammarUtils.emptyState, false)});
    expect(lines().length).toBe(5);
    expect(lines()[0]).toBe('E entry C carry P pass D dump T chip F fail');
    lines().forEach(line => expect(line.length).withContext(line).toBeLessThan(50));
  });

  it('should light the events and sync keys while idle, and dim the types', () => {
    render({validKeys: TagGrammarUtils.getValidKeys(TagGrammarUtils.emptyState, false)});
    expect(litLabels()).toEqual(['entry', 'exit', 'retrieve', 'mark', 'drop', '3s ago', 'clock', 'pause', '±10s']);
  });

  it('should light only the pending event\'s types, with the detail keys', () => {
    render({validKeys: entryPendingKeys(), pendingEvent: 'entry'});
    const lit = litLabels();
    expect(lit).toContain('dump');
    expect(lit).toContain('player');
    expect(lit).toContain('team');
    // The exit's and retrieval's types share letters with the entry's, but aren't lit
    expect(lit).not.toContain('clear');
    expect(lit).not.toContain('won');
    expect(lit.filter(label => label === 'carry').length).toBe(1);
  });

  it('should press a lit key when clicked, and not a dimmed one', () => {
    render({validKeys: entryPendingKeys(), pendingEvent: 'entry'});
    const pressed: string[] = [];
    component.keyPress.subscribe((key: string) => pressed.push(key));
    const caps = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('.cap'));
    caps.find(cap => cap.textContent === 'T').click();
    caps.find(cap => cap.textContent === 'L').click();
    caps.find(cap => cap.textContent === '⇥').click();
    expect(pressed).toEqual(['T', 'Tab']);
    expect(caps.find(cap => cap.textContent === 'L').disabled).toBeTrue();
  });

  it('should pulse the drop key while the page waits for a drop', () => {
    render({validKeys: TagGrammarUtils.getValidKeys(TagGrammarUtils.emptyState, false), awaitingDrop: true});
    const pulsing = fixture.nativeElement.querySelectorAll('.sheet-item.pulse');
    expect(pulsing.length).toBe(1);
    expect(pulsing[0].textContent).toContain('drop');
  });

  it('should show one line with only the keys that matter at each step', () => {
    render({validKeys: TagGrammarUtils.getValidKeys(TagGrammarUtils.emptyState, true), brief: true});
    expect(lines().length).toBe(1);
    expect(litLabels()).toEqual(['entry', 'exit', 'retrieve', 'mark', 'drop', 'clock']);

    render({validKeys: entryPendingKeys(), pendingEvent: 'entry'});
    expect(litLabels()).toEqual(['carry', 'pass', 'dump', 'chip', 'fail', 'player', 'team', 'save', '✕']);

    const clockKeys = TagGrammarUtils.getValidKeys({pending: null, clockDigits: '12'}, true);
    render({validKeys: clockKeys, pendingEvent: null, isClockCheck: true});
    expect(litLabels()).toEqual(['player', 'save', '✕', 'undo']);
  });

  it('should ask to switch sizes when ? is clicked', () => {
    render({});
    const toggled = jasmine.createSpy('toggleSize');
    component.toggleSize.subscribe(toggled);
    fixture.nativeElement.querySelector('.size-toggle').click();
    expect(toggled).toHaveBeenCalled();
  });

});
