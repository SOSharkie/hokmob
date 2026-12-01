import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { AppTestingModule } from '@shared/testing/app-testing.module';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { registerLucideIcons } from '@shared/icons/lucide-icons';
import { SearchResultTypeEnum } from '@shared/enums/search-result-type.enum';
import {
  mockPlayerSearchIndex,
  mockPlayerSearchMakarResults,
  mockPlayerSearchResults
} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';

import { SearchInputComponent } from './search-input.component';

describe('SearchInputComponent', () => {
  let component: SearchInputComponent;
  let fixture: ComponentFixture<SearchInputComponent>;
  let httpMock: HttpTestingController;

  const playerSearchUrl = '/api/nhl-search/player';
  const indexUrl = '/api/nhl-search/players';

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ AppTestingModule ],
      declarations: [ SearchInputComponent ],
      schemas: [ CUSTOM_ELEMENTS_SCHEMA ]
    })
    .compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    registerLucideIcons(TestBed.inject(MatIconRegistry), TestBed.inject(DomSanitizer));
    spyOn(console, 'error');
    fixture = TestBed.createComponent(SearchInputComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
  });

  /** Changes the value without waiting for the debounce. */
  function change(value: string): void {
    component.searchValue = value;
    component.onInput();
  }

  /** Types a value and waits for the debounce. */
  function type(value: string): void {
    change(value);
    tick(component.doneTypingInterval);
  }

  function playerRequests() {
    return httpMock.match(request => request.url.startsWith(playerSearchUrl) && request.url !== indexUrl);
  }

  /** Answers the index request with the real index. */
  function flushIndex(): void {
    httpMock.expectOne(indexUrl).flush(mockPlayerSearchIndex());
    flushMicrotasks();
  }

  /** Loads the index the way focusing the input does. */
  function loadIndex(): void {
    component.onFocus();
    flushIndex();
  }

  function names(): string[] {
    return component.filterResults.map(result => result.displayValue);
  }

  it('should cap the input at the 50 characters the backend accepts', () => {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    expect(input.maxLength).toBe(50);
  });

  it('should make no request on load', () => {
    expect(playerRequests().length).toBe(0);
    httpMock.expectNone(indexUrl);
    expect(component.filterResults).toEqual([]);
  });

  it('should load the player index once when the input gets the focus', fakeAsync(() => {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.search-input');
    input.dispatchEvent(new Event('focus'));
    flushIndex();
    input.dispatchEvent(new Event('focus'));
    httpMock.expectNone(indexUrl);
  }));

  it('should show the local matches right away, forgiving a typo and ignoring case', fakeAsync(() => {
    loadIndex();
    change('MCDAVD');
    expect(names()).toEqual(['Connor McDavid']);
    expect(playerRequests().length).toBe(0);

    tick(component.doneTypingInterval);
    const requests = playerRequests();
    expect(requests.length).toBe(1);
    expect(requests[0].request.urlWithParams).toBe(playerSearchUrl + '?q=MCDAVD&limit=10&active=true');
    requests[0].flush([]);
    flushMicrotasks();
    expect(names()).toEqual(['Connor McDavid']);
  }));

  it('should load the index on the first change when the input had no focus, then show its matches', fakeAsync(() => {
    change('makar');
    expect(names()).toEqual([]);
    flushIndex();
    expect(names()).toEqual(['Cale Makar', 'Taylor Makar']);
    tick(component.doneTypingInterval);
    playerRequests()[0].flush([]);
    flushMicrotasks();
  }));

  it('should not wait for an index still loading, and rank the players again once it arrives', fakeAsync(() => {
    type('makar');
    const requests = playerRequests();
    expect(requests.length).toBe(1);
    requests[0].flush(mockPlayerSearchMakarResults());
    flushMicrotasks();
    expect(names()).toEqual(['Taylor Makar', 'Nikolai Makarov', 'Cale Makar', 'Makar Khanin']);

    flushIndex();
    expect(names()).toEqual(['Cale Makar', 'Taylor Makar', 'Nikolai Makarov', 'Makar Khanin']);
  }));

  it('should wait until the user stops typing before asking the player search', fakeAsync(() => {
    loadIndex();
    change('ma');
    tick(300);
    change('maka');
    tick(300);
    expect(playerRequests().length).toBe(0);

    tick(200);
    const requests = playerRequests();
    expect(requests.length).toBe(1);
    expect(requests[0].request.urlWithParams).toBe(playerSearchUrl + '?q=maka&limit=10&active=true');
    requests[0].flush([]);
    flushMicrotasks();
    fixture.destroy();
  }));

  it('should not ask the player search when the index fills the results', fakeAsync(() => {
    loadIndex();
    type('mac');
    expect(playerRequests().length).toBe(0);
    expect(component.filterResults.length).toBe(10);
    expect(names().slice(0, 2)).toEqual(['Macklin Celebrini', 'Nathan MacKinnon']);
  }));

  it('should put this season\'s stars first and add the players only the player search has', fakeAsync(() => {
    loadIndex();
    type('makar');
    playerRequests()[0].flush(mockPlayerSearchMakarResults());
    flushMicrotasks();
    expect(names()).toEqual(['Cale Makar', 'Taylor Makar', 'Nikolai Makarov', 'Makar Khanin']);
  }));

  it('should search when the input changes, also without key events (a paste)', fakeAsync(() => {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.search-input');
    input.value = 'bos';
    input.dispatchEvent(new Event('input'));
    flushIndex();
    tick(component.doneTypingInterval);

    expect(component.searchValue).toBe('bos');
    const requests = playerRequests();
    expect(requests.length).toBe(1);
    expect(requests[0].request.urlWithParams).toBe(playerSearchUrl + '?q=bos&limit=10&active=true');
    requests[0].flush([]);
    flushMicrotasks();
    expect(names()).toEqual(['Boston Bruins']);
    fixture.destroy();
  }));

  it('should not search for fewer than 2 characters, and clear the results', fakeAsync(() => {
    loadIndex();
    type('mac');
    expect(component.filterResults.length).toBe(10);

    type('m');
    expect(playerRequests().length).toBe(0);
    expect(component.filterResults).toEqual([]);

    type('  ');
    expect(playerRequests().length).toBe(0);
  }));

  it('should show teams before players with equally good matches, and leave out loose player matches', fakeAsync(() => {
    loadIndex();
    type('jack');
    playerRequests()[0].flush(mockPlayerSearchResults());
    flushMicrotasks();
    expect(names()).not.toContain('Mackenzie Blackwood');
    expect(component.filterResults[0].resultType).toBe(SearchResultTypeEnum.TEAM);
    expect(component.filterResults[0].teamName).toBe('Columbus Blue Jackets');
    expect(component.filterResults.slice(1).every(result => result.resultType === SearchResultTypeEnum.PLAYER))
        .toBeTrue();
    expect(names().slice(1, 3)).toEqual(['Jack Eichel', 'Jack Hughes']);
  }));

  it('should show the teams right away and the players once the player search answers', fakeAsync(() => {
    loadIndex();
    type('new');
    expect(names()).toEqual(['New Jersey Devils', 'New York Islanders', 'New York Rangers']);
    const requests = playerRequests();
    expect(requests[0].request.urlWithParams).toBe(playerSearchUrl + '?q=new&limit=10&active=true');
    requests[0].flush([]);
    flushMicrotasks();
    expect(names()).toEqual(['New Jersey Devils', 'New York Islanders', 'New York Rangers']);
  }));

  it('should find a team with a typo', fakeAsync(() => {
    loadIndex();
    type('pengiuns');
    playerRequests()[0].flush([]);
    flushMicrotasks();
    expect(names()).toEqual(['Pittsburgh Penguins']);
  }));

  it('should show no results for a query that matches nothing', fakeAsync(() => {
    loadIndex();
    type('zz');
    playerRequests()[0].flush([]);
    flushMicrotasks();
    expect(component.filterResults).toEqual([]);
  }));

  it('should ignore a late response of an older query', fakeAsync(() => {
    loadIndex();
    type('makar');
    const makarRequest = playerRequests()[0];
    type('bos');
    const bosRequest = playerRequests()[0];

    bosRequest.flush([]);
    flushMicrotasks();
    makarRequest.flush(mockPlayerSearchMakarResults());
    flushMicrotasks();
    expect(names()).toEqual(['Boston Bruins']);
  }));

  it('should drop the last query\'s player search results while typing', fakeAsync(() => {
    loadIndex();
    type('makar');
    playerRequests()[0].flush(mockPlayerSearchMakarResults());
    flushMicrotasks();
    change('makarov');
    expect(names()).toEqual([]);
    tick(component.doneTypingInterval);
    playerRequests()[0].flush([]);
    flushMicrotasks();
  }));

  it('should ignore a late response once the query got too short', fakeAsync(() => {
    loadIndex();
    type('makar');
    const makarRequest = playerRequests()[0];
    type('m');
    makarRequest.flush(mockPlayerSearchMakarResults());
    flushMicrotasks();
    expect(component.filterResults).toEqual([]);
  }));

  it('should keep the local matches when the player search fails', fakeAsync(() => {
    loadIndex();
    type('bos');
    playerRequests()[0].flush('Bad Gateway', {status: 502, statusText: 'Bad Gateway'});
    flushMicrotasks();
    expect(names()).toEqual(['Boston Bruins']);
    expect(console.error).toHaveBeenCalledTimes(1);
  }));

  it('should use the player search alone when the index fails', fakeAsync(() => {
    change('mac');
    httpMock.expectOne(indexUrl).flush('Bad Gateway', {status: 502, statusText: 'Bad Gateway'});
    tick(component.doneTypingInterval);
    const requests = playerRequests();
    expect(requests.length).toBe(1);
    requests[0].flush(mockPlayerSearchResults());
    flushMicrotasks();
    expect(component.filterResults.length).toBe(10);
    expect(names()[0]).toBe('Mackenzie Blackwood');
    expect(console.error).toHaveBeenCalledTimes(1);
  }));

  it('should clear the value and results, and close the results panel', fakeAsync(() => {
    loadIndex();
    type('mac');
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.search-input');
    input.dispatchEvent(new Event('focusin'));
    fixture.detectChanges();
    expect(component.autocompleteTrigger.panelOpen).toBeTrue();

    component.clear();
    fixture.detectChanges();
    expect(component.searchValue).toBe('');
    expect(component.filterResults).toEqual([]);
    expect(component.autocompleteTrigger.panelOpen).toBeFalse();
    discardPeriodicTasks();
    fixture.destroy();
  }));

  describe('results panel height', () => {
    /** Opens the results panel for a search, with the input's bottom at 60px. */
    function openPanel(): void {
      const input: HTMLInputElement = fixture.nativeElement.querySelector('.search-input');
      spyOn(input, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 20, 276, 40));
      loadIndex();
      type('mac');
      fixture.detectChanges();
      input.dispatchEvent(new Event('focusin'));
      fixture.detectChanges();
      expect(component.autocompleteTrigger.panelOpen).toBeTrue();
    }

    function maxHeight(): string {
      return document.documentElement.style.getPropertyValue(SearchInputComponent.panelMaxHeightProperty);
    }

    afterEach(() => {
      document.querySelectorAll('.test-mobile-menu').forEach(menu => menu.remove());
      document.documentElement.style.removeProperty(SearchInputComponent.panelMaxHeightProperty);
    });

    it('should fit the panel between the input and the bottom limit, and refit it when the window changes',
        fakeAsync(() => {
      const bottomLimit = spyOn(component, 'getPanelBottomLimit').and.returnValue(400);
      openPanel();
      // 400 - 60 (the input's bottom) - 10 (the gap) - 16 (the gutter)
      expect(maxHeight()).toBe('314px');

      bottomLimit.and.returnValue(200);
      window.dispatchEvent(new Event('resize'));
      expect(maxHeight()).toBe('114px');

      bottomLimit.and.returnValue(50);
      window.dispatchEvent(new Event('resize'));
      expect(maxHeight()).toBe('0px');

      component.autocompleteTrigger.closePanel();
      bottomLimit.and.returnValue(400);
      window.dispatchEvent(new Event('resize'));
      expect(maxHeight()).toBe('0px');

      const panel = document.querySelector('.mat-mdc-autocomplete-panel');
      expect(panel).toBeNull();
      discardPeriodicTasks();
      fixture.destroy();
    }));

    it('should end above the window\'s visible bottom without a bottom menu', () => {
      const viewport = window.visualViewport;
      expect(component.getPanelBottomLimit()).toBe(viewport.offsetTop + viewport.height);
    });

    it('should end above the phone\'s bottom menu while it\'s shown', () => {
      const menu = document.createElement('div');
      menu.className = 'mobile-menu test-mobile-menu';
      menu.style.cssText = 'position: fixed; left: 0; bottom: 0; width: 100%; height: 60px';
      document.body.appendChild(menu);
      expect(component.getPanelBottomLimit()).toBe(menu.getBoundingClientRect().top);

      menu.style.display = 'none';
      const viewport = window.visualViewport;
      expect(component.getPanelBottomLimit()).toBe(viewport.offsetTop + viewport.height);
    });
  });

  describe('clear button', () => {
    function clearButton(): HTMLButtonElement {
      return fixture.nativeElement.querySelector('.clear-button');
    }

    it('should only show while there is a value', fakeAsync(() => {
      expect(clearButton()).toBeNull();
      loadIndex();
      type('mac');
      fixture.detectChanges();
      expect(clearButton()).not.toBeNull();
      expect(clearButton().getAttribute('aria-label')).toBe('Clear search');
    }));

    it('should clear the value and results and keep the focus in the input', fakeAsync(() => {
      loadIndex();
      type('mac');
      fixture.detectChanges();
      expect(component.filterResults.length).toBe(10);

      clearButton().click();
      fixture.detectChanges();
      expect(component.searchValue).toBe('');
      expect(component.filterResults).toEqual([]);
      expect(document.activeElement).toBe(fixture.nativeElement.querySelector('.search-input'));
      expect(clearButton()).toBeNull();
      tick(component.doneTypingInterval);
      expect(playerRequests().length).toBe(0);
    }));
  });

  describe('onOptionActivated', () => {
    it('should scroll the active result fully into view after the autocomplete scrolls', fakeAsync(() => {
      const element = document.createElement('div');
      const scrollIntoView = spyOn(element, 'scrollIntoView');
      component.onOptionActivated({source: null, option: {_getHostElement: () => element} as any});
      expect(scrollIntoView).not.toHaveBeenCalled();
      flushMicrotasks();
      expect(scrollIntoView).toHaveBeenCalledOnceWith({block: 'nearest'});
    }));

    it('should do nothing when no result is active', fakeAsync(() => {
      expect(() => component.onOptionActivated({source: null, option: null})).not.toThrow();
      flushMicrotasks();
    }));
  });

  it('should ignore a search still in flight when cleared', fakeAsync(() => {
    loadIndex();
    type('makar');
    const makarRequest = playerRequests()[0];
    component.clear();
    makarRequest.flush(mockPlayerSearchMakarResults());
    flushMicrotasks();
    expect(component.filterResults).toEqual([]);
  }));

  it('should cancel a pending search when cleared', fakeAsync(() => {
    loadIndex();
    change('makar');
    component.clear();
    tick(component.doneTypingInterval);
    expect(playerRequests().length).toBe(0);
  }));

  it('should focus the input', () => {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.search-input');
    component.focus();
    expect(document.activeElement).toBe(input);
    httpMock.expectOne(indexUrl).flush(mockPlayerSearchIndex());
  });

  it('should blur the input', () => {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.search-input');
    component.focus();
    component.blur();
    expect(document.activeElement).not.toBe(input);
    httpMock.expectOne(indexUrl).flush(mockPlayerSearchIndex());
  });

  it('should emit resultSelected when a result is picked', () => {
    const emitted = jasmine.createSpy('resultSelected');
    component.resultSelected.subscribe(emitted);
    fixture.debugElement.query(element => element.name === 'mat-autocomplete')
        .triggerEventHandler('optionSelected', {});
    expect(emitted).toHaveBeenCalledTimes(1);
  });

  it('should render a search result for each match', fakeAsync(() => {
    loadIndex();
    type('makar');
    playerRequests()[0].flush(mockPlayerSearchMakarResults().slice(0, 1));
    flushMicrotasks();
    fixture.detectChanges();
    // The autocomplete panel only renders its options while open
    const input: HTMLInputElement = fixture.nativeElement.querySelector('.search-input');
    input.dispatchEvent(new Event('focusin'));
    fixture.detectChanges();
    const results = Array.from(document.querySelectorAll('app-search-result')) as any[];
    expect(results.map(result => result.searchResult.displayValue)).toEqual(['Cale Makar', 'Taylor Makar']);
    discardPeriodicTasks();
    fixture.destroy();
  }));
});
