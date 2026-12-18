import {CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {AppTestingModule} from '@shared/testing/app-testing.module';
import {SyncBarComponent, SyncBarView} from './sync-bar.component';

describe('SyncBarComponent', () => {
  let fixture: ComponentFixture<SyncBarComponent>;

  /** Stopped at Calgary's icing in the first period of game 2025020952. */
  const stopped: SyncBarView = {
    awayAbbrev: 'CGY', homeAbbrev: 'ANA', awayScore: 1, homeScore: 0, periodLabel: 'P1', clock: '5:39',
    state: 'stopped', stateLabel: 'Stopped at 5:39', detail: 'icing · TV timeout, commercial break',
    hint: 'Space when the puck drops', confidence: 'synced'
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppTestingModule],
      declarations: [SyncBarComponent],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();
    fixture = TestBed.createComponent(SyncBarComponent);
  });

  afterEach(() => fixture.destroy());

  /** An element's text, its parts joined by spaces (the bar sets them apart with gaps). */
  function text(selector: string): string {
    const element: HTMLElement = fixture.nativeElement.querySelector(selector);
    const parts: Node[] = element ? Array.from(element.childNodes).filter(node => node.nodeType !== Node.COMMENT_NODE) : [];
    return parts.map(part => part.textContent.replace(/\s+/g, ' ').trim()).filter(part => part).join(' ');
  }

  it('should show the score, the clock, the state line and the confidence', () => {
    fixture.componentRef.setInput('view', stopped);
    fixture.detectChanges();
    expect(text('.score')).toBe('CGY 1 ANA 0');
    expect(text('.clock')).toBe('P1 5:39');
    expect(text('.state-line')).toBe('Stopped at 5:39 · icing · TV timeout, commercial break');
    expect(text('.hint-line')).toBe('Space when the puck drops');
    expect(text('.confidence')).toBe('synced');
    expect(fixture.nativeElement.querySelector('.sync-bar').classList).toContain('state-stopped');
  });

  it('should show a flash in place of the hint', () => {
    fixture.componentRef.setInput('view', stopped);
    fixture.componentRef.setInput('flash', "Play can't have reached the whistle yet");
    fixture.detectChanges();
    expect(text('.hint-line')).toBe("Play can't have reached the whistle yet");
    expect(fixture.nativeElement.querySelector('.hint-line').classList).toContain('flash');
  });

  it('should say when the clock isn\'t synced, without a detail', () => {
    fixture.componentRef.setInput('view', {...stopped, state: 'unsynced', stateLabel: 'Not synced', detail: '',
      periodLabel: '', clock: '--:--', confidence: 'unsynced'});
    fixture.detectChanges();
    expect(text('.confidence')).toBe('not synced');
    expect(text('.state-line')).toBe('Not synced');
    expect(fixture.nativeElement.querySelector('.confidence-unsynced')).not.toBeNull();
  });

  it('should show nothing without a view', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.sync-bar')).toBeNull();
  });

});
