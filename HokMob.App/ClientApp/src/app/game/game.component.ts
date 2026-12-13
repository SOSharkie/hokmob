import {AfterViewInit, Component, OnDestroy, OnInit, ViewEncapsulation, ChangeDetectionStrategy} from '@angular/core';
import {ActivatedRoute, Params} from "@angular/router";
import {NhlGameService} from "@shared/services/nhl-game.service";
import dayjs from "dayjs";
import {DateTimeUtils} from "@shared/utils/date-time-utils";
import {RouterExtensionService} from "@shared/services/router-extension.service";
import {MatDialog} from "@angular/material/dialog";
import {NhlGameInfoUtils} from "@shared/utils/nhl-game-info-utils";
import {NhlTeamLogoUtils} from "@shared/utils/nhl-team-logo-utils";
import {PeriodUtils} from "@shared/utils/period-utils";
import {GameBundle} from "@shared/models/nhl-web-api/game-bundle.model";
import {GameLanding, GameLandingScoringPeriod} from "@shared/models/nhl-web-api/gamecenter-landing.model";
import {PlayByPlay} from "@shared/models/nhl-web-api/play-by-play.model";
import {Boxscore} from "@shared/models/nhl-web-api/boxscore.model";
import {RightRail} from "@shared/models/nhl-web-api/right-rail.model";
import {SeriesStatus} from "@shared/models/nhl-web-api/common.model";
import {NhlGameTypeEnum} from "@shared/enums/nhl-game-type.enum";
import {NhlPeriodTypeEnum} from "@shared/enums/nhl-period-type.enum";
import {GamePlayer} from "@shared/models/nhl-web-api/boxscore.model";
import {StatsUtils} from "@shared/utils/stats-utils";
import {PlayByPlayUtils} from "@shared/utils/play-by-play-utils";
import {ShotMapUtils} from "@shared/utils/shot-map-utils";
import {GameShot} from "@shared/models/game-shot.model";
import {
  PlayerGameDialogComponent,
  PlayerGameDialogData
} from "@app/game/player-game-dialog/player-game-dialog.component";
import {ClubScheduleGame} from "@shared/models/nhl-web-api/club-schedule.model";
import {HighlightVideo, NhlVideoUtils} from "@shared/utils/nhl-video-utils";
import {
  HighlightsDialogComponent,
  HighlightsDialogData
} from "@app/game/highlights-dialog/highlights-dialog.component";
import {
  GoalHighlightDialogComponent,
  GoalHighlightDialogData
} from "@app/game/goal-highlight-dialog/goal-highlight-dialog.component";
import {PlayerClick, PlayerHighlight} from "@shared/models/player-highlight.model";
import {ScrollDirectionService} from "@shared/services/scroll-direction.service";
import {Subject, takeUntil} from "rxjs";
import {ClubStats} from "@shared/models/nhl-web-api/club-stats.model";
import {RatedSeason} from "@shared/models/nhl-history/season-history.model";
import {SeasonHistoryService} from "@shared/services/season-history.service";
import {NaturalStatTrickService} from "@shared/services/natural-stat-trick.service";
import {EspnService} from "@shared/services/espn.service";
import {EspnGameLink} from "@shared/models/espn/espn-game-link.model";
import {NstGameStats} from "@shared/models/natural-stat-trick/nst-game-stats.model";
import {NstStatsUtils} from "@shared/utils/nst-stats-utils";

@Component({
    selector: 'app-game',
    templateUrl: './game.component.html',
    styleUrls: ['./game.component.scss'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class GameComponent implements OnInit, AfterViewInit, OnDestroy {

  public landing: GameLanding;

  public playByPlay: PlayByPlay;

  public boxscore: Boxscore;

  public rightRail: RightRail;

  /**
   * The playoff series status from score/{gameDate}. Only loaded for playoff games.
   */
  public seriesStatus: SeriesStatus;

  /**
   * The NHL.com path of the game's recap video (or its condensed game) from score/{gameDate}. Only loaded for finished
   * games, and missing until NHL.com posts the video.
   */
  public highlightsPath: string;

  /**
   * The game's recap and condensed game that can play in the highlights dialog, from the same score/{gameDate} paths.
   */
  public highlightVideos: HighlightVideo[] = [];

  /**
   * The home team's players with their ratings, best first. Empty without a boxscore or player stats.
   */
  public homePlayers: GamePlayer[] = [];

  public awayPlayers: GamePlayer[] = [];

  /**
   * The game's shots on goal and goals from the play-by-play, for the shot map and the player dialog's shot map. Built
   * again once Natural Stat Trick's stats load, which give each shot its xG.
   */
  public shots: GameShot[] = [];

  /**
   * The player hovered in the goal scorers or an event timeline, highlighted in the top players.
   */
  public highlightedPlayer: PlayerHighlight = null;

  public homeTeamLogo: any;

  public awayTeamLogo: any;

  public gameId: string;

  public stickyHeader: HTMLElement;

  public ngUnsubscribe = new Subject<void>();

  public isIntermission: boolean = false

  /**
   * Set when the game landing can't be loaded.
   */
  public loadFailed: boolean = false;

  public leagueRouterLink: string = "/standings";

  /**
   * The home team's last finished games before this game, most recent first. Only loaded for games that aren't over.
   */
  public homeTeamFormGames: ClubScheduleGame[] = [];

  public awayTeamFormGames: ClubScheduleGame[] = [];

  /**
   * Each team's season totals for the season leaders, from the same season and game type. Only loaded for future
   * games.
   */
  public homeSeasonStats: ClubStats;

  public awaySeasonStats: ClubStats;

  /**
   * The rated games of the season leaders' season, for each player's average HokMob rating. Only loaded when the
   * season and game type of their totals has a history file (SeasonHistoryService.seasons).
   */
  public seasonLeadersRatedSeason: RatedSeason;

  /**
   * Both teams' and each skater's expected goals and Corsi from Natural Stat Trick, for live and finished games.
   * Undefined until NST has them. NST runs a few minutes behind a live game, so they're refreshed until NST marks the
   * game final.
   */
  public advancedStats: NstGameStats;

  /**
   * ESPN's links for a game of today shown on ESPN+ (tvInfo), for the TV label and the watch button. Undefined until
   * they load, and when ESPN has no such game.
   */
  public espnLink: EspnGameLink;

  /** When ESPN's links were last asked for, so a live game without a stream link yet asks again once a minute. */
  private espnLinkRequestedAt = 0;

  private intermissionSecondsRemaining: number;

  private nhlGameUpdateTimerId: number;

  private intermissionTimerId: number;

  private advancedStatsTimerId: number;

  private nextPeriod: string;

  private readonly nhlGameRefreshTime = 10000;

  /**
   * How often NST's stats are refreshed until NST marks the game final. The backend keeps such a game for 3 minutes,
   * so most refreshes come from its cache, and a new NST page shows up within a minute of being fetched.
   */
  private readonly advancedStatsRefreshTime = 60000;

  /**
   * How often a live game whose ESPN+ stream link hasn't shown up yet asks ESPN again. ESPN lists a game's stream once
   * it starts, and the backend keeps ESPN's pages for a minute.
   */
  private readonly espnLinkRefreshTime = 60000;

  /**
   * How many hours after its start a finished game's NST stats are still refreshed until NST marks it final, which it
   * does a few minutes after the game ends. A game NST never finishes isn't asked for forever.
   */
  private readonly advancedStatsRefreshHours = 6;

  private readonly nhlSiteUrl = "https://www.nhl.com";

  public get gameInfoLabel(): string {
    if (this.landing) {
      return NhlGameInfoUtils.getGameDescription(this.landing.gameType, this.seriesStatus);
    }
    return "";
  }

  /**
   * The most widely aired network broadcasting the game, like "TNT" (US national first, then ESPN+, Canadian national
   * and local), "ESPN+" for a game out of the viewer's market without a US national broadcast, or empty if there is
   * none.
   */
  public get tvInfo(): string {
    return NhlGameInfoUtils.getPrimaryNetwork(this.landing?.tvBroadcasts,
        [this.landing?.homeTeam?.id, this.landing?.awayTeam?.id]);
  }

  public get liveGame(): boolean {
    return NhlGameInfoUtils.isLiveGame(this.landing?.gameState);
  }

  public get completedGame(): boolean {
    return NhlGameInfoUtils.isCompletedGame(this.landing?.gameState);
  }

  public get futureGame(): boolean {
    return NhlGameInfoUtils.isFutureGame(this.landing?.gameState);
  }

  public get gameDay(): string {
    if (this.landing) {
      return DateTimeUtils.getDayDisplayValue(dayjs(this.landing.startTimeUTC).toDate());
    }
    return "N/A";
  }

  public get scoringPeriods(): GameLandingScoringPeriod[] {
    return this.landing?.summary?.scoring ?? [];
  }

  /**
   * Whether any goal outside a shootout has been scored.
   */
  public get haveGoalsBeenScored(): boolean {
    return this.scoringPeriods.some(period =>
        period.periodDescriptor?.periodType !== NhlPeriodTypeEnum.SHOOTOUT && period.goals?.length > 0);
  }

  /** The game's day, like "November 29, 2026", or "N/A" before the game loads. */
  public get gameDate(): string {
    if (this.landing) {
      return dayjs(this.landing.startTimeUTC).format("MMMM D, YYYY");
    }
    return "N/A";
  }

  /** The game's start time, like "11:00 AM", which follows the day on desktop. Empty before the game loads. */
  public get gameStartTime(): string {
    if (this.landing) {
      return dayjs(this.landing.startTimeUTC).format("h:mm A");
    }
    return "";
  }

  public get gameVenue(): string {
    return this.landing?.venue?.default ?? "N/A";
  }

  /**
   * Whether the watch button opens the highlights dialog: a finished game with a posted video.
   */
  public get showHighlightsDialog(): boolean {
    return this.completedGame && this.highlightVideos.length > 0;
  }

  /**
   * The ESPN+ link of a live or future game shown on ESPN+ (tvInfo) that ESPN also lists on ESPN+: its stream once
   * it's live, else its ESPN game page. Empty without one.
   */
  public get espnPlusUrl(): string {
    if (this.completedGame || this.tvInfo !== "ESPN+" || !this.espnLink?.onEspnPlus) {
      return "";
    }
    return this.espnLink.streamUrl || this.espnLink.gameUrl || "";
  }

  /**
   * The watch link, when the highlights can't play in the dialog: the ESPN+ link (espnPlusUrl) when there is one, the
   * recap video for a finished game once it's posted, else the NHL.com game center, which lists where to watch a game.
   */
  public get watchLink(): string {
    if (this.espnPlusUrl) {
      return this.espnPlusUrl;
    }
    if (this.completedGame && this.highlightsPath) {
      return this.nhlSiteUrl + this.highlightsPath;
    }
    return this.landing ? this.nhlSiteUrl + "/gamecenter/" + this.landing.id : "";
  }

  public get watchLabel(): string {
    if (this.espnPlusUrl) {
      return "Watch on ESPN+";
    }
    if (this.completedGame) {
      return this.highlightsPath ? "Highlights" : "NHL.com Game Center";
    }
    return "Where to Watch";
  }

  public get watchIcon(): string {
    if (this.espnPlusUrl) {
      return "smart_display";
    }
    return this.completedGame && this.highlightsPath ? "smart_display" : "tv";
  }

  public get backButtonLabel(): string {
    return RouterExtensionService.getBackLabel(this.routerExtensionService.getPreviousUrl(), "Games");
  }

  /**
   * The intermission countdown, like "16:40 till 2nd", or empty outside an intermission.
   */
  public get intermissionTimeRemaining(): string {
    if (this.isIntermission && this.intermissionSecondsRemaining > 0) {
      let minutes = Math.floor(this.intermissionSecondsRemaining / 60);
      let seconds = this.intermissionSecondsRemaining % 60;
      return minutes + ":" + String(seconds).padStart(2, "0") + " till " + this.nextPeriod;
    }
    return "";
  }

  public get showTopPlayers(): boolean {
    return this.homePlayers.length > 0 && this.awayPlayers.length > 0 &&
        (this.completedGame || (this.liveGame && this.playByPlay?.plays?.length > 10));
  }

  /**
   * Whether the season leaders show: a future game, with someone who has played for each team in the totals.
   */
  public get showSeasonLeaders(): boolean {
    const hasPlayers = (stats: ClubStats) => !!stats?.skaters?.some(skater => skater.gamesPlayed > 0) ||
        !!stats?.goalies?.some(goalie => goalie.gamesPlayed > 0);
    return this.futureGame && hasPlayers(this.homeSeasonStats) && hasPlayers(this.awaySeasonStats);
  }

  public get homeCoach(): string {
    return this.rightRail?.gameInfo?.homeTeam?.headCoach?.default;
  }

  public get awayCoach(): string {
    return this.rightRail?.gameInfo?.awayTeam?.headCoach?.default;
  }

  /**
   * Whether the shot map shows: a game that has started, with a shot on goal.
   */
  public get showShotMap(): boolean {
    return !this.futureGame && this.shots.length > 0;
  }

  public get showGameStats(): boolean {
    return !this.futureGame && this.rightRail?.teamGameStats?.length > 0;
  }

  /**
   * Whether NST's stats may still change: a live game, or a game that ended within a few hours, until NST marks it
   * final.
   */
  private get advancedStatsPending(): boolean {
    if (this.advancedStats?.isFinal) {
      return false;
    }
    return this.liveGame || (this.completedGame &&
        dayjs().diff(dayjs(this.landing.startTimeUTC), "hour", true) < this.advancedStatsRefreshHours);
  }

  public get showTeamForm(): boolean {
    return !this.completedGame && (this.homeTeamFormGames.length > 0 || this.awayTeamFormGames.length > 0);
  }

  constructor(public seriesDialog: MatDialog,
              private route: ActivatedRoute,
              private routerExtensionService: RouterExtensionService,
              private nhlGameService: NhlGameService,
              private naturalStatTrickService: NaturalStatTrickService,
              private espnService: EspnService,
              private seasonHistoryService: SeasonHistoryService,
              private scrollDirectionService: ScrollDirectionService) {
  }

  public ngOnInit(): void {
    this.route.params.subscribe((params: Params) => {
      this.gameId = params['id'];
      this.loadGame();
    });
  }

  public ngAfterViewInit(): void {
    this.stickyHeader = document.getElementById("dropdownHeader");
    // The shared scroll listener, so the drop-down header and the app's mobile menu don't listen to scrolling twice.
    // It replays where the page is now, so a header opened on an already scrolled page drops down right away.
    this.scrollDirectionService.scrollY$.pipe(takeUntil(this.ngUnsubscribe)).subscribe(() => {
      this.showDropdownHeader(this.isGameHeaderScrolledPast());
    });
  }

  public ngOnDestroy(): void {
    this.stopContinuousNhlGameUpdates();
    this.stopNhlIntermissionTimer();
    this.stopAdvancedStatsUpdates();
    this.ngUnsubscribe.next();
    this.ngUnsubscribe.complete();
  }

  /**
   * Goes back to the previous page, or without one (the game was opened directly) to the games of the game day.
   */
  public backToPrevious(): void {
    const gameDay = this.landing ? dayjs(this.landing.startTimeUTC).format("YYYYMMDD") : undefined;
    const isToday = !gameDay || gameDay === dayjs().format("YYYYMMDD");
    this.routerExtensionService.back(isToday ? "/" : "/?date=" + gameDay);
  }

  /**
   * Plays the game's highlights in a dialog, starting with the recap.
   */
  public openHighlightsDialog(): void {
    if (!this.showHighlightsDialog) {
      return;
    }
    const data: HighlightsDialogData = {
      videos: this.highlightVideos,
      subtitle: (this.landing.awayTeam?.abbrev ?? "") + " at " + (this.landing.homeTeam?.abbrev ?? "")
    };
    this.seriesDialog.open(HighlightsDialogComponent, {
      width: "960px",
      maxWidth: "94vw",
      backdropClass: "dialog-backdrop",
      // mobile-dialog-panel fills a phone screen (styles.scss)
      panelClass: ["highlights-dialog-panel", "mobile-dialog-panel"],
      autoFocus: false,
      data
    });
  }

  /**
   * Highlights the hovered player in the top players, or clears the highlight when given null. Only on devices that
   * can hover: a tap on a touch screen also fires mouseenter, which would leave the player highlighted.
   */
  public highlightPlayer(highlight: PlayerHighlight): void {
    if (highlight && !window.matchMedia?.("(hover: hover)").matches) {
      return;
    }
    this.highlightedPlayer = highlight ?? null;
  }

  /**
   * Opens the player's game stats. Does nothing for a player without boxscore stats (or without a boxscore).
   */
  public openPlayerGameDialog(playerId: number): void {
    const player = this.findGamePlayer(playerId);
    if (!player) {
      return;
    }
    const data: PlayerGameDialogData = {
      player,
      advancedStats: NstStatsUtils.findPlayer(this.advancedStats, playerId),
      shots: this.shots
    };
    this.seriesDialog.open(PlayerGameDialogComponent, {
      maxWidth: "85vw",
      backdropClass: "dialog-backdrop",
      panelClass: "mobile-dialog-panel",
      data
    });
  }

  /**
   * Opens the combined goal highlight dialog (the scorer's stats and the goal's video) when the clicked goal has a
   * posted highlight clip, or the player game dialog otherwise. Live games and recent goals may not have a clip yet.
   */
  public openGoalOrPlayerDialog(click: PlayerClick): void {
    const goal = click?.eventId != null ?
        this.scoringPeriods.flatMap(period => period.goals ?? []).find(item => item.eventId === click.eventId) :
        undefined;
    const video = NhlVideoUtils.getGoalHighlightVideo(goal);
    if (!video) {
      this.openPlayerGameDialog(click?.playerId);
      return;
    }
    const player = this.findGamePlayer(click.playerId);
    if (!player) {
      return;
    }
    const data: GoalHighlightDialogData = {player, video};
    // The panel class sizes the dialog to its video (goal-highlight-dialog.component.scss)
    this.seriesDialog.open(GoalHighlightDialogComponent, {
      maxWidth: "94vw",
      backdropClass: "dialog-backdrop",
      panelClass: ["goal-highlight-dialog-panel", "mobile-dialog-panel"],
      autoFocus: false,
      data
    });
  }

  private findGamePlayer(playerId: number): GamePlayer {
    return [...this.homePlayers, ...this.awayPlayers].find(item => item.playerId === playerId);
  }

  /**
   * Loads the game, and the series status for playoff games. Starts the 10s refresh for games that aren't over and
   * are live or scheduled today. Shows an error state when the landing can't be loaded.
   */
  private loadGame(): void {
    this.stopContinuousNhlGameUpdates();
    this.stopNhlIntermissionTimer();
    this.stopAdvancedStatsUpdates();
    this.clearGame();
    const gameId = this.gameId;
    this.nhlGameService.getGameBundle(gameId).then(bundle => {
      if (gameId !== this.gameId) {
        return;
      }
      this.applyGameBundle(bundle);
      this.leagueRouterLink = this.landing.gameType === NhlGameTypeEnum.PLAYOFFS ? "/playoffs" : "/standings";
      this.homeTeamLogo = NhlTeamLogoUtils.getTeamPrimaryLogo(this.landing.homeTeam.id);
      this.awayTeamLogo = NhlTeamLogoUtils.getTeamPrimaryLogo(this.landing.awayTeam.id);
      this.loadScoreGame();
      this.loadTeamForm();
      this.loadSeasonLeaders();
      this.loadAdvancedStats();
      this.updateAdvancedStatsRefresh();
      this.loadEspnLink();
      if (!this.completedGame && (this.liveGame || this.gameDay === "Today")) {
        this.startContinuousNhlGameUpdates();
      }
    }).catch(() => {
      if (gameId === this.gameId) {
        this.loadFailed = true;
      }
    });
  }

  private clearGame(): void {
    this.landing = undefined;
    this.playByPlay = undefined;
    this.boxscore = undefined;
    this.rightRail = undefined;
    this.seriesStatus = undefined;
    this.highlightsPath = undefined;
    this.highlightVideos = [];
    this.homePlayers = [];
    this.awayPlayers = [];
    this.shots = [];
    this.highlightedPlayer = null;
    this.homeTeamFormGames = [];
    this.awayTeamFormGames = [];
    this.homeSeasonStats = undefined;
    this.awaySeasonStats = undefined;
    this.seasonLeadersRatedSeason = undefined;
    this.advancedStats = undefined;
    this.espnLink = undefined;
    this.espnLinkRequestedAt = 0;
    this.homeTeamLogo = undefined;
    this.awayTeamLogo = undefined;
    this.isIntermission = false;
    this.loadFailed = false;
    this.leagueRouterLink = "/standings";
  }

  /**
   * Shows new game data. When an optional response is missing (its request failed), the last one is kept.
   */
  private applyGameBundle(bundle: GameBundle): void {
    this.landing = bundle.landing;
    this.playByPlay = bundle.playByPlay ?? this.playByPlay;
    this.boxscore = bundle.boxscore ?? this.boxscore;
    this.rightRail = bundle.rightRail ?? this.rightRail;
    this.shots = ShotMapUtils.getShots(this.playByPlay, this.advancedStats);
    const rosterSpots = PlayByPlayUtils.getRosterSpotMap(this.playByPlay);
    const faceoffCounts = this.playByPlay ? PlayByPlayUtils.getFaceoffCounts(this.playByPlay) : undefined;
    const penaltiesDrawnCounts = this.playByPlay ? PlayByPlayUtils.getPenaltiesDrawnCounts(this.playByPlay) : undefined;
    const assistCounts = this.landing ? StatsUtils.getAssistCounts(this.landing) : undefined;
    this.homePlayers = StatsUtils.getGamePlayers(this.boxscore, true, rosterSpots, faceoffCounts, assistCounts,
        penaltiesDrawnCounts, this.landing);
    this.awayPlayers = StatsUtils.getGamePlayers(this.boxscore, false, rosterSpots, faceoffCounts, assistCounts,
        penaltiesDrawnCounts, this.landing);
    this.updateIntermission();
  }

  /**
   * Loads the game from score/{gameDate} for the series status of a playoff game and the highlights of a finished game.
   * If it fails, the league label falls back to "NHL Playoffs" and the watch link to the NHL.com game center.
   */
  private loadScoreGame(): void {
    if (this.landing.gameType !== NhlGameTypeEnum.PLAYOFFS && !this.completedGame) {
      return;
    }
    const gameId = this.gameId;
    this.nhlGameService.getScoreGame(this.landing.id, this.landing.gameDate).then(scoreGame => {
      if (gameId === this.gameId) {
        this.seriesStatus = scoreGame?.seriesStatus;
        this.highlightsPath = scoreGame?.threeMinRecap ?? scoreGame?.condensedGame;
        this.highlightVideos = NhlVideoUtils.getHighlightVideos(scoreGame);
      }
    }).catch(() => {
      // Already logged by the service
    });
  }

  /**
   * Loads each team's last 5 games before this game for the team form, unless the game is over. It's loaded once, not
   * on refresh. A team whose games can't be loaded gets none, and the section is hidden when neither team has games.
   */
  private loadTeamForm(): void {
    if (this.completedGame) {
      return;
    }
    const gameId = this.gameId;
    const teamFormGames = (teamAbbrev: string): Promise<ClubScheduleGame[]> =>
        this.nhlGameService.getTeamFormGames(teamAbbrev, this.landing).catch((): ClubScheduleGame[] => []);
    Promise.all([teamFormGames(this.landing.homeTeam.abbrev), teamFormGames(this.landing.awayTeam.abbrev)])
        .then(([homeGames, awayGames]) => {
          if (gameId === this.gameId) {
            this.homeTeamFormGames = homeGames;
            this.awayTeamFormGames = awayGames;
          }
        });
  }

  /**
   * Loads both teams' season totals for a future game's season leaders (NhlGameService.getSeasonLeaderStats), once, not
   * on refresh. If they can't be loaded the section stays hidden.
   */
  private loadSeasonLeaders(): void {
    if (!this.futureGame) {
      return;
    }
    const gameId = this.gameId;
    this.nhlGameService.getSeasonLeaderStats(this.landing).then(stats => {
      if (gameId === this.gameId) {
        this.homeSeasonStats = stats.home;
        this.awaySeasonStats = stats.away;
        this.loadSeasonLeadersRatings(stats.home ?? stats.away);
      }
    }).catch(() => {
      // Already logged by the service
    });
  }

  /**
   * Loads the history file of the season leaders' season and game type, for each player's average HokMob rating, when
   * there is one (the playoffs have none). The file is shared with the history, player and team pages and kept for the
   * session. If it fails, the players go without a rating.
   */
  private loadSeasonLeadersRatings(stats: ClubStats): void {
    const season = Number(stats?.season);
    const gameType = stats?.gameType;
    const hasHistory = SeasonHistoryService.seasons.some(option =>
        option.season === season && option.gameType === gameType);
    if (!hasHistory) {
      return;
    }
    const gameId = this.gameId;
    this.seasonHistoryService.getSeasonHistory(season, gameType).then(ratedSeason => {
      if (gameId === this.gameId) {
        this.seasonLeadersRatedSeason = ratedSeason;
      }
    }).catch(() => {
      // Already logged by the service
    });
  }

  /**
   * Loads the expected goals and Corsi of a live or finished game from Natural Stat Trick. If NST doesn't have them yet
   * (a game that just started) or they fail to load, the game stats and player dialog show without them, or keep the
   * ones already shown.
   */
  private loadAdvancedStats(): void {
    if (!this.liveGame && !this.completedGame) {
      return;
    }
    const gameId = this.gameId;
    this.naturalStatTrickService.getGameStats(gameId).then(stats => {
      if (gameId !== this.gameId || !stats) {
        return;
      }
      this.advancedStats = stats;
      this.shots = ShotMapUtils.getShots(this.playByPlay, stats);
      this.updateAdvancedStatsRefresh();
    }).catch(() => {
      // Already logged by the service
    });
  }

  /**
   * Loads ESPN's links for a live game, or a future game of today, shown on ESPN+ (tvInfo), for the ESPN+ link. If
   * they fail to load, or ESPN has no such game, the TV label stays plain text and the watch button goes to NHL.com.
   */
  private loadEspnLink(): void {
    if (this.tvInfo !== "ESPN+" || !(this.liveGame || (this.futureGame && this.gameDay === "Today"))) {
      return;
    }
    const gameId = this.gameId;
    this.espnLinkRequestedAt = Date.now();
    this.espnService.getGameLink(this.landing.gameDate, this.landing.homeTeam?.abbrev, this.landing.awayTeam?.abbrev)
        .then(link => {
          if (gameId === this.gameId && link) {
            this.espnLink = link;
          }
        }).catch(() => {
          // Already logged by the service
        });
  }

  /**
   * Refreshes NST's stats every minute while they may still change (advancedStatsPending), and stops once they can't.
   */
  private updateAdvancedStatsRefresh(): void {
    if (!this.advancedStatsPending) {
      this.stopAdvancedStatsUpdates();
    } else if (!this.advancedStatsTimerId) {
      this.advancedStatsTimerId = setInterval(() => {
        if (this.advancedStatsPending) {
          this.loadAdvancedStats();
        } else {
          this.stopAdvancedStatsUpdates();
        }
      }, this.advancedStatsRefreshTime);
    }
  }

  private stopAdvancedStatsUpdates(): void {
    if (this.advancedStatsTimerId) {
      clearInterval(this.advancedStatsTimerId);
      this.advancedStatsTimerId = null;
    }
  }

  /**
   * Refreshes the game every 10 seconds. Stops once the game is over, after reloading the series status, highlights
   * and NST's stats. A failed refresh keeps the data already shown.
   */
  private startContinuousNhlGameUpdates(): void {
    this.nhlGameUpdateTimerId = setInterval(() => {
      const gameId = this.gameId;
      this.nhlGameService.getGameBundle(gameId).then(bundle => {
        if (gameId !== this.gameId || !this.nhlGameUpdateTimerId) {
          return;
        }
        this.applyGameBundle(bundle);
        // A game that starts while the page is open starts NST's refresh, and its ESPN+ stream link shows up
        this.updateAdvancedStatsRefresh();
        if (this.liveGame && !this.espnLink?.streamUrl &&
            Date.now() - this.espnLinkRequestedAt >= this.espnLinkRefreshTime) {
          this.loadEspnLink();
        }
        if (this.completedGame) {
          this.stopContinuousNhlGameUpdates();
          this.loadScoreGame();
          this.loadAdvancedStats();
        }
      }).catch(() => {
        // Already logged by the service
      });
    }, this.nhlGameRefreshTime);
  }

  private stopContinuousNhlGameUpdates(): void {
    if (this.nhlGameUpdateTimerId) {
      clearInterval(this.nhlGameUpdateTimerId);
      this.nhlGameUpdateTimerId = null;
    }
  }

  /**
   * Updates the intermission countdown from the landing clock, whose secondsRemaining counts the intermission down
   * while clock.inIntermission is true, with periodDescriptor still the period that just ended. A 1s timer keeps the
   * countdown moving between refreshes.
   */
  private updateIntermission(): void {
    let clock = this.landing?.clock;
    this.isIntermission = this.liveGame && !!clock?.inIntermission;
    if (!this.isIntermission) {
      this.intermissionSecondsRemaining = undefined;
      this.stopNhlIntermissionTimer();
      return;
    }
    this.intermissionSecondsRemaining = clock.secondsRemaining;
    this.nextPeriod = PeriodUtils.getNextPeriodLabel(this.landing.periodDescriptor, this.landing.gameType);
    if (!this.intermissionTimerId) {
      this.intermissionTimerId = setInterval(() => {
        this.intermissionSecondsRemaining = Math.max((this.intermissionSecondsRemaining ?? 0) - 1, 0);
      }, 1000);
    }
  }

  private stopNhlIntermissionTimer(): void {
    if (this.intermissionTimerId) {
      clearInterval(this.intermissionTimerId);
      this.intermissionTimerId = null;
    }
  }

  /**
   * Whether the bottom of the page's game header (scorecard, goal scorers and game info) has scrolled off the top.
   * False while the header isn't on the page (loading, failed load).
   */
  private isGameHeaderScrolledPast(): boolean {
    const gameHeader = document.querySelector(".main-game .game-header");
    return !!gameHeader && gameHeader.getBoundingClientRect().bottom <= 0;
  }

  /**
   * Drops the game header down from the top of the page, or pulls it back up.
   */
  private showDropdownHeader(show: boolean): void {
    this.stickyHeader?.classList.toggle("header-show", show);
  }

}
