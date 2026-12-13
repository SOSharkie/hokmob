import {TestBed} from '@angular/core/testing';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {provideHttpClient} from '@angular/common/http';
import {EspnService} from '@shared/services/espn.service';
import {mockEspnGameLink} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';

describe('EspnService', () => {
  let service: EspnService;
  let httpMock: HttpTestingController;

  const url = '/api/espn/game?date=2026-12-12&home=BUF&away=ANA';

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [EspnService, provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(EspnService);
    httpMock = TestBed.inject(HttpTestingController);
    spyOn(console, 'error');
  });

  afterEach(() => {
    httpMock.verify();
  });

  it("should resolve a live game's ESPN page and ESPN+ stream", async () => {
    const link = service.getGameLink('2026-12-12', 'BUF', 'ANA');
    httpMock.expectOne(url).flush(mockEspnGameLink('live'));

    const result = await link;
    expect(result.espnId).toBe('401892913');
    expect(result.state).toBe('in');
    expect(result.onEspnPlus).toBeTrue();
    expect(result.gameUrl).toBe('https://www.espn.com/nhl/game/_/gameId/401892913');
    expect(result.streamUrl).toBe('https://www.espn.com/watch/player?id=9e118847-f1b4-48d3-b3ef-878605de4ff4');
  });

  it("should resolve a future game's ESPN page without a stream", async () => {
    const link = service.getGameLink('2026-12-12', 'SEA', 'NSH');
    httpMock.expectOne('/api/espn/game?date=2026-12-12&home=SEA&away=NSH').flush(mockEspnGameLink('pre'));

    const result = await link;
    expect(result.state).toBe('pre');
    expect(result.gameUrl).toBe('https://www.espn.com/nhl/game/_/gameId/401892921');
    expect(result.streamUrl).toBeNull();
  });

  it('should resolve undefined without logging when ESPN has no such game', async () => {
    const link = service.getGameLink('2026-12-12', 'BUF', 'ANA');
    httpMock.expectOne(url).flush('', {status: 404, statusText: 'Not Found'});

    expect(await link).toBeUndefined();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('should resolve undefined for a body without a game page', async () => {
    const link = service.getGameLink('2026-12-12', 'BUF', 'ANA');
    httpMock.expectOne(url).flush({});

    expect(await link).toBeUndefined();
  });

  it('should reject and log when ESPN cannot be reached', async () => {
    const link = service.getGameLink('2026-12-12', 'BUF', 'ANA');
    const rejected = expectAsync(link).toBeRejected();
    httpMock.expectOne(url).flush('', {status: 502, statusText: 'Bad Gateway'});

    await rejected;
    expect(console.error).toHaveBeenCalled();
  });
});
