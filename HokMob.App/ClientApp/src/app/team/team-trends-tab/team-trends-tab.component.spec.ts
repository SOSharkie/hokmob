import {ComponentFixture, TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {MatIconRegistry} from '@angular/material/icon';
import {DomSanitizer} from '@angular/platform-browser';
import {AppTestingModule} from '@shared/testing/app-testing.module';
import {registerLucideIcons} from '@shared/icons/lucide-icons';
import {derivedSeasonHistoryWithRepeatedGame, mockSeasonHistory} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';

import {TeamTrendsTabComponent} from './team-trends-tab.component';

describe('TeamTrendsTabComponent', () => {
  let component: TeamTrendsTabComponent;
  let fixture: ComponentFixture<TeamTrendsTabComponent>;
  let httpMock: HttpTestingController;

  /** The newest season's file, which the tab reads. */
  const historyUrl = 'assets/history/20262027-2.json';

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppTestingModule, TeamTrendsTabComponent]
    })
    .compileComponents();

    spyOn(console, 'error');
    registerLucideIcons(TestBed.inject(MatIconRegistry), TestBed.inject(DomSanitizer));
    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(TeamTrendsTabComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
    httpMock.verify();
  });

  function open(teamId: number): void {
    fixture.componentRef.setInput('teamId', teamId);
    fixture.detectChanges();
  }

  async function respond(body: unknown, options?: {status: number, statusText: string}): Promise<void> {
    httpMock.expectOne(historyUrl).flush(body, options);
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  }

  function texts(selector: string): string[] {
    return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll(selector))
        .map(element => element.textContent.trim());
  }

  it('should show three placeholder cards while the season loads', () => {
    open(6);
    expect(fixture.nativeElement.querySelectorAll('.placeholder').length).toBe(3);
    expect(fixture.nativeElement.querySelector('.range-placeholder')).not.toBeNull();
    httpMock.expectOne(historyUrl);
  });

  it("should show the team's three trends, unlinked and without its name", async () => {
    open(6);
    await respond(derivedSeasonHistoryWithRepeatedGame(2025021292, 5));
    expect(texts('.headline')).toEqual([
      'The Bruins have won 6 straight',
      'The Bruins are outscoring everyone',
      'The Bruins\' offense is surging'
    ]);
    expect(texts('.rank')).toEqual(['1', '2', '3']);
    expect(fixture.nativeElement.querySelector('a.trend-card')).toBeNull();
    expect(fixture.nativeElement.querySelector('.subject-name')).toBeNull();
    expect(texts('.trends-range')).toEqual(['Last two weeks, April 6 to 19']);
  });

  it('should link to every trend', async () => {
    open(6);
    await respond(derivedSeasonHistoryWithRepeatedGame(2025021292, 5));
    expect(fixture.nativeElement.querySelector('.all-trends-link').getAttribute('href')).toBe('/trends');
  });

  it("should say so when the team hasn't played in the two weeks", async () => {
    // Washington only played the fixture's November game
    open(15);
    await respond(mockSeasonHistory());
    expect(texts('.trends-message')).toEqual(['No trends: the Capitals haven\'t played in the last two weeks']);
  });

  it("should say so when the season can't be loaded", async () => {
    open(6);
    await respond('Not found', {status: 404, statusText: 'Not Found'});
    expect(component.hasError).toBeTrue();
    expect(texts('.trends-message')).toEqual(['The trends couldn\'t be loaded']);
  });

  it('should load another team from the same file', async () => {
    open(6);
    await respond(derivedSeasonHistoryWithRepeatedGame(2025021292, 5));
    open(1);
    // The service keeps the file, so there's no second request
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
    expect(texts('.headline')[0]).toBe('The Devils are winless in 6');
  });
});
