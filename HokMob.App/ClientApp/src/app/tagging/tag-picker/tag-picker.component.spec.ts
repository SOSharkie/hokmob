import {CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';
import {AppTestingModule} from '@shared/testing/app-testing.module';
import {mockFutureScoreResponse, mockScoreResponse} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';
import {NhlGameService} from '@shared/services/nhl-game.service';
import {ScoreGame} from '@shared/models/nhl-web-api/score.model';
import {TagPickerComponent} from './tag-picker.component';

describe('TagPickerComponent', () => {
  let component: TagPickerComponent;
  let fixture: ComponentFixture<TagPickerComponent>;
  let getNhlGames: jasmine.Spy;

  function clearStorage(): void {
    Object.keys(localStorage).filter(key => key.startsWith('hokmob.tagging.')).forEach(key => localStorage.removeItem(key));
  }

  beforeEach(async () => {
    clearStorage();
    await TestBed.configureTestingModule({
      imports: [AppTestingModule],
      declarations: [TagPickerComponent],
      schemas: [CUSTOM_ELEMENTS_SCHEMA]
    }).compileComponents();
    getNhlGames = spyOn(TestBed.inject(NhlGameService), 'getNhlGames');
  });

  afterEach(() => {
    fixture.destroy();
    clearStorage();
  });

  /** Today has March 1's three finals, the day before only future games, and two days back none. */
  async function create(days: Promise<ScoreGame[]>[] = [
    Promise.resolve(mockScoreResponse().games), Promise.resolve(mockFutureScoreResponse().games), Promise.resolve([])
  ]): Promise<void> {
    days.forEach(day => day.catch(() => undefined));
    getNhlGames.and.returnValues(...days);
    fixture = TestBed.createComponent(TagPickerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  }

  function links(): string[] {
    return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.game-link'))
        .map(link => Array.from(link.children).map(part => part.textContent.trim()).join(' '));
  }

  it('should list the finished games of the last three days, latest first', async () => {
    await create();
    expect(getNhlGames).toHaveBeenCalledTimes(3);
    expect(component.recentGames.map(game => game.matchup)).toEqual(['CGY at ANA', 'WPG at SJS', 'VGK at PIT']);
    expect(links()).toContain('CGY at ANA Mar 1 Final 2-3');
    expect(fixture.nativeElement.querySelector('.game-link').getAttribute('href')).toBe('/tag/2025020952');
  });

  it('should list the games tagged in this browser first', async () => {
    localStorage.setItem('hokmob.tagging.index', JSON.stringify([
      {gameId: 2025020952, gameDate: '2026-03-01', awayTeamId: 20, homeTeamId: 24, tagCount: 42, updatedAt: 2}
    ]));
    await create();
    expect(links()[0]).toBe('CGY at ANA Mar 1, 2026 42 tags');
  });

  it('should show a placeholder while the scoreboards load, and say when they fail', async () => {
    await create([new Promise(() => undefined), Promise.resolve([]), Promise.resolve([])]);
    expect(fixture.nativeElement.querySelector('.list-placeholder')).not.toBeNull();
    fixture.destroy();

    await create([Promise.reject(new Error('502')), Promise.resolve([]), Promise.resolve([])]);
    expect(component.hasError).toBeTrue();
    expect(fixture.nativeElement.querySelector('.message').textContent).toContain("couldn't be loaded");
  });

  it('should say when no game has finished', async () => {
    await create([Promise.resolve([]), Promise.resolve([]), Promise.resolve([])]);
    expect(fixture.nativeElement.querySelector('.message').textContent).toContain('No finished games');
  });

  it('should open a game ID typed in', async () => {
    await create();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    component.setGameIdText('20250209');
    expect(component.isGameIdValid).toBeFalse();
    component.openGameId();
    expect(navigate).not.toHaveBeenCalled();
    component.setGameIdText(' 2025020952 ');
    component.openGameId();
    expect(navigate).toHaveBeenCalledWith(['/tag', '2025020952']);
  });

});
