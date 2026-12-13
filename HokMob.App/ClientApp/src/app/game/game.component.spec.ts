import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { Location } from '@angular/common';
import { By } from '@angular/platform-browser';
import { BehaviorSubject } from 'rxjs';
import dayjs from 'dayjs';
import { AppTestingModule } from '@shared/testing/app-testing.module';
import { GameBundle } from '@shared/models/nhl-web-api/game-bundle.model';
import { ClubScheduleSeason } from '@shared/models/nhl-web-api/club-schedule.model';
import { ClubStats } from '@shared/models/nhl-web-api/club-stats.model';
import { ScoreResponse } from '@shared/models/nhl-web-api/score.model';
import { NhlGameStateEnum } from '@shared/enums/nhl-game-state.enum';
import { NhlTeamLogoUtils } from '@shared/utils/nhl-team-logo-utils';
import { RouterExtensionService } from '@shared/services/router-extension.service';
import { ScrollDirectionService } from '@shared/services/scroll-direction.service';
import { MatDialog } from '@angular/material/dialog';
import { PlayerGameDialogComponent, PlayerGameDialogData } from '@app/game/player-game-dialog/player-game-dialog.component';
import { HighlightsDialogComponent } from '@app/game/highlights-dialog/highlights-dialog.component';
import { GoalHighlightDialogComponent } from '@app/game/goal-highlight-dialog/goal-highlight-dialog.component';
import {
  derivedIntermissionLanding,
  derivedLiveLanding,
  mockClubScheduleSeason,
  mockClubStats,
  mockEspnGameLink,
  mockGameBundle,
  mockGameLanding,
  mockLiveNstGameStats,
  mockNstGameStats,
  mockPlayoffScoreResponse,
  mockRegularSeasonScoreResponse,
  mockScoreResponse,
  mockSeasonHistory
} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';

import { GameComponent } from './game.component';

describe('GameComponent', () => {
  let component: GameComponent;
  let fixture: ComponentFixture<GameComponent>;
  let httpMock: HttpTestingController;
  let routeParams: BehaviorSubject<Params>;
  let scrollY: BehaviorSubject<number>;

  const endpoints: [string, keyof GameBundle][] =
      [['landing', 'landing'], ['play-by-play', 'playByPlay'], ['boxscore', 'boxscore'], ['right-rail', 'rightRail']];

  beforeEach(async () => {
    routeParams = new BehaviorSubject<Params>({});
    scrollY = new BehaviorSubject<number>(0);
    await TestBed.configureTestingModule({
      imports: [ AppTestingModule ],
      declarations: [ GameComponent ],
      providers: [
        {provide: ActivatedRoute, useValue: {params: routeParams}},
        {provide: ScrollDirectionService, useValue: {scrollY$: scrollY.asObservable()}}
      ],
      schemas: [ CUSTOM_ELEMENTS_SCHEMA ]
    })
    .compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    spyOn(console, 'error');
  });

  afterEach(() => {
    fixture.destroy();
    // Every finished game asks Natural Stat Trick for its expected goals and Corsi. Specs that don't check them leave
    // the request unanswered, and so do the season leaders' requests for their season's history file and the ESPN+
    // link requests of games of today shown on ESPN+.
    httpMock.match(request => request.url.startsWith('/api/nst/') || request.url.startsWith('assets/history/') ||
        request.url.startsWith('/api/espn/'));
    httpMock.verify();
  });

  function open(gameId: string): void {
    routeParams.next({id: gameId});
    fixture = TestBed.createComponent(GameComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  /** Answers the gamecenter requests with the bundle's responses, and with a server error for missing ones. */
  function flushBundle(gameId: string, bundle: Partial<GameBundle>): void {
    endpoints.forEach(([path, key]) => {
      const request = httpMock.expectOne(`/api/nhl/gamecenter/${gameId}/${path}`);
      if (bundle[key]) {
        request.flush(bundle[key]);
      } else {
        request.flush('Server error', {status: 500, statusText: 'Internal Server Error'});
      }
    });
  }

  /** Answers the team form request for a team's season with the schedule, or with a server error without one. */
  function flushClubSchedule(teamAbbrev: string, season: number, schedule?: ClubScheduleSeason): void {
    const request = httpMock.expectOne(`/api/nhl/club-schedule-season/${teamAbbrev}/${season}`);
    if (schedule) {
      request.flush(schedule);
    } else {
      request.flush('Server error', {status: 500, statusText: 'Internal Server Error'});
    }
  }

  /**
   * Answers the season leader requests of the future game 2026020056 (UTA @ BOS) for 2026-27, by default with the
   * teams' totals three games in, so the previous season isn't needed.
   */
  function flushSeasonLeaders(home: ClubStats = mockClubStats('BOS-20262027-2'),
                              away: ClubStats = mockClubStats('UTA-20262027-2')): void {
    httpMock.expectOne('/api/nhl/club-stats/BOS/20262027/2').flush(home);
    httpMock.expectOne('/api/nhl/club-stats/UTA/20262027/2').flush(away);
  }

  /** Answers the score request of a finished or playoff game with the response, or with a server error without one. */
  function flushScore(gameDate: string, response?: ScoreResponse): void {
    const request = httpMock.expectOne(`/api/nhl/score/${gameDate}`);
    if (response) {
      request.flush(response);
    } else {
      request.flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
    }
  }

  /**
   * Answers the Natural Stat Trick request of a finished game with its captured stats, or with the error status (404
   * when NST has none yet).
   */
  function flushAdvancedStats(gameId: string, errorStatus?: number): void {
    const request = httpMock.expectOne(`/api/nst/game/${gameId}`);
    if (errorStatus) {
      request.flush('Error', {status: errorStatus, statusText: 'Error'});
    } else {
      request.flush(mockNstGameStats(Number(gameId) as 2026020010 | 2025030414));
    }
  }

  /**
   * Moves a game that isn't over on by the seconds in a fakeAsync test, answering each 10s refresh with the bundle.
   */
  function refreshFor(gameId: string, bundle: GameBundle, seconds: number): void {
    for (let elapsed = 0; elapsed < seconds; elapsed += 10) {
      tick(10000);
      flushBundle(gameId, bundle);
      settleFakeAsync();
    }
  }

  /** Waits for pending service promises, then updates the view. */
  async function settle(): Promise<void> {
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  }

  /** Updates the view after flushed responses in a fakeAsync test. */
  function settleFakeAsync(): void {
    flushMicrotasks();
    fixture.detectChanges();
  }

  /** Fakes where the bottom of the page's game header is in the viewport (layout is stubbed in these specs). */
  function spyOnGameHeaderBottom(bottom: number): jasmine.Spy {
    return spyOn(element('.game-header'), 'getBoundingClientRect').and.returnValue({bottom} as DOMRect);
  }

  function element(selector: string): any {
    return fixture.nativeElement.querySelector(selector);
  }

  /** The normalized text of the first element matching the selector, or undefined if there is none. */
  function text(selector: string): string {
    return element(selector)?.textContent.replace(/\s+/g, ' ').trim();
  }

  it('should show the US national network ahead of the others', async () => {
    open('2025030414');
    const bundle = mockGameBundle(2025030414);
    bundle.landing.tvBroadcasts.reverse();
    flushBundle('2025030414', bundle);
    await settle();
    flushScore('2026-06-09');
    await settle();

    expect(text('.game-tv-container .info-label')).toBe('ABC');
  });

  it('should show ESPN+ for a game without a US national broadcast, except in the viewer\'s market', async () => {
    open('2025021057');
    const bundle = mockGameBundle(2025021057);
    // STL @ WPG without NHLN, so only TSN3 and FDSNMW
    bundle.landing.tvBroadcasts = bundle.landing.tvBroadcasts.filter(broadcast => broadcast.network !== 'NHLN');
    flushBundle('2025021057', bundle);
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    expect(text('.game-tv-container .info-label')).toBe('ESPN+');

    // The Sharks away get the away network, not WPG's TSN3
    component.landing.awayTeam.id = 28;
    fixture.detectChanges();
    expect(text('.game-tv-container .info-label')).toBe('FDSNMW');
  });

  it('should hide the TV network when the game has no broadcasts', async () => {
    open('2025030414');
    const bundle = mockGameBundle(2025030414);
    bundle.landing.tvBroadcasts = [];
    flushBundle('2025030414', bundle);
    await settle();
    flushScore('2026-06-09');
    await settle();

    expect(element('.game-tv-container')).toBeNull();
  });

  it('should load a real regulation game and show its header and game info', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();

    const landing = mockGameLanding(2025021057);
    expect(text('.league-info-label')).toBe('NHL Regular Season');
    expect(text('.info-label')).toBe('NHLN');
    expect(text('.game-venue-container')).toContain('Canada Life Centre');
    expect(text('.game-date-time')).toContain(dayjs(landing.startTimeUTC).format('MMMM D, YYYY, h:mm A'));
    // The time is its own span, which phones hide
    expect(text('.game-date-time .game-start-time')).toBe(', ' + dayjs(landing.startTimeUTC).format('h:mm A'));
    expect(text('.watch-link')).toBe('Highlights');
    expect(element('.watch-button').tagName).toBe('BUTTON');
    expect(component.highlightVideos.map(video => video.videoId)).toEqual(['6390989103112', '6390990355112']);
    expect(component.watchIcon).toBe('smart_display');
    expect(text('.games-label')).toBe('Games');
    expect(text('.game-load-error')).toBeUndefined();
    expect(component.leagueRouterLink).toBe('/standings');
    // Real links and buttons, so they work from the keyboard
    expect(element('a.league-info-container').getAttribute('href')).toBe('/standings');
    expect(element('.league-info .games-back-button').tagName).toBe('BUTTON');

    const headers = fixture.nativeElement.querySelectorAll('app-game-header');
    expect(headers.length).toBe(2);
    expect(headers[0].isDropdownHeader).toBeTrue();
    expect(headers[1].isDropdownHeader).toBeFalse();
    expect(headers[1].landing.id).toBe(2025021057);
    expect(headers[1].homeTeamLogo).toBe(NhlTeamLogoUtils.getTeamPrimaryLogo(landing.homeTeam.id));
    expect(headers[1].awayTeamLogo).toBe(NhlTeamLogoUtils.getTeamPrimaryLogo(landing.awayTeam.id));
    expect(headers[1].isIntermission).toBeFalse();
  });

  it('should drop the header down once the page scrolls past it, and pull it up again at the top', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    const dropdownHeader = element('.dropdown-header');
    expect(dropdownHeader.classList).not.toContain('header-show');

    const bottom = spyOnGameHeaderBottom(1);
    scrollY.next(100);
    expect(dropdownHeader.classList).not.toContain('header-show');

    bottom.and.returnValue({bottom: 0} as DOMRect);
    scrollY.next(101);
    expect(dropdownHeader.classList).toContain('header-show');

    bottom.and.returnValue({bottom: 1} as DOMRect);
    scrollY.next(0);
    expect(dropdownHeader.classList).not.toContain('header-show');
  });

  it('should drop the header down right away on a page that is already scrolled', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    spyOnGameHeaderBottom(0);
    scrollY.next(500);

    expect(element('.dropdown-header').classList).toContain('header-show');
  });

  it('should stop following the scroll position when it is destroyed', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    const dropdownHeader = element('.dropdown-header');

    fixture.destroy();
    spyOnGameHeaderBottom(0);
    scrollY.next(500);
    expect(dropdownHeader.classList).not.toContain('header-show');
  });

  it('should pass the scoring summary to the goal scorers', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    const scoring = element('app-goal-scorers').scoring;
    expect(scoring.map(period => period.goals.length)).toEqual([2, 0, 3]);
  });

  it('should pass the play-by-play to the momentum chart and event timelines', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    expect(element('app-momentum').playByPlay.plays.length).toBe(270);

    // One timeline in the main column for mobile, one beside it for desktop
    const timelines = fixture.nativeElement.querySelectorAll('app-mini-event-timeline');
    expect(timelines.length).toBe(2);
    timelines.forEach((timeline: any) => expect(timeline.playByPlay.id).toBe(2025021057));
    expect(element('.side-game app-mini-event-timeline').homeTeamLogo).toBe(NhlTeamLogoUtils.getTeamPrimaryLogo(52));
    expect(element('.side-game app-mini-event-timeline').awayTeamLogo).toBe(NhlTeamLogoUtils.getTeamPrimaryLogo(19));
  });

  it('should open the player dialog for an assist clicked in an event timeline', async () => {
    const openDialog = spyOn(GameComponent.prototype, 'openPlayerGameDialog');
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    // An assist click carries no event ID, so it always falls back to the player dialog
    fixture.debugElement.query(By.css('.side-game app-mini-event-timeline')).triggerEventHandler('playerClicked', {playerId: 8478398});
    expect(openDialog).toHaveBeenCalledWith(8478398);
  });

  it('should open the goal highlight dialog for a clicked goal with a posted clip', async () => {
    const openDialog = spyOn(TestBed.inject(MatDialog), 'open');
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    // Scheifele's goal (eventId 141), which has a real highlight clip
    fixture.debugElement.query(By.css('app-goal-scorers')).triggerEventHandler('scorerClicked', {playerId: 8476460, eventId: 141});
    expect(openDialog).toHaveBeenCalledWith(GoalHighlightDialogComponent, jasmine.objectContaining({
      data: {
        player: jasmine.objectContaining({playerId: 8476460, name: 'Mark Scheifele'}),
        video: {label: 'Highlight', videoId: '6390982926112',
          nhlUrl: 'https://nhl.com/video/stl-wpg-scheifele-scores-goal-against-jordan-binnington-6390982926112'}
      }
    }));
  });

  it('should open the player dialog when the clicked goal has no highlight clip yet', async () => {
    const openDialog = spyOn(TestBed.inject(MatDialog), 'open');
    const bundle = mockGameBundle(2025021057);
    const goal = bundle.landing.summary.scoring.flatMap(period => period.goals).find(item => item.eventId === 141);
    delete goal.highlightClip;
    delete goal.highlightClipSharingUrl;
    open('2025021057');
    flushBundle('2025021057', bundle);
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    fixture.debugElement.query(By.css('app-goal-scorers')).triggerEventHandler('scorerClicked', {playerId: 8476460, eventId: 141});
    expect(openDialog).toHaveBeenCalledWith(PlayerGameDialogComponent, jasmine.objectContaining({
      data: {
        player: jasmine.objectContaining({playerId: 8476460, name: 'Mark Scheifele'}),
        advancedStats: undefined,
        shots: component.shots
      }
    }));
  });

  it('should pass the rated players with full names, the head coaches and the team logos to the top players', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    const topPlayers = element('app-game-top-players');
    expect(topPlayers.homePlayers.length).toBe(20);
    expect(topPlayers.homePlayers.slice(0, 2).map(player => player.name)).toEqual(['Haydn Fleury', 'Mark Scheifele']);
    expect(topPlayers.awayPlayers[0].name).toBe('Dylan Holloway');
    expect(topPlayers.homeCoach).toBe('Scott Arniel');
    expect(topPlayers.awayCoach).toBe('Jim Montgomery');
    expect(topPlayers.homeTeamLogo).toBe(NhlTeamLogoUtils.getTeamPrimaryLogo(52));
    expect(topPlayers.awayTeamLogo).toBe(NhlTeamLogoUtils.getTeamPrimaryLogo(19));
  });

  it('should rate the players with the penalties they drew in the play-by-play', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    // Connor drew a tripping minor and Finley a holding-the-stick one; Scheifele drew none.
    const player = (playerId: number) => [...component.homePlayers, ...component.awayPlayers]
        .find(gamePlayer => gamePlayer.playerId === playerId);
    expect(player(8478398).ratingContext.penaltiesDrawn).toBe(1);
    expect(player(8482090).ratingContext.penaltiesDrawn).toBe(1);
    expect(player(8476460).ratingContext.penaltiesDrawn).toBe(0);
    expect(element('app-game-top-players').homePlayers.find(gamePlayer => gamePlayer.playerId === 8478398)
        .ratingContext.penaltiesDrawn).toBe(1);
  });

  it('should rate the players without penalties drawn when the play-by-play fails', async () => {
    open('2025021057');
    const bundle = mockGameBundle(2025021057);
    flushBundle('2025021057', {landing: bundle.landing, boxscore: bundle.boxscore, rightRail: bundle.rightRail});
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    const connor = component.homePlayers.find(gamePlayer => gamePlayer.playerId === 8478398);
    expect(connor.ratingContext.penaltiesDrawn).toBeUndefined();
  });

  it('should highlight the player hovered in the goal scorers or an event timeline in the top players', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    spyOn(window, 'matchMedia').and.returnValue({matches: true} as MediaQueryList);

    fixture.debugElement.query(By.css('app-goal-scorers')).triggerEventHandler('playerHovered', {playerId: 8476460, goalIndex: 0});
    fixture.detectChanges();
    expect(element('app-game-top-players').highlightedPlayer).toEqual({playerId: 8476460, goalIndex: 0});

    const timeline = fixture.debugElement.query(By.css('.side-game app-mini-event-timeline'));
    timeline.triggerEventHandler('playerHovered', {playerId: 8478398});
    fixture.detectChanges();
    expect(element('app-game-top-players').highlightedPlayer).toEqual({playerId: 8478398});

    timeline.triggerEventHandler('playerHovered', null);
    fixture.detectChanges();
    expect(element('app-game-top-players').highlightedPlayer).toBeNull();
  });

  it('should not highlight a hovered player on a device that cannot hover', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    spyOn(window, 'matchMedia').and.returnValue({matches: false} as MediaQueryList);

    fixture.debugElement.query(By.css('app-goal-scorers')).triggerEventHandler('playerHovered', {playerId: 8476460, goalIndex: 0});
    fixture.detectChanges();
    expect(element('app-game-top-players').highlightedPlayer).toBeNull();
  });

  it('should pass the right-rail team stats and team IDs to the game stats', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    const gameStats = element('app-game-stats');
    expect(gameStats.teamGameStats.find(stat => stat.category === 'hits')).toEqual({category: 'hits', awayValue: 13, homeValue: 26});
    expect(gameStats.homeTeamId).toBe(52);
    expect(gameStats.awayTeamId).toBe(19);
    expect(gameStats.homeTeamLogo).toBe(NhlTeamLogoUtils.getTeamPrimaryLogo(52));
    // No team form for a finished game
    expect(element('app-team-form')).toBeNull();
  });

  it('should open the player dialog with the game stats of the clicked player', async () => {
    const openDialog = spyOn(TestBed.inject(MatDialog), 'open');
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    fixture.debugElement.query(By.css('app-game-top-players')).triggerEventHandler('playerClicked', 8476412);
    expect(openDialog).toHaveBeenCalledWith(PlayerGameDialogComponent, jasmine.objectContaining({
      panelClass: 'mobile-dialog-panel',
      data: {
        player: jasmine.objectContaining({name: 'Jordan Binnington', teamId: 19, hokmobRating: 4.8}),
        advancedStats: undefined,
        shots: component.shots
      }
    }));
    expect(component.shots.length).toBe(47);
  });

  it('should show the shot map, and open the dialogs of its shooters and goals', async () => {
    const openDialog = spyOn(TestBed.inject(MatDialog), 'open');
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    const shotMap = element('app-shot-map');
    expect(shotMap.playByPlay.id).toBe(2025021057);
    expect(shotMap.scoring.map(period => period.goals.length)).toEqual([2, 0, 3]);
    expect(shotMap.homeTeamLogo).toBe(NhlTeamLogoUtils.getTeamPrimaryLogo(52));
    expect(shotMap.awayTeamLogo).toBe(NhlTeamLogoUtils.getTeamPrimaryLogo(19));
    // Right below the game stats
    expect(element('app-game-stats').parentElement.nextElementSibling.querySelector('app-shot-map')).toBe(shotMap);

    const shotMapDebug = fixture.debugElement.query(By.css('app-shot-map'));
    shotMapDebug.triggerEventHandler('playerClicked', 8476460);
    expect(openDialog).toHaveBeenCalledWith(PlayerGameDialogComponent, jasmine.objectContaining({
      data: {player: jasmine.objectContaining({name: 'Mark Scheifele'}), advancedStats: undefined, shots: component.shots}
    }));
    const goal = mockGameLanding(2025021057).summary.scoring[0].goals[0];
    shotMapDebug.triggerEventHandler('goalClicked', {playerId: goal.playerId, eventId: goal.eventId});
    expect(openDialog).toHaveBeenCalledWith(GoalHighlightDialogComponent, jasmine.anything());
  });

  it("should give the shots Natural Stat Trick's xG once its stats load, for the shot map and player dialog", async () => {
    open('2026020010');
    flushBundle('2026020010', mockGameBundle(2026020010));
    await settle();
    expect(component.shots.length).toBe(50);
    expect(component.shots.some(shot => shot.expectedGoals != null)).toBeFalse();
    expect(element('app-shot-map').advancedStats).toBeUndefined();

    flushScore('2026-10-01');
    flushAdvancedStats('2026020010');
    await settle();
    expect(element('app-shot-map').advancedStats.gameId).toBe(2026020010);
    // Every shot but Guentzel's from behind the net and Shesterkin's empty net goal
    expect(component.shots.filter(shot => shot.expectedGoals != null).length).toBe(48);
  });

  it('should keep the shots without xG when Natural Stat Trick fails', async () => {
    open('2026020010');
    flushBundle('2026020010', mockGameBundle(2026020010));
    await settle();
    flushScore('2026-10-01');
    flushAdvancedStats('2026020010', 503);
    await settle();
    expect(component.shots.length).toBe(50);
    expect(component.shots.some(shot => shot.expectedGoals != null)).toBeFalse();
    expect(element('app-shot-map')).not.toBeNull();
  });

  it('should pass the expected goals and Corsi of a real finished game to the game stats and player dialog', async () => {
    const openDialog = spyOn(TestBed.inject(MatDialog), 'open');
    open('2026020010');
    flushBundle('2026020010', mockGameBundle(2026020010));
    await settle();
    flushScore('2026-10-01');
    flushAdvancedStats('2026020010');
    await settle();

    const advancedStats = element('app-game-stats').advancedStats;
    expect(advancedStats.homeTeam.name).toBe('Rangers');
    expect(advancedStats.homeTeam.expectedGoalsFor).toBe(4.85);
    expect(advancedStats.awayTeam.corsiFor).toBe(63);

    // Marcus Pettersson (NYR)
    fixture.debugElement.query(By.css('app-game-top-players')).triggerEventHandler('playerClicked', 8477969);
    expect(openDialog).toHaveBeenCalledWith(PlayerGameDialogComponent, jasmine.objectContaining({
      data: {
        player: jasmine.objectContaining({name: 'Marcus Pettersson'}),
        advancedStats: jasmine.objectContaining({playerId: 8477969, individualExpectedGoals: 0.66, corsiFor: 16}),
        shots: component.shots
      }
    }));

    // A goalie has none: Igor Shesterkin
    openDialog.calls.reset();
    component.openPlayerGameDialog(8478048);
    expect(openDialog.calls.mostRecent().args[1].data).toEqual({
      player: jasmine.objectContaining({name: 'Igor Shesterkin'}),
      advancedStats: undefined,
      shots: component.shots
    });
  });

  [404, 503].forEach(errorStatus => {
    it(`should show the game stats and player dialog without expected goals when NST answers ${errorStatus}`, async () => {
      const openDialog = spyOn(TestBed.inject(MatDialog), 'open');
      open('2026020010');
      flushBundle('2026020010', mockGameBundle(2026020010));
      await settle();
      flushScore('2026-10-01');
      flushAdvancedStats('2026020010', errorStatus);
      await settle();

      expect(component.advancedStats).toBeUndefined();
      expect(element('app-game-stats')).not.toBeNull();
      expect(element('app-game-stats').advancedStats).toBeUndefined();
      component.openPlayerGameDialog(8477969);
      expect((openDialog.calls.mostRecent().args[1].data as PlayerGameDialogData).advancedStats).toBeUndefined();
    });
  });

  it('should not open the player dialog for a player without game stats', async () => {
    const openDialog = spyOn(TestBed.inject(MatDialog), 'open');
    open('2025021057');
    flushBundle('2025021057', {...mockGameBundle(2025021057), boxscore: undefined});
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    component.openPlayerGameDialog(8476460);
    expect(openDialog).not.toHaveBeenCalled();
    expect(element('app-game-top-players')).toBeNull();
  });

  it('should load the highlights but no series status of a finished game, and not poll it', fakeAsync(() => {
    open('2025020952');
    flushBundle('2025020952', mockGameBundle(2025020952));
    settleFakeAsync();
    flushScore('2026-03-01', mockScoreResponse());
    settleFakeAsync();
    expect(text('.game-venue-container')).toContain('Honda Center');
    expect(component.seriesStatus).toBeUndefined();
    expect(component.highlightsPath).toBe('/video/cgy-at-ana-recap-6390250506112');
    flushAdvancedStats('2025020952', 404);
    settleFakeAsync();
    tick(30000);
    httpMock.expectNone(() => true);
  }));

  it('should load the series status of a real playoff game', async () => {
    open('2025030414');
    flushBundle('2025030414', mockGameBundle(2025030414));
    await settle();
    expect(text('.league-info-label')).toBe('NHL Playoffs');
    expect(component.leagueRouterLink).toBe('/playoffs');

    httpMock.expectOne('/api/nhl/score/2026-06-09').flush(mockPlayoffScoreResponse());
    await settle();
    expect(text('.league-info-label')).toBe('Stanley Cup Final: Tied 2-2');
    expect(element('.watch-button').tagName).toBe('BUTTON');
    expect(text('.info-label')).toBe('ABC');
    expect(element('.game-header app-game-header').seriesStatus)
        .toEqual(jasmine.objectContaining({seriesLetter: 'O', gameNumberOfSeries: 4}));
  });

  it('should keep the playoff label without a series status when the score request fails', async () => {
    open('2025030414');
    flushBundle('2025030414', mockGameBundle(2025030414));
    await settle();
    httpMock.expectOne('/api/nhl/score/2026-06-09').flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
    await settle();
    expect(text('.league-info-label')).toBe('NHL Playoffs');
    expect(component.seriesStatus).toBeUndefined();
    expect(text('.watch-link')).toBe('NHL.com Game Center');
    expect(element('.watch-button').getAttribute('href')).toBe('https://www.nhl.com/gamecenter/2025030414');
  });

  it('should play the highlights of a real finished game in the highlights dialog', async () => {
    const openDialog = spyOn(TestBed.inject(MatDialog), 'open');
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    element('.watch-button').click();
    expect(openDialog).toHaveBeenCalledWith(HighlightsDialogComponent, jasmine.objectContaining({
      data: {
        subtitle: 'STL at WPG',
        videos: [
          {label: 'Recap', videoId: '6390989103112', nhlUrl: 'https://www.nhl.com/video/stl-at-wpg-recap-6390989103112'},
          {label: 'Condensed Game', videoId: '6390990355112',
            nhlUrl: 'https://www.nhl.com/video/stl-at-wpg-condensed-game-6390990355112'}
        ]
      }
    }));
  });

  it('should play only the condensed game of a finished game without a recap', async () => {
    const response = mockRegularSeasonScoreResponse();
    delete response.games[0].threeMinRecap;
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', response);
    await settle();
    expect(text('.watch-link')).toBe('Highlights');
    expect(element('.watch-button').tagName).toBe('BUTTON');
    expect(component.highlightVideos.map(video => video.label)).toEqual(['Condensed Game']);
  });

  it('should link the highlights on NHL.com when their paths have no video ID', async () => {
    const openDialog = spyOn(TestBed.inject(MatDialog), 'open');
    const response = mockRegularSeasonScoreResponse();
    response.games[0].threeMinRecap = '/video/stl-at-wpg-recap';
    delete response.games[0].condensedGame;
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', response);
    await settle();
    expect(text('.watch-link')).toBe('Highlights');
    expect(element('.watch-button').getAttribute('href')).toBe('https://www.nhl.com/video/stl-at-wpg-recap');
    component.openHighlightsDialog();
    expect(openDialog).not.toHaveBeenCalled();
  });

  it('should link the NHL.com game center of a finished game without highlights', async () => {
    const response = mockRegularSeasonScoreResponse();
    delete response.games[0].threeMinRecap;
    delete response.games[0].condensedGame;
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', response);
    await settle();
    expect(text('.watch-link')).toBe('NHL.com Game Center');
    expect(element('.watch-button').getAttribute('href')).toBe('https://www.nhl.com/gamecenter/2025021057');
    expect(component.watchIcon).toBe('tv');
  });

  it('should show the game when the optional gamecenter requests fail', async () => {
    open('2025020952');
    flushBundle('2025020952', {landing: mockGameLanding(2025020952)});
    await settle();
    flushScore('2026-03-01');
    await settle();
    expect(element('.game-header')).not.toBeNull();
    expect(text('.game-venue-container')).toContain('Honda Center');
    expect(element('app-goal-scorers')).not.toBeNull();
    expect(component.playByPlay).toBeUndefined();
    expect(component.boxscore).toBeUndefined();
    expect(text('.game-load-error')).toBeUndefined();
    expect(element('app-momentum')).toBeNull();
    expect(element('app-shot-map')).toBeNull();
    expect(element('app-mini-event-timeline')).toBeNull();
    expect(element('app-game-top-players')).toBeNull();
    expect(element('app-game-stats')).toBeNull();
  });

  it('should show an error instead of the game when the landing fails', async () => {
    open('2025021057');
    flushBundle('2025021057', {...mockGameBundle(2025021057), landing: undefined});
    await settle();
    expect(text('.game-load-error-message')).toBe("This game couldn't be loaded.");
    expect(element('.game-header')).toBeNull();
    expect(component.landing).toBeUndefined();
  });

  it('should not show goal scorers for a real future game', async () => {
    open('2026020056');
    flushBundle('2026020056', mockGameBundle(2026020056));
    await settle();
    flushSeasonLeaders();
    flushClubSchedule('BOS', 20262027);
    flushClubSchedule('UTA', 20262027);
    await settle();
    // Only on NESN, out of the viewer's market
    expect(text('.info-label')).toBe('ESPN+');
    // No score or Natural Stat Trick request for a future regular season game
    httpMock.expectNone(request => request.url.startsWith('/api/nhl/score/'));
    httpMock.expectNone(request => request.url.startsWith('/api/nst/'));
    expect(text('.watch-link')).toBe('Where to Watch');
    expect(element('.watch-button').getAttribute('href')).toBe('https://www.nhl.com/gamecenter/2026020056');
    expect(element('.watch-button').getAttribute('target')).toBe('_blank');
    expect(text('.game-venue-container')).toContain('TD Garden');
    expect(element('app-goal-scorers')).toBeNull();
    expect(component.showTopPlayers).toBeFalse();
    expect(component.homePlayers).toEqual([]);
    expect(element('app-game-top-players')).toBeNull();
    expect(element('app-game-stats')).toBeNull();
    expect(element('app-momentum')).toBeNull();
    expect(element('app-shot-map')).toBeNull();
    expect(element('app-mini-event-timeline')).toBeNull();
    // Both team form requests failed
    expect(element('app-team-form')).toBeNull();
  });

  it('should show the team form of a real future game, filled in from the previous season', async () => {
    open('2026020056');
    flushBundle('2026020056', mockGameBundle(2026020056));
    await settle();
    flushSeasonLeaders();
    expect(element('app-team-form')).toBeNull();

    flushClubSchedule('BOS', 20262027, mockClubScheduleSeason('BOS', 20262027));
    flushClubSchedule('UTA', 20262027, mockClubScheduleSeason('UTA', 20262027));
    await settle();
    flushClubSchedule('BOS', 20252026, mockClubScheduleSeason('BOS', 20252026));
    flushClubSchedule('UTA', 20252026, mockClubScheduleSeason('UTA', 20252026));
    await settle();

    const teamForm = element('app-team-form');
    expect(teamForm.homeTeamId).toBe(6);
    expect(teamForm.awayTeamId).toBe(68);
    expect(teamForm.homeTeamGames.map(game => game.id))
        .toEqual([2025030116, 2025030115, 2025030114, 2025030113, 2025030112]);
    expect(teamForm.awayTeamGames.map(game => game.id))
        .toEqual([2025030176, 2025030175, 2025030174, 2025030173, 2025030172]);
  });

  it('should put the mobile event timeline second to last, before the team form', fakeAsync(() => {
    // The team form is only shown before the game is over, so start the real future game
    const bundle = mockGameBundle(2026020056);
    bundle.landing.gameState = NhlGameStateEnum.LIVE;
    open('2026020056');
    flushBundle('2026020056', bundle);
    settleFakeAsync();
    flushClubSchedule('BOS', 20262027, mockClubScheduleSeason('BOS', 20262027));
    flushClubSchedule('UTA', 20262027, mockClubScheduleSeason('UTA', 20262027));
    settleFakeAsync();
    flushClubSchedule('BOS', 20252026, mockClubScheduleSeason('BOS', 20252026));
    flushClubSchedule('UTA', 20252026, mockClubScheduleSeason('UTA', 20252026));
    settleFakeAsync();

    const sections: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.main-game > .game-container'));
    const lastTwo = sections.slice(-2).map(section => section.firstElementChild.tagName.toLowerCase());
    expect(lastTwo).toEqual(['app-mini-event-timeline', 'app-team-form']);
    expect(sections[sections.length - 2].classList).toContain('mobile-only');

    fixture.destroy();
  }));

  it('should show the team form when only one team has games', async () => {
    open('2026020056');
    flushBundle('2026020056', mockGameBundle(2026020056));
    await settle();
    flushSeasonLeaders();
    flushClubSchedule('BOS', 20262027, mockClubScheduleSeason('BOS', 20262027));
    flushClubSchedule('UTA', 20262027);
    await settle();
    flushClubSchedule('BOS', 20252026, mockClubScheduleSeason('BOS', 20252026));
    await settle();

    const teamForm = element('app-team-form');
    expect(teamForm.homeTeamGames.length).toBe(5);
    expect(teamForm.awayTeamGames).toEqual([]);
  });

  it('should ignore a late team form for the previous game', async () => {
    open('2026020056');
    flushBundle('2026020056', mockGameBundle(2026020056));
    await settle();

    routeParams.next({id: '2025021057'});
    flushBundle('2025021057', mockGameBundle(2025021057));
    flushSeasonLeaders();
    flushClubSchedule('BOS', 20262027, mockClubScheduleSeason('BOS', 20262027));
    flushClubSchedule('UTA', 20262027, mockClubScheduleSeason('UTA', 20262027));
    await settle();
    flushClubSchedule('BOS', 20252026, mockClubScheduleSeason('BOS', 20252026));
    flushClubSchedule('UTA', 20252026, mockClubScheduleSeason('UTA', 20252026));
    await settle();

    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();
    expect(component.landing.id).toBe(2025021057);
    expect(component.homeTeamFormGames).toEqual([]);
    expect(component.awayTeamFormGames).toEqual([]);
    expect(component.homeSeasonStats).toBeUndefined();
    expect(element('app-game-season-leaders')).toBeNull();
  });

  it('should refresh a future game scheduled today', fakeAsync(() => {
    const bundle = mockGameBundle(2026020056);
    bundle.landing.startTimeUTC = dayjs().toISOString();
    open('2026020056');
    flushBundle('2026020056', bundle);
    settleFakeAsync();
    flushSeasonLeaders();
    flushClubSchedule('BOS', 20262027);
    flushClubSchedule('UTA', 20262027);
    settleFakeAsync();
    tick(10000);
    flushBundle('2026020056', bundle);
    settleFakeAsync();
    // The team form and the season leaders are only loaded once
    httpMock.expectNone(request => request.url.includes('club-schedule-season') || request.url.includes('club-stats'));
    fixture.destroy();
    tick(10000);
    httpMock.expectNone('/api/nhl/gamecenter/2026020056/landing');
  }));

  describe('season leaders', () => {
    /** Opens the future game 2026020056 (UTA @ BOS) and answers its team form requests with server errors. */
    async function openFutureGame(bundle: GameBundle = mockGameBundle(2026020056)): Promise<void> {
      open('2026020056');
      flushBundle('2026020056', bundle);
      await settle();
      flushClubSchedule('BOS', 20262027);
      flushClubSchedule('UTA', 20262027);
    }

    function clubStatsUrl(teamAbbrev: string, season: number): string {
      return `/api/nhl/club-stats/${teamAbbrev}/${season}/2`;
    }

    it("should show each team's season leaders for a future game, right below the game header", async () => {
      await openFutureGame();
      flushSeasonLeaders();
      await settle();

      const seasonLeaders = element('app-game-season-leaders');
      expect(seasonLeaders.homeStats.season).toBe('20262027');
      expect(seasonLeaders.homeStats.skaters.some(skater => skater.lastName.default === 'Pastrnak')).toBeTrue();
      expect(seasonLeaders.awayStats.skaters.some(skater => skater.lastName.default === 'Keller')).toBeTrue();
      expect(seasonLeaders.homeTeamId).toBe(6);
      expect(seasonLeaders.awayTeamId).toBe(68);
      const firstSection: HTMLElement = fixture.nativeElement.querySelector('.main-game > .game-container');
      expect(firstSection.firstElementChild.tagName.toLowerCase()).toBe('app-game-season-leaders');
    });

    it("should show last season's leaders until both teams have played", async () => {
      await openFutureGame();
      flushSeasonLeaders(mockClubStats('BOS-20262027-2'), {...mockClubStats('UTA-20262027-2'), skaters: [], goalies: []});
      await settle();
      expect(element('app-game-season-leaders')).toBeNull();

      httpMock.expectOne(clubStatsUrl('BOS', 20252026)).flush(mockClubStats('BOS-20252026-2'));
      httpMock.expectOne(clubStatsUrl('UTA', 20252026)).flush(mockClubStats('UTA-20252026-2'));
      await settle();
      expect(element('app-game-season-leaders').awayStats.season).toBe('20252026');
    });

    it("should pass the rated games of the totals' season for each player's average rating", async () => {
      await openFutureGame();
      flushSeasonLeaders();
      await settle();
      expect(element('app-game-season-leaders').ratedSeason).toBeUndefined();

      httpMock.expectOne('assets/history/20262027-2.json').flush({...mockSeasonHistory(), season: 20262027});
      await settle();
      const ratedSeason = element('app-game-season-leaders').ratedSeason;
      expect(ratedSeason.season).toBe(20262027);
      expect(ratedSeason.ratedGames.some(game => game.player.name === 'David Pastrnak')).toBeTrue();
    });

    it("should rate last season's leaders from last season's history file", async () => {
      await openFutureGame();
      flushSeasonLeaders(mockClubStats('BOS-20262027-2'), {...mockClubStats('UTA-20262027-2'), skaters: [], goalies: []});
      await settle();
      httpMock.expectOne(clubStatsUrl('BOS', 20252026)).flush(mockClubStats('BOS-20252026-2'));
      httpMock.expectOne(clubStatsUrl('UTA', 20252026)).flush(mockClubStats('UTA-20252026-2'));
      await settle();

      httpMock.expectOne('assets/history/20252026-2.json').flush(mockSeasonHistory());
      await settle();
      expect(element('app-game-season-leaders').ratedSeason.season).toBe(20252026);
    });

    it('should show the season leaders without ratings when the history file fails', async () => {
      await openFutureGame();
      flushSeasonLeaders();
      await settle();
      httpMock.expectOne('assets/history/20262027-2.json').flush('Not found', {status: 404, statusText: 'Not Found'});
      await settle();
      expect(element('app-game-season-leaders')).not.toBeNull();
      expect(element('app-game-season-leaders').ratedSeason).toBeUndefined();
    });

    it('should not ask for a history file for playoff totals, which have none', async () => {
      await openFutureGame();
      // Playoff totals from other teams, since the captured ones of BOS and UTA are empty
      flushSeasonLeaders(mockClubStats('CAR-20252026-3'), mockClubStats('VGK-20252026-3'));
      await settle();
      httpMock.expectNone(request => request.url.startsWith('assets/history/'));
      expect(element('app-game-season-leaders')).not.toBeNull();
    });

    it('should hide the season leaders when the totals fail to load', async () => {
      await openFutureGame();
      const serverError = {status: 500, statusText: 'Internal Server Error'};
      httpMock.expectOne(clubStatsUrl('BOS', 20262027)).flush('Server error', serverError);
      httpMock.expectOne(clubStatsUrl('UTA', 20262027)).flush('Server error', serverError);
      await settle();
      httpMock.expectOne(clubStatsUrl('BOS', 20252026)).flush('Server error', serverError);
      httpMock.expectOne(clubStatsUrl('UTA', 20252026)).flush('Server error', serverError);
      await settle();
      expect(component.showSeasonLeaders).toBeFalse();
      expect(element('app-game-season-leaders')).toBeNull();
      expect(element('.game-header')).not.toBeNull();
    });

    it('should hide the season leaders when a team has no one in its totals', async () => {
      await openFutureGame();
      const noGames = (stats: ClubStats): ClubStats => ({...stats, skaters: [], goalies: []});
      flushSeasonLeaders(noGames(mockClubStats('BOS-20262027-2')), mockClubStats('UTA-20262027-2'));
      await settle();
      // The previous season fails too, so the game's own totals are kept
      httpMock.expectOne(clubStatsUrl('BOS', 20252026)).flush('Not found', {status: 404, statusText: 'Not Found'});
      httpMock.expectOne(clubStatsUrl('UTA', 20252026)).flush('Not found', {status: 404, statusText: 'Not Found'});
      await settle();
      expect(component.awaySeasonStats.skaters.length).toBeGreaterThan(0);
      expect(element('app-game-season-leaders')).toBeNull();
    });

    it('should not load the season leaders for a live or finished game', async () => {
      open('2025021057');
      flushBundle('2025021057', mockGameBundle(2025021057));
      await settle();
      flushScore('2026-03-15', mockRegularSeasonScoreResponse());
      await settle();
      httpMock.expectNone(request => request.url.startsWith('/api/nhl/club-stats/'));
      expect(element('app-game-season-leaders')).toBeNull();

      routeParams.next({id: '2026020056'});
      const live = mockGameBundle(2026020056);
      live.landing.gameState = NhlGameStateEnum.LIVE;
      flushBundle('2026020056', live);
      await settle();
      flushClubSchedule('BOS', 20262027);
      flushClubSchedule('UTA', 20262027);
      await settle();
      httpMock.expectNone(request => request.url.startsWith('/api/nhl/club-stats/'));
      expect(element('app-game-season-leaders')).toBeNull();
    });

    it('should hide the season leaders once the game starts', fakeAsync(() => {
      const bundle = mockGameBundle(2026020056);
      bundle.landing.startTimeUTC = dayjs().toISOString();
      open('2026020056');
      flushBundle('2026020056', bundle);
      settleFakeAsync();
      flushSeasonLeaders();
      flushClubSchedule('BOS', 20262027);
      flushClubSchedule('UTA', 20262027);
      settleFakeAsync();
      expect(element('app-game-season-leaders')).not.toBeNull();

      const live = mockGameBundle(2026020056);
      live.landing.gameState = NhlGameStateEnum.LIVE;
      tick(10000);
      flushBundle('2026020056', live);
      settleFakeAsync();
      expect(component.showSeasonLeaders).toBeFalse();
      expect(element('app-game-season-leaders')).toBeNull();
      fixture.destroy();
    }));
  });

  it('should refresh a live game every 10 seconds and stop once it is over', fakeAsync(() => {
    open('2025021057');
    flushBundle('2025021057', {...mockGameBundle(2025021057), landing: derivedLiveLanding()});
    settleFakeAsync();
    flushClubSchedule('WPG', 20252026);
    flushClubSchedule('STL', 20252026);
    httpMock.expectOne('/api/nst/game/2025021057');
    settleFakeAsync();
    expect(component.liveGame).toBeTrue();
    expect(element('app-goal-scorers').scoring.length).toBe(2);
    expect(text('.watch-link')).toBe('Where to Watch');

    // A refresh with a failed play-by-play request keeps the last play-by-play
    const update = derivedLiveLanding();
    update.homeTeam.score = 3;
    tick(10000);
    flushBundle('2025021057', {...mockGameBundle(2025021057), landing: update, playByPlay: undefined});
    settleFakeAsync();
    expect(element('.game-header app-game-header').landing.homeTeam.score).toBe(3);
    expect(component.playByPlay.plays.length).toBe(270);

    tick(10000);
    flushBundle('2025021057', mockGameBundle(2025021057));
    settleFakeAsync();
    expect(component.completedGame).toBeTrue();
    expect(element('app-goal-scorers').scoring.length).toBe(3);

    // The highlights are loaded once the game is over
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    settleFakeAsync();
    expect(text('.watch-link')).toBe('Highlights');
    // And so are the expected goals and Corsi, which were first asked for when it was opened
    httpMock.expectOne('/api/nst/game/2025021057');

    tick(30000);
    httpMock.expectNone('/api/nhl/gamecenter/2025021057/landing');
  }));

  describe('ESPN+ links', () => {
    /** The live STL @ WPG game without its NHLN broadcast, so it shows ESPN+. */
    function liveEspnBundle(): GameBundle {
      const landing = derivedLiveLanding();
      landing.tvBroadcasts = landing.tvBroadcasts.filter(broadcast => broadcast.network !== 'NHLN');
      return {...mockGameBundle(2025021057), landing};
    }

    /** Opens the live ESPN+ game and answers its team form requests with server errors. */
    function openLiveEspnGame(): void {
      open('2025021057');
      flushBundle('2025021057', liveEspnBundle());
      settleFakeAsync();
      flushClubSchedule('WPG', 20252026);
      flushClubSchedule('STL', 20252026);
    }

    /** The ESPN link request for a game, by its teams. */
    function espnRequest(home: string, away: string): TestRequest {
      return httpMock.expectOne(request => request.url === '/api/espn/game' && request.params.get('home') === home &&
          request.params.get('away') === away);
    }

    it('should link the ESPN+ network and the watch button to a live game\'s stream', fakeAsync(() => {
      openLiveEspnGame();
      const request = espnRequest('WPG', 'STL');
      expect(request.request.params.get('date')).toBe(mockGameLanding(2025021057).gameDate);
      request.flush(mockEspnGameLink('live'));
      settleFakeAsync();

      const stream = 'https://www.espn.com/watch/player?id=9e118847-f1b4-48d3-b3ef-878605de4ff4';
      const tvLink = element('.game-tv-container a.tv-link');
      expect(tvLink.textContent.trim()).toBe('ESPN+');
      expect(tvLink.getAttribute('href')).toBe(stream);
      expect(tvLink.getAttribute('target')).toBe('_blank');
      expect(element('.watch-button').getAttribute('href')).toBe(stream);
      expect(text('.watch-link')).toBe('Watch on ESPN+');
      expect(component.watchIcon).toBe('smart_display');

      // A live game with its stream isn't asked for again
      refreshFor('2025021057', liveEspnBundle(), 120);
      httpMock.expectNone(request => request.url === '/api/espn/game');
      fixture.destroy();
    }));

    it('should link the ESPN game page until the stream shows up, asking again once a minute', fakeAsync(() => {
      openLiveEspnGame();
      espnRequest('WPG', 'STL').flush(mockEspnGameLink('pre'));
      settleFakeAsync();
      const gamePage = 'https://www.espn.com/nhl/game/_/gameId/401892921';
      expect(element('.game-tv-container a.tv-link').getAttribute('href')).toBe(gamePage);
      expect(element('.watch-button').getAttribute('href')).toBe(gamePage);

      refreshFor('2025021057', liveEspnBundle(), 50);
      httpMock.expectNone(request => request.url === '/api/espn/game');
      refreshFor('2025021057', liveEspnBundle(), 10);
      espnRequest('WPG', 'STL').flush(mockEspnGameLink('live'));
      settleFakeAsync();
      expect(element('.watch-button').getAttribute('href'))
          .toBe('https://www.espn.com/watch/player?id=9e118847-f1b4-48d3-b3ef-878605de4ff4');
      fixture.destroy();
    }));

    it('should link a future game of today to its ESPN game page', fakeAsync(() => {
      // UTA @ BOS, only on NESN, so ESPN+ out of the viewer's market
      const bundle = mockGameBundle(2026020056);
      bundle.landing.startTimeUTC = dayjs().toISOString();
      open('2026020056');
      flushBundle('2026020056', bundle);
      settleFakeAsync();
      flushSeasonLeaders();
      flushClubSchedule('BOS', 20262027);
      flushClubSchedule('UTA', 20262027);
      espnRequest('BOS', 'UTA').flush(mockEspnGameLink('pre'));
      settleFakeAsync();

      expect(element('.game-tv-container a.tv-link').getAttribute('href'))
          .toBe('https://www.espn.com/nhl/game/_/gameId/401892921');
      expect(text('.watch-link')).toBe('Watch on ESPN+');
      fixture.destroy();
    }));

    it('should not ask ESPN for a future game of another day', async () => {
      open('2026020056');
      flushBundle('2026020056', mockGameBundle(2026020056));
      await settle();
      flushSeasonLeaders();
      flushClubSchedule('BOS', 20262027);
      flushClubSchedule('UTA', 20262027);
      await settle();

      expect(text('.info-label')).toBe('ESPN+');
      httpMock.expectNone(request => request.url === '/api/espn/game');
      expect(element('.game-tv-container a.tv-link')).toBeNull();
      expect(text('.watch-link')).toBe('Where to Watch');
    });

    it('should not ask ESPN for a game on a US national network', fakeAsync(() => {
      open('2025021057');
      flushBundle('2025021057', {...mockGameBundle(2025021057), landing: derivedLiveLanding()});
      settleFakeAsync();
      flushClubSchedule('WPG', 20252026);
      flushClubSchedule('STL', 20252026);

      expect(text('.info-label')).toBe('NHLN');
      httpMock.expectNone(request => request.url === '/api/espn/game');
      fixture.destroy();
    }));

    it('should keep ESPN+ as text and the NHL.com watch link when ESPN has no such game or fails', fakeAsync(() => {
      openLiveEspnGame();
      espnRequest('WPG', 'STL').flush('', {status: 404, statusText: 'Not Found'});
      settleFakeAsync();
      expect(element('.game-tv-container a.tv-link')).toBeNull();
      expect(text('.game-tv-container .info-label')).toBe('ESPN+');
      expect(element('.watch-button').getAttribute('href')).toBe('https://www.nhl.com/gamecenter/2025021057');
      expect(text('.watch-link')).toBe('Where to Watch');

      refreshFor('2025021057', liveEspnBundle(), 60);
      espnRequest('WPG', 'STL').flush('Bad gateway', {status: 502, statusText: 'Bad Gateway'});
      settleFakeAsync();
      expect(element('.game-tv-container a.tv-link')).toBeNull();
      fixture.destroy();
    }));

    it('should not link ESPN+ when ESPN doesn\'t list the game on ESPN+', fakeAsync(() => {
      openLiveEspnGame();
      espnRequest('WPG', 'STL').flush({...mockEspnGameLink('live'), onEspnPlus: false});
      settleFakeAsync();
      expect(element('.game-tv-container a.tv-link')).toBeNull();
      expect(text('.watch-link')).toBe('Where to Watch');
      fixture.destroy();
    }));
  });

  describe("a live game's Natural Stat Trick stats", () => {
    const liveBundle = (): GameBundle => ({...mockGameBundle(2025021057), landing: derivedLiveLanding()});

    /** Opens the live STL @ WPG game and answers its team form requests with server errors. */
    function openLiveGame(): void {
      open('2025021057');
      flushBundle('2025021057', liveBundle());
      settleFakeAsync();
      flushClubSchedule('WPG', 20252026);
      flushClubSchedule('STL', 20252026);
    }

    it('should load them right away and refresh them every minute until NST marks the game final', fakeAsync(() => {
      openLiveGame();
      httpMock.expectOne('/api/nst/game/2025021057').flush(mockLiveNstGameStats());
      settleFakeAsync();
      expect(component.advancedStats.timeInPeriod).toBe('0:12');
      const gameStats = element('app-game-stats');
      expect(gameStats.advancedStats.isFinal).toBeFalse();
      expect(gameStats.gameType).toBe(2);
      expect(element('app-shot-map').advancedStats.period).toBe(2);

      // A failed refresh keeps the stats shown
      refreshFor('2025021057', liveBundle(), 60);
      httpMock.expectOne('/api/nst/game/2025021057').flush('Error', {status: 503, statusText: 'Error'});
      settleFakeAsync();
      expect(component.advancedStats.timeInPeriod).toBe('0:12');

      refreshFor('2025021057', liveBundle(), 60);
      httpMock.expectOne('/api/nst/game/2025021057').flush({...mockLiveNstGameStats(), timeInPeriod: '6:40'});
      settleFakeAsync();
      expect(component.advancedStats.timeInPeriod).toBe('6:40');

      // Once NST marks the game final, it isn't asked again, even while the NHL still has it live
      refreshFor('2025021057', liveBundle(), 60);
      httpMock.expectOne('/api/nst/game/2025021057').flush({...mockLiveNstGameStats(), isFinal: true});
      settleFakeAsync();
      refreshFor('2025021057', liveBundle(), 120);
      httpMock.expectNone('/api/nst/game/2025021057');

      fixture.destroy();
      tick(60000);
      httpMock.expectNone('/api/nst/game/2025021057');
    }));

    it('should stop refreshing them when the page is left', fakeAsync(() => {
      openLiveGame();
      httpMock.expectOne('/api/nst/game/2025021057').flush(mockLiveNstGameStats());
      settleFakeAsync();
      fixture.destroy();
      tick(120000);
      httpMock.expectNone('/api/nst/game/2025021057');
    }));

    it('should start refreshing them when a game starts while its page is open', fakeAsync(() => {
      const bundle = mockGameBundle(2026020056);
      bundle.landing.startTimeUTC = dayjs().toISOString();
      open('2026020056');
      flushBundle('2026020056', bundle);
      settleFakeAsync();
      flushSeasonLeaders();
      flushClubSchedule('BOS', 20262027);
      flushClubSchedule('UTA', 20262027);
      settleFakeAsync();
      httpMock.expectNone('/api/nst/game/2026020056');

      const started = {...bundle, landing: {...bundle.landing, gameState: NhlGameStateEnum.LIVE}};
      refreshFor('2026020056', started, 70);
      httpMock.expectOne('/api/nst/game/2026020056').flush('Not found', {status: 404, statusText: 'Not Found'});
      settleFakeAsync();
      expect(component.advancedStats).toBeUndefined();

      fixture.destroy();
    }));

    it('should refresh those of a game that ended in the last few hours until NST marks it final', fakeAsync(() => {
      const bundle = mockGameBundle(2026020010);
      bundle.landing.startTimeUTC = dayjs().subtract(3, 'hour').toISOString();
      open('2026020010');
      flushBundle('2026020010', bundle);
      settleFakeAsync();
      flushScore('2026-10-01');
      httpMock.expectOne('/api/nst/game/2026020010').flush({...mockNstGameStats(2026020010), isFinal: false});
      settleFakeAsync();

      tick(60000);
      httpMock.expectOne('/api/nst/game/2026020010').flush(mockNstGameStats(2026020010));
      settleFakeAsync();
      expect(component.advancedStats.isFinal).toBeTrue();
      tick(120000);
      httpMock.expectNone('/api/nst/game/2026020010');
      fixture.destroy();
    }));

    it('should not refresh those of an older finished game, even when NST never marked it final', fakeAsync(() => {
      open('2026020010');
      flushBundle('2026020010', mockGameBundle(2026020010));
      settleFakeAsync();
      flushScore('2026-10-01');
      httpMock.expectOne('/api/nst/game/2026020010').flush({...mockNstGameStats(2026020010), isFinal: false});
      settleFakeAsync();
      expect(component.advancedStats.isFinal).toBeFalse();
      tick(120000);
      httpMock.expectNone('/api/nst/game/2026020010');
      fixture.destroy();
    }));
  });

  it('should show top players and game stats for a game captured live', fakeAsync(() => {
    open('2026010001');
    flushBundle('2026010001', mockGameBundle(2026010001));
    settleFakeAsync();
    flushClubSchedule('STL', 20262027);
    flushClubSchedule('DAL', 20262027);
    settleFakeAsync();

    expect(component.liveGame).toBeTrue();
    // A live boxscore already has playerByGameStats, and the right-rail has teamGameStats
    expect(component.showTopPlayers).toBeTrue();
    expect(element('app-game-top-players')).not.toBeNull();
    const gameStats = element('app-game-stats');
    expect(gameStats.teamGameStats.find(stat => stat.category === 'sog')).toEqual(
        {category: 'sog', awayValue: 18, homeValue: 12});
    // The power play STL is on is counted as soon as it starts
    expect(gameStats.teamGameStats.find(stat => stat.category === 'powerPlay')).toEqual(
        {category: 'powerPlay', awayValue: '0/3', homeValue: '0/1'});

    // The 3rd period is listed before it has a goal
    const scoring = element('app-goal-scorers').scoring;
    expect(scoring.length).toBe(3);
    expect(scoring[2].periodDescriptor.number).toBe(3);
    expect(scoring[2].goals).toEqual([]);

    fixture.destroy();
  }));

  it('should keep the shown game when a refresh fails', fakeAsync(() => {
    open('2025021057');
    flushBundle('2025021057', {...mockGameBundle(2025021057), landing: derivedLiveLanding()});
    settleFakeAsync();
    flushClubSchedule('WPG', 20252026);
    flushClubSchedule('STL', 20252026);
    settleFakeAsync();

    tick(10000);
    flushBundle('2025021057', {});
    settleFakeAsync();
    expect(component.landing.gameState).toBe(NhlGameStateEnum.LIVE);
    expect(element('.game-header')).not.toBeNull();
    expect(text('.game-load-error')).toBeUndefined();

    fixture.destroy();
    tick(10000);
    httpMock.expectNone('/api/nhl/gamecenter/2025021057/landing');
  }));

  it('should count down an intermission between refreshes', fakeAsync(() => {
    open('2025021057');
    flushBundle('2025021057', {...mockGameBundle(2025021057), landing: derivedIntermissionLanding()});
    settleFakeAsync();
    flushClubSchedule('WPG', 20252026);
    flushClubSchedule('STL', 20252026);
    settleFakeAsync();
    expect(component.isIntermission).toBeTrue();
    expect(component.intermissionTimeRemaining).toBe('16:40 till 2nd');
    expect(element('.game-header app-game-header').intermissionTimeRemaining).toBe('16:40 till 2nd');

    tick(1000);
    fixture.detectChanges();
    expect(component.intermissionTimeRemaining).toBe('16:39 till 2nd');

    // The next refresh is back in play, in the 2nd period
    tick(9000);
    flushBundle('2025021057', {...mockGameBundle(2025021057), landing: derivedLiveLanding()});
    settleFakeAsync();
    expect(component.isIntermission).toBeFalse();
    expect(component.intermissionTimeRemaining).toBe('');

    fixture.destroy();
  }));

  it('should load the new game when the route changes', async () => {
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();

    routeParams.next({id: '2025020952'});
    fixture.detectChanges();
    flushBundle('2025020952', mockGameBundle(2025020952));
    await settle();
    flushScore('2026-03-01', mockScoreResponse());
    await settle();
    expect(element('.game-header app-game-header').landing.id).toBe(2025020952);
    expect(component.highlightsPath).toBe('/video/cgy-at-ana-recap-6390250506112');
    expect(text('.game-venue-container')).toContain('Honda Center');
  });

  it('should ignore a late response for the previous game', async () => {
    open('2025021057');
    routeParams.next({id: '2025020952'});
    flushBundle('2025020952', mockGameBundle(2025020952));
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    // Only the current game loads its highlights
    flushScore('2026-03-01', mockScoreResponse());
    await settle();
    expect(component.landing.id).toBe(2025020952);
  });

  it('should go to the games of the game day without a previous page', async () => {
    const navigateByUrl = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    open('2025021057');
    flushBundle('2025021057', mockGameBundle(2025021057));
    await settle();
    flushScore('2026-03-15', mockRegularSeasonScoreResponse());
    await settle();

    expect(text('.games-label')).toBe('Games');
    component.backToPrevious();
    const date = dayjs(mockGameLanding(2025021057).startTimeUTC).format('YYYYMMDD');
    expect(navigateByUrl).toHaveBeenCalledWith('/?date=' + date);
  });

  it('should go back in the browser history, not to a new entry, when there is a previous page', async () => {
    spyOn(TestBed.inject(RouterExtensionService), 'getPreviousUrl').and.returnValue('/playoffs');
    const back = spyOn(TestBed.inject(Location), 'back');
    const navigateByUrl = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    open('2025030414');
    flushBundle('2025030414', mockGameBundle(2025030414));
    await settle();
    httpMock.expectOne('/api/nhl/score/2026-06-09').flush(mockPlayoffScoreResponse());
    await settle();

    expect(text('.games-label')).toBe('Playoffs');
    component.backToPrevious();
    expect(back).toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('should show a back button when the game fails to load', async () => {
    spyOn(TestBed.inject(RouterExtensionService), 'getPreviousUrl').and.returnValue('/?date=20260301');
    const back = spyOn(TestBed.inject(Location), 'back');
    open('2025021057');
    flushBundle('2025021057', {});
    await settle();

    expect(text('.game-load-error .games-label')).toBe('Games');
    expect(fixture.nativeElement.querySelector('.game-load-error .games-back-button').tagName).toBe('BUTTON');
    fixture.nativeElement.querySelector('.game-load-error .games-back-button').click();
    expect(back).toHaveBeenCalled();
  });
});
