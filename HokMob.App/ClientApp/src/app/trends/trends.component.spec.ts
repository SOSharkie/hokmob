import {CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {AppTestingModule} from '@shared/testing/app-testing.module';
import {
  derivedSeasonHistoryInProgress,
  derivedSeasonHistoryWithRepeatedGame,
  mockSeasonHistory
} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';
import {SeasonTrend} from '@shared/models/nhl-history/season-trend.model';

import {TrendsComponent} from './trends.component';

describe('TrendsComponent', () => {
  let component: TrendsComponent;
  let fixture: ComponentFixture<TrendsComponent>;
  let httpMock: HttpTestingController;

  /** The newest season's file, which the page reads. */
  const historyUrl = 'assets/history/20262027-2.json';

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppTestingModule],
      declarations: [TrendsComponent],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    })
    .compileComponents();

    spyOn(console, 'error');
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TrendsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    httpMock.verify();
  });

  async function respond(body: unknown, options?: {status: number, statusText: string}): Promise<void> {
    httpMock.expectOne(historyUrl).flush(body, options);
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  }

  function text(selector: string): string {
    return fixture.nativeElement.querySelector(selector)?.textContent.trim();
  }

  /** The trend cards of a column, by the column's title ID. */
  function cards(column: 'team-trends-title' | 'player-trends-title'): any[] {
    const section = fixture.nativeElement.querySelector('[aria-labelledby="' + column + '"]');
    return Array.from(section.querySelectorAll('app-trend-card'));
  }

  it('should show five placeholder cards a column, from one request, while the season loads', () => {
    expect(component.isLoading).toBeTrue();
    expect(cards('team-trends-title').length).toBe(5);
    expect(cards('player-trends-title').length).toBe(5);
    cards('team-trends-title').forEach(card => expect(card.loading).toBeTrue());
    expect(fixture.nativeElement.querySelector('.subtitle-placeholder')).not.toBeNull();
    // The rating and the trends share the file's request (httpMock.verify checks there's no other)
    httpMock.expectOne(historyUrl);
  });

  it("should show the season's team and player trends, ranked", async () => {
    await respond(derivedSeasonHistoryWithRepeatedGame(2025021292, 5));

    const teamCards = cards('team-trends-title');
    expect(teamCards.length).toBe(2);
    expect(teamCards.map(card => (card.trend as SeasonTrend).headline))
        .toEqual(['The Bruins have won 6 straight', 'The Devils are winless in 6']);
    expect(teamCards.map(card => card.rank)).toEqual([1, 2]);
    expect(teamCards[0].season).toBe(20262027);
    expect(teamCards[0].loading).toBeFalsy();

    const playerCards = cards('player-trends-title');
    expect(playerCards.length).toBe(5);
    expect(playerCards.map(card => (card.trend as SeasonTrend).name)).toContain('Jeremy Swayman');
    expect(fixture.nativeElement.querySelector('.trends-note')).not.toBeNull();
  });

  it('should say which two weeks a finished season ends with', async () => {
    await respond(derivedSeasonHistoryWithRepeatedGame(2025021292, 5));
    expect(text('.trends-subtitle')).toBe('The final two weeks of the 2026-27 regular season, April 6 to 19');
    expect(text('.through-label')).toBe('Through April 19');
  });

  it('should say a season in progress is, and name both months of two weeks across them', async () => {
    const history = derivedSeasonHistoryInProgress();
    history.throughDate = '2026-04-05';
    await respond(history);
    expect(text('.trends-subtitle')).toBe('The last two weeks of the 2026-27 regular season, March 23 to April 5');
  });

  it("should say so when the season can't be loaded", async () => {
    await respond('Not found', {status: 404, statusText: 'Not Found'});
    expect(component.hasError).toBeTrue();
    expect(text('.trends-message')).toBe("The season couldn't be loaded");
    expect(fixture.nativeElement.querySelector('app-trend-card')).toBeNull();
    expect(fixture.nativeElement.querySelector('.through-label')).toBeNull();
  });

  it('should say so when the season has no games yet', async () => {
    const history = mockSeasonHistory();
    [history.games, history.skaters, history.goalies].forEach(table =>
        Object.keys(table).forEach(field => (table as unknown as Record<string, unknown[]>)[field] = []));
    await respond(history);
    expect(text('.trends-message')).toBe('No trends yet: the season has no final games');
    expect(fixture.nativeElement.querySelector('app-trend-card')).toBeNull();
  });
});
