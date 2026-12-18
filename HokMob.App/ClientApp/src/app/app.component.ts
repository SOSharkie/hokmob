import {Component, OnDestroy, OnInit, ChangeDetectionStrategy} from '@angular/core';
import {NavigationEnd, Router} from "@angular/router";
import {Subject, takeUntil} from "rxjs";
import {RouterExtensionService} from "@shared/services/router-extension.service";
import {MatIconRegistry} from "@angular/material/icon";
import {DomSanitizer} from "@angular/platform-browser";
import {registerLucideIcons} from "@shared/icons/lucide-icons";
import {ScrollDirectionService} from "@shared/services/scroll-direction.service";

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AppComponent implements OnInit, OnDestroy {

  public clientHeight: number;

  public title = 'hokmob';

  public ngUnsubscribe = new Subject<void>();

  public menuUrl: string = '';

  /**
   * Whether the mobile menu at the bottom of the page is shown. It slides off screen while the page scrolls down, and
   * comes back on the way up, at the top of the page and at the bottom of it.
   */
  public isMobileMenuShown: boolean = true;

  public get isGamesSelected(): boolean {
    return this.menuUrl === '/' || this.menuUrl.startsWith('/?date=')
  }

  /** Whether the stats page or one of its category tables is open, with or without a game type. */
  public get isStatsSelected(): boolean {
    return this.menuUrl === '/stats' || this.menuUrl.startsWith('/stats?') || this.menuUrl.startsWith('/stats/');
  }

  /** Whether the standings page is open, with or without a standings type. */
  public get isStandingsSelected(): boolean {
    return this.menuUrl === '/standings' || this.menuUrl.startsWith('/standings?');
  }

  /** Whether the teams page is open, with or without its query parameters. Not a team's own page. */
  public get isTeamsSelected(): boolean {
    return this.menuUrl === '/teams' || this.menuUrl.startsWith('/teams?');
  }

  /**
   * Whether a game's tagging page is open (not its picker), which shows without the header, footer and menu, so it fits
   * in a narrow window docked beside the stream.
   */
  public get isTaggingPage(): boolean {
    return /^\/tag\/[^/?#]+/.test(this.menuUrl);
  }

  /** Whether the players page is open, with or without a season. */
  public get isPlayersSelected(): boolean {
    return this.menuUrl === '/players' || this.menuUrl.startsWith('/players?');
  }

  /**
   *
   * @param router - The angular router.
   * @param routerExtensionService - Router extension service used for storing previous URL, needs to be defined here
   * in the app component even though it is not used.
   * @param iconRegistry - Angular Material's icon registry, where the Lucide SVG icons are registered.
   * @param sanitizer - Marks the bundled icon SVGs as trusted.
   * @param scrollDirectionService - The shared scroll listener, which hides the mobile menu on the way down.
   */
  constructor(private router: Router,
              private routerExtensionService: RouterExtensionService,
              iconRegistry: MatIconRegistry,
              sanitizer: DomSanitizer,
              private scrollDirectionService: ScrollDirectionService) {
    this.clientHeight = window.innerHeight;
    registerLucideIcons(iconRegistry, sanitizer);
  }

  public ngOnInit(): void {
    this.router.events.pipe(takeUntil(this.ngUnsubscribe)).subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.menuUrl = event.url;
      }
      window.scrollTo(0, 0);
    });
    this.scrollDirectionService.scrollingUp$.pipe(takeUntil(this.ngUnsubscribe)).subscribe(scrollingUp => {
      this.isMobileMenuShown = scrollingUp;
    });
  }

  public ngOnDestroy(): void {
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }
}
