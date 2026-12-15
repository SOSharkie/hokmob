import {CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {AppTestingModule} from '@shared/testing/app-testing.module';
import {TagPadComponent} from './tag-pad.component';

describe('TagPadComponent', () => {
  let component: TagPadComponent;
  let fixture: ComponentFixture<TagPadComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppTestingModule],
      declarations: [TagPadComponent],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();
    fixture = TestBed.createComponent(TagPadComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => fixture.destroy());

  /** The pad's line, its parts joined by spaces (the page sets them apart with gaps). */
  function text(): string {
    return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.pending-line > *'))
        .map(part => part.textContent.replace(/\s+/g, ' ').trim()).join(' ');
  }

  it('should show the pending tag as it builds, in its team\'s color', () => {
    fixture.componentRef.setInput('view', {mode: 'pending', event: 'Entry', type: 'carry', teamAbbrev: 'ANA',
      teamColor: 'rgb(252, 76, 2)', sweater: '#17', playerName: 'Killorn', time: 'P1 19:55', quickPicks: []});
    fixture.detectChanges();
    expect(text()).toBe('▸ Entry ANA carry #17 Killorn P1 19:55');
    expect(fixture.nativeElement.querySelector('.team').style.color).toBe('rgb(252, 76, 2)');
  });

  it('should show what\'s missing from the pending tag', () => {
    fixture.componentRef.setInput('view', {mode: 'pending', event: 'Exit', type: null, teamAbbrev: null,
      sweater: null, time: null});
    fixture.detectChanges();
    expect(text()).toBe('▸ Exit team? type? #? --:--');
  });

  it('should offer the likely skaters as quick picks', () => {
    fixture.componentRef.setInput('view', {mode: 'pending', event: 'Entry', teamAbbrev: 'CGY',
      quickPicks: [{sweater: 91, name: 'Kadri'}, {sweater: 11, name: 'Backlund'}]});
    fixture.detectChanges();
    const picked: number[] = [];
    component.pickSweater.subscribe((sweater: number) => picked.push(sweater));
    const picks = fixture.nativeElement.querySelectorAll('.quick-pick');
    expect(Array.from<HTMLElement>(picks).map(pick => pick.textContent)).toEqual(['#91', '#11']);
    picks[1].click();
    expect(picked).toEqual([11]);
  });

  it('should show a clock check being typed', () => {
    fixture.componentRef.setInput('view', {mode: 'clock', clockCheck: 'P2 12:47'});
    fixture.detectChanges();
    expect(text()).toBe('K Clock P2 12:47 ⏎ when the clock shows it');
  });

  it('should show the last saved tag, or what to press, while idle', () => {
    fixture.componentRef.setInput('view', {mode: 'idle', last: 'Entry carry ANA #17 Killorn'});
    fixture.detectChanges();
    expect(text()).toBe('Saved: Entry carry ANA #17 Killorn');
    fixture.componentRef.setInput('view', {mode: 'idle', last: null});
    fixture.detectChanges();
    expect(text()).toBe('E, X, R or M at the moment it happens');
  });

});
