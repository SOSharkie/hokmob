import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatIconRegistry } from '@angular/material/icon';
import { LUCIDE_ICONS } from '@shared/icons/lucide-icons';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { AppTestingModule } from '@shared/testing/app-testing.module';
import { ScrollDirectionService } from '@shared/services/scroll-direction.service';
import { AppComponent } from './app.component';

describe('AppComponent', () => {
  let scrollingUp: BehaviorSubject<boolean>;

  beforeEach(async () => {
    scrollingUp = new BehaviorSubject<boolean>(true);
    await TestBed.configureTestingModule({
      imports: [
        AppTestingModule
      ],
      declarations: [
        AppComponent
      ],
      providers: [
        {provide: ScrollDirectionService, useValue: {scrollingUp$: scrollingUp.asObservable()}}
      ],
      schemas: [ CUSTOM_ELEMENTS_SCHEMA ]
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it(`should have as title 'hokmob'`, () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app.title).toEqual('hokmob');
  });

  it('should render the mobile menu', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('#games-item')?.textContent).toContain('Games');
  });

  it('should link the Players page as the mobile menu\'s last item, and select it there', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const items = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.mobile-menu .menu-item'));
    expect(items.map(item => item.textContent.trim())).toEqual(['Games', 'Standings', 'Teams', 'Stats', 'Players']);

    const players = fixture.nativeElement.querySelector('#players-item') as HTMLElement;
    expect(players.classList).not.toContain('selected');
    fixture.componentInstance.menuUrl = '/players';
    fixture.detectChanges();
    expect(players.classList).toContain('selected');
  });

  it('should select Standings with a standings type in the URL, and not on another page', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const standings = fixture.nativeElement.querySelector('#playoffs-item') as HTMLElement;
    for (const url of ['/standings', '/standings?standingsType=byDivision']) {
      fixture.componentInstance.menuUrl = url;
      fixture.detectChanges();
      expect(standings.classList).withContext(url).toContain('selected');
    }

    fixture.componentInstance.menuUrl = '/players';
    fixture.detectChanges();
    expect(standings.classList).not.toContain('selected');
  });

  it('should select Teams on the teams page, with or without query parameters, and not on a team\'s page', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const teams = fixture.nativeElement.querySelector('#teams-item') as HTMLElement;
    for (const url of ['/teams', '/teams?season=20252026']) {
      fixture.componentInstance.menuUrl = url;
      fixture.detectChanges();
      expect(teams.classList).withContext(url).toContain('selected');
    }

    for (const url of ['/team/28', '/team/28?tab=team-stats', '/standings']) {
      fixture.componentInstance.menuUrl = url;
      fixture.detectChanges();
      expect(teams.classList).withContext(url).not.toContain('selected');
    }
  });

  it('should select Players with a season in the URL, and not on another page', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const players = fixture.nativeElement.querySelector('#players-item') as HTMLElement;
    fixture.componentInstance.menuUrl = '/players?season=20252026';
    fixture.detectChanges();
    expect(players.classList).toContain('selected');

    fixture.componentInstance.menuUrl = '/standings';
    fixture.detectChanges();
    expect(players.classList).not.toContain('selected');
  });

  it('should select Stats on the stats page, with a game type, and on a category table', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const stats = fixture.nativeElement.querySelector('#stats-item') as HTMLElement;
    for (const url of ['/stats', '/stats?gameType=P', '/stats/points', '/stats/save-percentage?gameType=R']) {
      fixture.componentInstance.menuUrl = url;
      fixture.detectChanges();
      expect(stats.classList).withContext(url).toContain('selected');
    }

    fixture.componentInstance.menuUrl = '/standings';
    fixture.detectChanges();
    expect(stats.classList).not.toContain('selected');
  });

  it('should hide the mobile menu while the page scrolls down, and bring it back on the way up', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const menu = fixture.nativeElement.querySelector('.mobile-menu') as HTMLElement;
    expect(fixture.componentInstance.isMobileMenuShown).toBeTrue();
    expect(menu.classList).not.toContain('hidden');

    scrollingUp.next(false);
    fixture.detectChanges();
    expect(fixture.componentInstance.isMobileMenuShown).toBeFalse();
    expect(menu.classList).toContain('hidden');

    scrollingUp.next(true);
    fixture.detectChanges();
    expect(fixture.componentInstance.isMobileMenuShown).toBeTrue();
    expect(menu.classList).not.toContain('hidden');
  });

  it('should show a game\'s tagging page without the header, footer and menu, but not the game picker', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-header')).not.toBeNull();

    fixture.componentInstance.menuUrl = '/tag/2025020952';
    fixture.detectChanges();
    expect(fixture.componentInstance.isTaggingPage).toBeTrue();
    expect(compiled.querySelector('app-header')).toBeNull();
    expect(compiled.querySelector('app-footer')).toBeNull();
    expect(compiled.querySelector('.mobile-menu').classList).toContain('removed');
    expect(compiled.querySelector('.app-container').classList).toContain('tagging-page');

    for (const url of ['/tag', '/tag?x=1', '/team/20', '/']) {
      fixture.componentInstance.menuUrl = url;
      expect(fixture.componentInstance.isTaggingPage).withContext(url).toBeFalse();
    }
  });

  it('should stop listening to the scroll direction when it is destroyed', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    fixture.destroy();

    scrollingUp.next(false);
    expect(fixture.componentInstance.isMobileMenuShown).toBeTrue();
  });

  it('should register the Lucide icons used by the menus', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const iconRegistry = TestBed.inject(MatIconRegistry);
    const mobileIcons = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.mobile-menu mat-icon'))
      .map(icon => icon.getAttribute('svgIcon'));

    expect(mobileIcons).toEqual(['lucide:calendar-days', 'lucide:list-ordered', 'lucide:shield',
      'lucide:chart-no-axes-column', 'lucide:users']);
    for (const name of Object.keys(LUCIDE_ICONS)) {
      const svg = await firstValueFrom(iconRegistry.getNamedSvgIcon(name, 'lucide'));
      expect(svg.getAttribute('viewBox')).withContext(name).toBe('0 0 24 24');
    }
  });
});
