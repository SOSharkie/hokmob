import {Component, ElementRef, EventEmitter, OnDestroy, Output, ViewChild, ViewEncapsulation, ChangeDetectionStrategy} from '@angular/core';
import {NhlSearchService} from "@shared/services/nhl-search.service";
import {SearchResultModel} from "@shared/models/search-result.model";
import {MatAutocompleteActivatedEvent, MatAutocompleteTrigger} from "@angular/material/autocomplete";

/**
 * The header search box. Each change shows the matching teams and players of the player index right away, which is
 * loaded when the box gets the focus. Once the user stops typing, the NHL's player search adds the players the index
 * doesn't have, unless the index already fills the results. Best match first, then teams, then this season's stars:
 * 10 results in total (see NhlSearchService.rankResults).
 */
@Component({
    selector: 'app-search-input',
    templateUrl: './search-input.component.html',
    styleUrls: ['./search-input.component.scss'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class SearchInputComponent implements OnDestroy {

  /** Emits when the user picks a result. */
  @Output() public resultSelected = new EventEmitter<void>();

  @ViewChild('input') public inputRef: ElementRef<HTMLInputElement>;

  @ViewChild(MatAutocompleteTrigger) public autocompleteTrigger: MatAutocompleteTrigger;

  public searchValue: string = "";

  public filterResults: SearchResultModel[] = [];

  public typingTimer: ReturnType<typeof setTimeout>;

  public readonly doneTypingInterval = 500;

  public readonly maxSearchItems = 10;

  public readonly minSearchLength = 2;

  /** The results panel width on desktop, wider than the 276px search pill so names and positions fit. */
  public readonly desktopPanelWidth = 360;

  /** The results panel's gap below the input: its margin-top, `$spacing-large`. */
  public readonly panelTopGap = 10;

  /** The space the results panel keeps above the bottom of the window, or above the phone's bottom menu. */
  public readonly panelBottomGutter = 16;

  /** The fixed menu at the bottom of a phone's screen (AppComponent), which the results panel stays above. */
  public static readonly bottomMenuSelector = '.mobile-menu';

  /** The CSS custom property that caps the results panel's height (see updatePanelMaxHeight). */
  public static readonly panelMaxHeightProperty = '--search-panel-max-height';

  /** The number of the latest search, so a response of an older search is ignored. */
  private searchCount = 0;

  /** Fits the open results panel to the window again when the window or the phone keyboard changes its size. */
  private readonly onViewportChange = () => this.updatePanelMaxHeight();

  /** The players the NHL's player search found for the current value. */
  private searchedPlayers: SearchResultModel[] = [];

  constructor(private nhlSearchService: NhlSearchService) {
  }

  public ngOnDestroy(): void {
    clearTimeout(this.typingTimer);
    this.onPanelClosed();
  }

  /**
   * The results panel width: wider than the input on desktop, and the input width on phones (null). 700px is
   * `$mobile-screen-breakpoint`.
   */
  public get panelWidth(): number {
    return window.matchMedia('(min-width: 700px)').matches ? this.desktopPanelWidth : null;
  }

  /**
   * Focuses the input, e.g. when the header opens the phone search.
   */
  public focus(): void {
    this.inputRef?.nativeElement.focus();
  }

  /**
   * Takes the focus off the input, which closes the phone keyboard. Call it before hiding the input: iOS Safari keeps
   * the keyboard's height off the screen when a focused input is hidden, which leaves the fixed mobile menu floating
   * mid-screen.
   */
  public blur(): void {
    this.inputRef?.nativeElement.blur();
  }

  /**
   * Fits the results panel to the window when it opens, and keeps it fitted while it's open.
   */
  public onPanelOpened(): void {
    this.updatePanelMaxHeight();
    window.addEventListener('resize', this.onViewportChange);
    window.visualViewport?.addEventListener('resize', this.onViewportChange);
    window.visualViewport?.addEventListener('scroll', this.onViewportChange);
  }

  /**
   * Scrolls the result the arrow keys moved to fully into view. The autocomplete scrolls to it first, but counts the
   * panel's borders, which inset its scrollbar from the rounded corners, as part of the list, so it leaves the
   * result partly behind the bottom border. This runs after it, before the browser paints.
   */
  public onOptionActivated(event: MatAutocompleteActivatedEvent): void {
    const element = event?.option?._getHostElement();
    if (element) {
      queueMicrotask(() => element.scrollIntoView({block: 'nearest'}));
    }
  }

  /**
   * Stops fitting the results panel to the window once it closes.
   */
  public onPanelClosed(): void {
    window.removeEventListener('resize', this.onViewportChange);
    window.visualViewport?.removeEventListener('resize', this.onViewportChange);
    window.visualViewport?.removeEventListener('scroll', this.onViewportChange);
  }

  /**
   * Caps the results panel's height to the space between the input and the bottom of the window, so its results
   * scroll inside it instead of running off the screen. The stylesheet caps it at 500px too. It's the root element's
   * `--search-panel-max-height`, because the autocomplete emits opened before it renders the panel; only one results
   * panel is ever open.
   */
  public updatePanelMaxHeight(): void {
    const input = this.inputRef?.nativeElement;
    if (!input) {
      return;
    }
    const maxHeight = this.getPanelBottomLimit() - input.getBoundingClientRect().bottom - this.panelTopGap
        - this.panelBottomGutter;
    document.documentElement.style.setProperty(SearchInputComponent.panelMaxHeightProperty,
        Math.max(0, Math.floor(maxHeight)) + 'px');
  }

  /**
   * Where the results panel has to end, in the coordinates of getBoundingClientRect: the bottom of the visible part
   * of the window, which a phone's keyboard shrinks (the visual viewport, not the window), or the top of the phone's
   * bottom menu while it's shown.
   */
  public getPanelBottomLimit(): number {
    const viewport = window.visualViewport;
    const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    // AppComponent's fixed menu; it has no box when hidden by display: none (desktop), and slides off the screen
    // while the page scrolls down
    const menu = document.querySelector(SearchInputComponent.bottomMenuSelector);
    const menuTop = menu?.getClientRects().length ? menu.getBoundingClientRect().top : Infinity;
    return Math.min(viewportBottom, menuTop);
  }

  /**
   * Starts loading the player index when the input gets the focus, so it's there by the first search. The service
   * logs a failure, and the search falls back to the NHL's player search.
   */
  public onFocus(): void {
    this.nhlSearchService.loadPlayerIndex().catch(() => {
      // The service logs the error
    });
  }

  /**
   * Clears the typed value and the results, closes the results panel, and ignores a search still in flight.
   */
  public clear(): void {
    this.autocompleteTrigger?.closePanel();
    clearTimeout(this.typingTimer);
    this.searchCount++;
    this.searchedPlayers = [];
    this.searchValue = "";
    this.filterResults = [];
  }

  /**
   * Clears the search from its clear button, and puts the focus back in the input so the user can type again.
   */
  public onClearClick(): void {
    this.clear();
    this.focus();
  }

  /**
   * Shows the local matches of each change (typing, pasting or clearing) right away, and waits 500ms after the last
   * one before asking the NHL's player search, to make sure the user is done typing.
   */
  public onInput(): void {
    clearTimeout(this.typingTimer);
    this.startSearch();
    this.typingTimer = setTimeout(() => this.searchNew(), this.doneTypingInterval);
  }

  /**
   * Searches for the current value: shows the local matches, and adds the NHL's player search results if they can
   * add anything (NhlSearchService.needsPlayerSearch). It doesn't wait for a player index still loading, which can
   * take seconds while the backend builds it: the player search is asked right away, and the results are ranked
   * again once the index arrives. A failed player search keeps the local matches; the service logs the error.
   */
  public searchNew(): void {
    const searchNumber = this.startSearch();
    if (searchNumber === null) {
      return;
    }
    const query = this.query;
    if (!this.nhlSearchService.needsPlayerSearch(this.getLocalResults(query), this.maxSearchItems)) {
      return;
    }
    this.nhlSearchService.searchPlayers(query, this.maxSearchItems).then(players => {
      if (searchNumber === this.searchCount) {
        this.searchedPlayers = players;
        this.showResults();
      }
    }).catch(() => {
      // The service logs the error. The local matches stay
    });
  }

  /** The trimmed value. */
  private get query(): string {
    return this.searchValue?.trim() ?? "";
  }

  /**
   * Starts a search for the current value: forgets the last one's player search results and shows the local
   * matches. Loads the player index if it hasn't been, and shows the matches again once it has. Returns the search's
   * number, or null for a value too short to search.
   */
  private startSearch(): number {
    const searchNumber = ++this.searchCount;
    this.searchedPlayers = [];
    if (this.query.length < this.minSearchLength) {
      this.filterResults = [];
      return null;
    }
    this.showResults();
    if (!this.nhlSearchService.isPlayerIndexLoaded) {
      this.nhlSearchService.loadPlayerIndex().then(() => {
        if (searchNumber === this.searchCount) {
          this.showResults();
        }
      }).catch(() => {
        // The service logs the error
      });
    }
    return searchNumber;
  }

  /** The teams and indexed players matching a query. */
  private getLocalResults(query: string): SearchResultModel[] {
    return this.nhlSearchService.searchTeams(query).concat(this.nhlSearchService.searchIndexedPlayers(query));
  }

  /** Shows the local matches and the player search results of the current value, ranked. */
  private showResults(): void {
    this.filterResults = NhlSearchService.rankResults(this.getLocalResults(this.query).concat(this.searchedPlayers),
        this.maxSearchItems);
  }
}
