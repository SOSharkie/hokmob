import {ChangeDetectionStrategy, Component, Input} from '@angular/core';
import {NgTemplateOutlet} from '@angular/common';
import {RouterLink} from '@angular/router';
import {MatIconModule} from '@angular/material/icon';
import dayjs from "dayjs";
import {SeasonTrend, TrendFormGame} from "@shared/models/nhl-history/season-trend.model";
import {NhlTeamUtils} from "@shared/utils/nhl-team-utils";
import {NhlTeamColorUtils} from "@shared/utils/nhl-team-color-utils";
import {NhlTeamLogoUtils} from "@shared/utils/nhl-team-logo-utils";
import {NhlPlayerHeadshotUtils} from "@shared/utils/nhl-player-headshot-utils";
import {RatingColorUtils} from "@shared/utils/rating-color-utils";

/** A bar of a player trend's strip, placed in a box of the strip's height. */
export interface TrendBar {
  game: TrendFormGame;
  /** The bar's offset from the box's bottom and its height, in % of the box. */
  bottom: number;
  height: number;
  /** Whether the strip has negative bars, which are colored by their sign rather than by the trend. */
  isSigned: boolean;
  title: string;
}

/**
 * One trend of the trends page: the team's logo or the player's headshot, the headline and the numbers behind it, the
 * top line stat, and the last games as a strip (a team's results, or one bar per game of a player's stat), with the
 * trend's games highlighted. The whole card links to the player's page, or the team page's trends tab.
 *
 * Standalone, so the trends page and the team page's trends tab can both load it with the trends code when they're
 * opened, out of the main bundle.
 */
@Component({
    selector: 'app-trend-card',
    templateUrl: './trend-card.component.html',
    styleUrls: ['./trend-card.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [NgTemplateOutlet, RouterLink, MatIconModule]
})
export class TrendCardComponent {

  /** A bar's least height, in % of the box, so a game of 0 still shows. */
  private static readonly minBarHeight = 6;

  @Input()
  public trend: SeasonTrend;

  /** The trend's place in its list, from 1. */
  @Input()
  public rank: number;

  /** The season, for a player's headshot of the right team. */
  @Input()
  public season: number;

  /** Whether the card links to its page. The team page's trends tab turns it off: the card would link to itself. */
  @Input()
  public linked: boolean = true;

  /**
   * Whether the card shows whose trend it is: the logo or headshot and the name. The team page's trends tab leaves them
   * out, since the page is the team's, which leaves the headline room for one line in a row of three.
   */
  @Input()
  public showSubject: boolean = true;

  /** Shows a placeholder at the card's size instead, while the season loads. */
  @Input()
  public loading: boolean = false;

  public get isPlayer(): boolean {
    return this.trend?.subject === "player";
  }

  public get isUp(): boolean {
    return this.trend?.direction === "up";
  }

  public get isDown(): boolean {
    return this.trend?.direction === "down";
  }

  /** The marker by the rank: Hot, Cold or Steady, with its icon. */
  public get marker(): {label: string, icon: string} {
    if (this.isUp) {
      return {label: "Hot", icon: "lucide:trending-up"};
    }
    return this.isDown ? {label: "Cold", icon: "lucide:trending-down"} : {label: "Steady", icon: "lucide:move-right"};
  }

  public get link(): (string | number)[] {
    return this.isPlayer ? ["/player", this.trend.playerId] : ["/team", this.trend?.teamId];
  }

  /** A team trend opens the team page on its trends tab. */
  public get linkQueryParams(): {tab: string} {
    return this.isPlayer ? null : {tab: "trends"};
  }

  public get headshot(): string {
    return NhlPlayerHeadshotUtils.getHeadshotUrl(this.season, NhlTeamUtils.getTeam(this.trend?.teamId)?.triCode,
        this.trend?.playerId);
  }

  /** The team's logo, fitted in its box like TeamLogoComponent, which this lazy loaded card doesn't import. */
  public get teamLogo(): string {
    return NhlTeamLogoUtils.getTeamPrimaryLogo(this.trend?.teamId);
  }

  /** The team's color, lightened to stand out on the card, for the glow behind the logo or headshot. */
  public get teamColor(): string {
    return NhlTeamColorUtils.getTeamColorOnCard(this.trend?.teamId);
  }

  /** A player's position and team, like "D · VAN". */
  public get playerDetail(): string {
    return this.trend?.position + " · " + NhlTeamUtils.getTeam(this.trend?.teamId)?.triCode;
  }

  /** A rating stat's color, as an average over the two weeks. */
  public get ratingColor(): string {
    return this.trend?.isRating ? RatingColorUtils.getColor(Number(this.trend.stat), "seasonAverage") : null;
  }

  /** The bars of a player trend's strip: from the middle when a value is negative, from the bottom otherwise. */
  public get bars(): TrendBar[] {
    const form = this.trend?.form ?? [];
    const isSigned = form.some(game => game.value < 0);
    const max = Math.max(...form.map(game => Math.abs(game.value)), 0) || 1;
    const room = isSigned ? 50 : 100;
    return form.map(game => {
      const height = Math.max(TrendCardComponent.minBarHeight / (isSigned ? 2 : 1), Math.abs(game.value) / max * room);
      return {
        game,
        bottom: isSigned ? (game.value < 0 ? 50 - height : 50) : 0,
        height,
        isSigned,
        title: this.getGameTitle(game)
      };
    });
  }

  /** A game's tooltip, like "Nov 25 vs CHI: W 4-2". */
  public getGameTitle(game: TrendFormGame): string {
    return dayjs(game.date).format("MMM D") + (game.isHome ? " vs " : " @ ") +
        (NhlTeamUtils.getTeam(game.opponentId)?.triCode ?? "") + ": " + game.note;
  }

  public showBlankHeadshot(event: Event): void {
    NhlPlayerHeadshotUtils.showBlankHeadshot(event);
  }
}
