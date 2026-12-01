import {TestBed} from '@angular/core/testing';
import {HttpTestingController, provideHttpClientTesting} from '@angular/common/http/testing';
import {NhlSearchService} from '@shared/services/nhl-search.service';
import {SearchResultTypeEnum} from '@shared/enums/search-result-type.enum';
import {NhlPlayerHeadshotUtils} from '@shared/utils/nhl-player-headshot-utils';
import {
  mockPlayerSearchIndex,
  mockPlayerSearchMakarResults,
  mockPlayerSearchResults
} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';
import {SearchMatchUtils} from '@shared/utils/search-match-utils';
import {SearchResultModel} from '@shared/models/search-result.model';
import {provideHttpClient} from '@angular/common/http';

describe('NhlSearchService', () => {
  let service: NhlSearchService;
  let httpMock: HttpTestingController;

  const macUrl = '/api/nhl-search/player?q=mac&limit=10&active=true';
  const makarUrl = '/api/nhl-search/player?q=makar&limit=10&active=true';
  const indexUrl = '/api/nhl-search/players';

  /** Loads the real player index. */
  async function loadIndex(): Promise<void> {
    const load = service.loadPlayerIndex();
    httpMock.expectOne(indexUrl).flush(mockPlayerSearchIndex());
    await load;
  }

  function names(results: SearchResultModel[]): string[] {
    return results.map(result => result.displayValue);
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [NhlSearchService, provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(NhlSearchService);
    httpMock = TestBed.inject(HttpTestingController);
    spyOn(console, 'error');
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('searchTeams', () => {
    it('should match a team abbreviation, ignoring case, without a request', () => {
      const results = service.searchTeams('bos');
      expect(results.length).toBe(1);
      expect(results[0].resultType).toBe(SearchResultTypeEnum.TEAM);
      expect(results[0].teamId).toBe('6');
      expect(results[0].teamName).toBe('Boston Bruins');
      expect(results[0].displayValue).toBe('Boston Bruins');
      expect(results[0].link).toBe('team/6');
      httpMock.expectNone(() => true);
    });

    it('should match the full name, place name and team name', () => {
      expect(service.searchTeams('New York').map(result => result.teamId)).toEqual(['2', '3']);
      expect(service.searchTeams('ny ').map(result => result.teamName))
          .toEqual(['New York Islanders', 'New York Rangers']);
      expect(service.searchTeams('MAPLE').map(result => result.teamName)).toEqual(['Toronto Maple Leafs']);
      expect(service.searchTeams('utah').map(result => result.teamId)).toEqual(['68']);
    });

    it('should forgive a typo and ignore accents', () => {
      expect(service.searchTeams('pengiuns').map(result => result.teamName)).toEqual(['Pittsburgh Penguins']);
      expect(service.searchTeams('MONTREAL').map(result => result.teamName)).toEqual(['Montréal Canadiens']);
      const kraken = service.searchTeams('krakn');
      expect(kraken.map(result => result.teamName)).toEqual(['Seattle Kraken']);
      expect(kraken[0].matchTier).toBe(SearchMatchUtils.oneEditTier);
    });

    it('should rank whole or started words before typos', () => {
      const results = service.searchTeams('blue');
      expect(results.map(result => result.teamName).slice(0, 2))
          .toEqual(jasmine.arrayWithExactContents(['Columbus Blue Jackets', 'St. Louis Blues']));
      expect(results.slice(0, 2).every(result => result.matchTier === SearchMatchUtils.prefixTier)).toBeTrue();
    });

    it('should leave out former teams', () => {
      expect(service.searchTeams('ari')).toEqual([]);
      expect(service.searchTeams('coyotes')).toEqual([]);
    });

    it('should return nothing for an empty query or no match', () => {
      expect(service.searchTeams('')).toEqual([]);
      expect(service.searchTeams('   ')).toEqual([]);
      expect(service.searchTeams(null)).toEqual([]);
      expect(service.searchTeams('zz')).toEqual([]);
    });
  });

  describe('searchPlayers', () => {
    it('should search active players through the proxy and convert the real results', async () => {
      const search = service.searchPlayers('mac');
      httpMock.expectOne(macUrl).flush(mockPlayerSearchResults());

      const results = await search;
      expect(results.length).toBe(10);
      expect(results[1].resultType).toBe(SearchResultTypeEnum.PLAYER);
      expect(results[1].displayValue).toBe('Macklin Celebrini');
      expect(results[1].playerId).toBe('8484801');
      expect(results[1].teamId).toBe('28');
      expect(results[1].positionCode).toBe('C');
      expect(results[1].link).toBe('player/8484801');
      expect(results[1].headshot).toBe('https://assets.nhle.com/mugs/nhl/20262027/SJS/8484801.png');
    });

    it('should give a player without a last season the blank headshot', async () => {
      const search = service.searchPlayers('mac');
      httpMock.expectOne(macUrl).flush(mockPlayerSearchResults());

      const machu = (await search).find(result => result.displayValue === 'Tomas Machu');
      expect(machu.headshot).toBe(NhlPlayerHeadshotUtils.blankHeadshot);
    });

    it('should trim and encode the query and pass the limit', async () => {
      const search = service.searchPlayers(' st. louis & co ', 7);
      httpMock.expectOne('/api/nhl-search/player?q=st.%20louis%20%26%20co&limit=7&active=true').flush([]);
      expect(await search).toEqual([]);
    });

    it('should resolve an empty response as no players', async () => {
      const search = service.searchPlayers('zz');
      httpMock.expectOne('/api/nhl-search/player?q=zz&limit=10&active=true').flush(null);
      expect(await search).toEqual([]);
    });

    it('should log and reject when the request fails', async () => {
      const search = service.searchPlayers('mac');
      const rejection = expectAsync(search).toBeRejectedWith(jasmine.objectContaining({status: 502}));
      httpMock.expectOne(macUrl).flush('Bad Gateway', {status: 502, statusText: 'Bad Gateway'});

      await rejection;
      expect(console.error).toHaveBeenCalledTimes(1);
    });

    it('should rank a player the index does not have after the index players', async () => {
      const search = service.searchPlayers('mac');
      httpMock.expectOne(macUrl).flush(mockPlayerSearchResults());
      const machu = (await search).find(result => result.displayValue === 'Tomas Machu');
      expect(machu.rankGroup).toBe(NhlSearchService.rankGroups.searchedPlayer);
      expect(machu.matchTier).toBe(SearchMatchUtils.prefixTier);
      expect(machu.starScore).toBe(0);
    });

    it('should rank a player of the index like the index does', async () => {
      await loadIndex();
      const search = service.searchPlayers('makar');
      httpMock.expectOne(makarUrl).flush(mockPlayerSearchMakarResults());
      const cale = (await search).find(result => result.displayValue === 'Cale Makar');
      expect(cale.rankGroup).toBe(NhlSearchService.rankGroups.currentPlayer);
      expect(cale.starScore).toBe(27);
    });

    it('should leave out a player whose name does not match', async () => {
      const search = service.searchPlayers('maclean');
      httpMock.expectOne('/api/nhl-search/player?q=maclean&limit=10&active=true').flush(mockPlayerSearchResults());
      expect(names(await search)).toEqual(['Kyle MacLean']);
    });
  });

  describe('loadPlayerIndex', () => {
    it('should load the index once', async () => {
      expect(service.isPlayerIndexLoaded).toBeFalse();
      await loadIndex();
      expect(service.isPlayerIndexLoaded).toBeTrue();
      await service.loadPlayerIndex();
      httpMock.expectNone(indexUrl);
    });

    it('should log a failure and not ask again within a minute', async () => {
      jasmine.clock().install();
      jasmine.clock().mockDate(new Date('2026-12-01T12:00:00Z'));
      try {
        const load = service.loadPlayerIndex();
        const rejection = expectAsync(load).toBeRejected();
        httpMock.expectOne(indexUrl).flush('Bad Gateway', {status: 502, statusText: 'Bad Gateway'});
        await rejection;
        expect(console.error).toHaveBeenCalledTimes(1);
        expect(service.isPlayerIndexLoaded).toBeFalse();

        await expectAsync(service.loadPlayerIndex()).toBeRejected();
        httpMock.expectNone(indexUrl);

        jasmine.clock().tick(60 * 1000);
        const retry = service.loadPlayerIndex();
        httpMock.expectOne(indexUrl).flush(mockPlayerSearchIndex());
        await retry;
        expect(service.isPlayerIndexLoaded).toBeTrue();
      } finally {
        jasmine.clock().uninstall();
      }
    });
  });

  describe('searchIndexedPlayers', () => {
    it('should find nothing before the index loads', () => {
      expect(service.searchIndexedPlayers('mcdavid')).toEqual([]);
    });

    it('should convert a player of the index', async () => {
      await loadIndex();
      const [mcdavid] = service.searchIndexedPlayers('mcdavid');
      expect(mcdavid.resultType).toBe(SearchResultTypeEnum.PLAYER);
      expect(mcdavid.displayValue).toBe('Connor McDavid');
      expect(mcdavid.playerId).toBe('8478402');
      expect(mcdavid.teamId).toBe('22');
      expect(mcdavid.positionCode).toBe('C');
      expect(mcdavid.link).toBe('player/8478402');
      expect(mcdavid.headshot).toBe('https://assets.nhle.com/mugs/nhl/20262027/EDM/8478402.png');
      expect(mcdavid.starScore).toBe(62);
      httpMock.expectNone(() => true);
    });

    it('should put the stars first among equally good matches', async () => {
      await loadIndex();
      expect(names(service.searchIndexedPlayers('hughes')))
          .toEqual(['Jack Hughes', 'Quinn Hughes', 'Luke Hughes', 'T.J. Hughes', 'Cameron Hughes']);
      expect(names(service.searchIndexedPlayers('MAKAR'))).toEqual(['Cale Makar', 'Taylor Makar']);
      expect(names(service.searchIndexedPlayers('connor mc'))[0]).toBe('Connor McDavid');
    });

    it("should put this season's players before last season's", async () => {
      await loadIndex();
      const hughes = service.searchIndexedPlayers('hughes');
      expect(hughes[3].displayValue).toBe('T.J. Hughes');
      expect(hughes[3].rankGroup).toBe(NhlSearchService.rankGroups.currentPlayer);
      expect(hughes[4].displayValue).toBe('Cameron Hughes');
      expect(hughes[4].rankGroup).toBe(NhlSearchService.rankGroups.indexPlayer);
    });

    it('should forgive typos and ignore case, accents and punctuation', async () => {
      await loadIndex();
      expect(names(service.searchIndexedPlayers('mcdavd'))).toEqual(['Connor McDavid']);
      expect(names(service.searchIndexedPlayers('DRIASAITL'))).toEqual(['Leon Draisaitl']);
      expect(names(service.searchIndexedPlayers('stutzle'))).toEqual(['Tim Stützle']);
      expect(names(service.searchIndexedPlayers('lafreniere'))).toEqual(['Alexis Lafrenière']);
      expect(names(service.searchIndexedPlayers("o'reilly"))).toEqual(["Ryan O'Reilly", "Sam O'Reilly"]);
    });

    it('should rank whole or started words before typos', async () => {
      await loadIndex();
      const results = service.searchIndexedPlayers('maka');
      expect(names(results).slice(0, 2)).toEqual(['Cale Makar', 'Taylor Makar']);
      expect(results.slice(2).every(result => result.matchTier > SearchMatchUtils.prefixTier)).toBeTrue();
    });

    it('should find nothing for an empty query', async () => {
      await loadIndex();
      expect(service.searchIndexedPlayers('  ')).toEqual([]);
      expect(service.searchIndexedPlayers(null)).toEqual([]);
    });
  });

  describe('needsPlayerSearch', () => {
    it('should search players until the index has loaded', () => {
      expect(service.needsPlayerSearch([], 10)).toBeTrue();
    });

    it('should not search players when the index fills the results with whole or started words', async () => {
      await loadIndex();
      const connor = service.searchIndexedPlayers('connor');
      expect(connor.length).toBeGreaterThanOrEqual(10);
      expect(service.needsPlayerSearch(connor, 10)).toBeFalse();
      expect(service.needsPlayerSearch(service.searchIndexedPlayers('makar'), 10)).toBeTrue();
    });
  });

  describe('rankResults', () => {
    it("should rank the best match first, then this season's stars, then players only the search found", async () => {
      await loadIndex();
      const search = service.searchPlayers('makar');
      httpMock.expectOne(makarUrl).flush(mockPlayerSearchMakarResults());
      const searched = await search;
      expect(names(searched)).toEqual(['Taylor Makar', 'Nikolai Makarov', 'Cale Makar', 'Makar Khanin']);

      const ranked = NhlSearchService.rankResults(service.searchIndexedPlayers('makar').concat(searched), 10);
      expect(names(ranked)).toEqual(['Cale Makar', 'Taylor Makar', 'Nikolai Makarov', 'Makar Khanin']);
    });

    it('should put teams before players with equally good matches, and cut to the limit', async () => {
      await loadIndex();
      const results = service.searchIndexedPlayers('jet').concat(service.searchTeams('jet'));
      expect(NhlSearchService.rankResults(results, 1).map(result => result.teamName)).toEqual(['Winnipeg Jets']);
    });
  });
});
