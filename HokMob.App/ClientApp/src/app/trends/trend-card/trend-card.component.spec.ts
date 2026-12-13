import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MatIconRegistry} from '@angular/material/icon';
import {DomSanitizer} from '@angular/platform-browser';
import {AppTestingModule} from '@shared/testing/app-testing.module';
import {registerLucideIcons} from '@shared/icons/lucide-icons';
import {derivedSeasonHistoryWithRepeatedGame} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';
import {SeasonTrend, SeasonTrends} from '@shared/models/nhl-history/season-trend.model';
import {SeasonTrendsUtils} from '@shared/utils/season-trends-utils';
import {SeasonHistoryService} from '@shared/services/season-history.service';

import {TrendCardComponent} from './trend-card.component';

describe('TrendCardComponent', () => {
  let component: TrendCardComponent;
  let fixture: ComponentFixture<TrendCardComponent>;

  /** The fixture with NJD 0 @ BOS 4 played 5 more times. */
  function repeatedShutout(): SeasonTrends {
    const history = derivedSeasonHistoryWithRepeatedGame(2025021292, 5);
    return SeasonTrendsUtils.getTrends(history, SeasonHistoryService.rateSeason(history));
  }

  function playerTrend(name: string): SeasonTrend {
    return repeatedShutout().players.find(trend => trend.name === name);
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppTestingModule, TrendCardComponent]
    })
    .compileComponents();

    registerLucideIcons(TestBed.inject(MatIconRegistry), TestBed.inject(DomSanitizer));
    fixture = TestBed.createComponent(TrendCardComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
  });

  function show(trend: SeasonTrend, rank: number = 1): void {
    fixture.componentRef.setInput('trend', trend);
    fixture.componentRef.setInput('rank', rank);
    fixture.componentRef.setInput('season', 20252026);
    fixture.detectChanges();
  }

  function element(selector: string): HTMLElement {
    return fixture.nativeElement.querySelector(selector);
  }

  function all(selector: string): HTMLElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll(selector));
  }

  it("should show a team's trend and link to the team's trends tab", () => {
    show(repeatedShutout().teams[0], 1);
    expect(element('a.trend-card').getAttribute('href')).toBe('/team/6?tab=trends');
    expect(element('.rank').textContent.trim()).toBe('1');
    expect(element('.subject-name').textContent.trim()).toBe('Boston Bruins');
    expect(element('.headline').textContent.trim()).toBe('The Bruins have won 6 straight');
    expect(element('.detail').textContent.trim())
        .toBe('Outscoring opponents 24-0 in the run, and 6-0-1 on the season.');
    expect(element('.stat-value').textContent.trim()).toBe('6');
    expect(element('.stat-label').textContent.trim()).toBe('straight wins');
    expect(element('.direction').textContent.trim()).toBe('Hot');
    expect(element('a.trend-card').classList).not.toContain('down');
    expect(element('.avatar .team-logo').getAttribute('src')).toBe('assets/logos/boston.png');
    expect(element('.headshot')).toBeNull();
  });

  it("should show a team's results, with the streak's games highlighted and each game's score", () => {
    show(repeatedShutout().teams[0]);
    const results = all('.result');
    expect(results.map(result => result.textContent.trim())).toEqual(['OT', 'W', 'W', 'W', 'W', 'W', 'W']);
    expect(results.filter(result => result.classList.contains('in-trend')).length).toBe(6);
    expect(results[0].classList).toContain('overtime');
    expect(results[1].classList).toContain('win');
    // BOS 5 @ CAR 6 in overtime, then NJD 0 @ BOS 4
    expect(results[0].getAttribute('title')).toBe('Apr 7 @ CAR: OT 5-6');
    expect(results[1].getAttribute('title')).toBe('Apr 14 vs NJD: W 4-0');
    expect(element('.form-label').textContent).toContain('Last 7 games');
    expect(element('.bars')).toBeNull();
  });

  it('should mark a cold trend', () => {
    show(repeatedShutout().teams[1], 2);
    expect(element('a.trend-card').classList).toContain('down');
    expect(element('.direction').textContent.trim()).toBe('Cold');
    expect(all('.result.loss').length).toBe(6);
  });

  it("should show a player's headshot of the season's team, and link to the player", () => {
    const trend = playerTrend('David Pastrnak');
    show(trend);
    expect(element('a.trend-card').getAttribute('href')).toBe('/player/' + trend.playerId);
    expect(element('.headshot').getAttribute('src'))
        .toBe('https://assets.nhle.com/mugs/nhl/20252026/BOS/' + trend.playerId + '.png');
    expect(element('.player-detail').textContent.trim()).toBe('R · BOS');
    expect(element('.team-badge .team-logo').getAttribute('src')).toBe('assets/logos/boston.png');
  });

  it("should draw a player's bars from the bottom, the tallest at the full height", () => {
    show(playerTrend('David Pastrnak'));
    expect(element('.form-stat').textContent.trim()).toBe('Points');
    expect(component.bars.map(bar => bar.height)).toEqual([100, 50, 50, 50, 50, 50, 50]);
    expect(component.bars.every(bar => bar.bottom === 0 && !bar.isSigned)).toBeTrue();
    expect(all('.bar-value').map(value => value.textContent.trim())).toEqual(['2', '1', '1', '1', '1', '1', '1']);
    expect(all('.bar.in-trend').length).toBe(7);
    expect(all('.bar-box')[0].getAttribute('title')).toBe('Apr 7 @ CAR: 2 points');
  });

  it("should draw a team's goals as bars, with each game's score", () => {
    const history = derivedSeasonHistoryWithRepeatedGame(2025021292, 5);
    show(SeasonTrendsUtils.getTeamTrends(history, null, 6).trends.find(trend => trend.type === 'scoring'));
    expect(element('.form-stat').textContent.trim()).toBe('Goals for');
    expect(element('.results')).toBeNull();
    expect(all('.bar-value').map(value => value.textContent.trim())).toEqual(['5', '4', '4', '4', '4', '4', '4']);
    expect(component.bars.map(bar => bar.height)).toEqual([100, 80, 80, 80, 80, 80, 80]);
    expect(all('.bar-box')[0].getAttribute('title')).toBe('Apr 7 @ CAR: OT 5-6');
    expect(all('.bar-box')[1].getAttribute('title')).toBe('Apr 14 vs NJD: W 4-0');
  });

  it('should draw negative bars below the middle line', () => {
    show(playerTrend('Jeremy Swayman'));
    const [overtime, ...shutouts] = component.bars;
    expect(overtime.isSigned).toBeTrue();
    expect(overtime.game.value).toBeLessThan(0);
    expect(overtime.bottom + overtime.height).toBeCloseTo(50, 5);
    shutouts.forEach(bar => expect(bar.bottom).toBe(50));
    expect(all('.bar.negative').length).toBe(1);
    expect(all('.bar.positive').length).toBe(6);
  });

  it('should give a 0 bar a sliver, so the game still shows', () => {
    const trend = playerTrend('David Pastrnak');
    trend.form[1].value = 0;
    show(trend);
    expect(component.bars[1].height).toBeGreaterThan(0);
  });

  it('should show a rating stat in its rating color', () => {
    show({...playerTrend('David Pastrnak'), isRating: true, stat: '7.1'});
    const stat = element('.stat-value');
    expect(stat.classList).toContain('rating');
    expect(stat.style.backgroundColor).toBe('var(--rating-elite)');
  });

  it('should mark a steady trend, in neither color', () => {
    show({...repeatedShutout().teams[0], direction: 'steady'});
    const card = element('a.trend-card');
    expect(card.classList).toContain('steady');
    expect(card.classList).not.toContain('down');
    expect(element('.direction').textContent.trim()).toBe('Steady');
    expect(component.marker.icon).toBe('lucide:move-right');
    expect(element('.direction mat-icon').getAttribute('data-mat-icon-name')).toBe('move-right');
  });

  it('should leave out the link when told to', () => {
    fixture.componentRef.setInput('linked', false);
    show(repeatedShutout().teams[0]);
    expect(element('a')).toBeNull();
    expect(element('div.trend-card')).not.toBeNull();
    expect(element('.headline').textContent.trim()).toBe('The Bruins have won 6 straight');
  });

  it('should leave out the logo and name when told to, with Hot after the rank', () => {
    fixture.componentRef.setInput('showSubject', false);
    show(repeatedShutout().teams[0]);
    expect(element('.avatar')).toBeNull();
    expect(element('.subject-name')).toBeNull();
    expect(element('.trend-card').classList).toContain('no-subject');
    expect(element('.direction').textContent.trim()).toBe('Hot');
  });

  it('should show a placeholder while loading, without a link', () => {
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    expect(element('.placeholder')).not.toBeNull();
    expect(element('a')).toBeNull();
  });

  it('should show nothing without a trend', () => {
    fixture.detectChanges();
    expect(element('.trend-card')).toBeNull();
  });
});
