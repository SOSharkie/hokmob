import {NhlGameTypeEnum} from "@shared/enums/nhl-game-type.enum";
import {NhlPeriodTypeEnum} from "@shared/enums/nhl-period-type.enum";
import {NhlPlayTypeEnum} from "@shared/enums/nhl-play-type.enum";
import {Play} from "@shared/models/nhl-web-api/play-by-play.model";
import {GameClockSyncUtils} from "@shared/utils/game-clock-sync-utils";

/** A moment on the game clock: a period and the seconds elapsed in it. */
export interface GameClockPosition {
  period: number;
  elapsed: number;
}

/**
 * The tagging page's clock helpers: period lengths, the score bug's time remaining both ways (typed in a clock check,
 * shown on the page), and what the play-by-play says up to a clock.
 */
export class TaggingClockUtils {

  /**
   * A period's length in seconds: 20 minutes for periods 1 to 3 and playoff overtime, 5 for regular season and
   * preseason overtime.
   *
   * @param period - The period number (4 and up are overtime).
   * @param gameType - The game's type.
   */
  public static getPeriodLength(period: number, gameType: NhlGameTypeEnum): number {
    return period <= 3 || gameType === NhlGameTypeEnum.PLAYOFFS ? 1200 : 300;
  }

  /**
   * A clock check's digits as typed, read as the score bug's time remaining: the last two digits are seconds and the
   * ones before them minutes ("1247" is 12:47, "45" is 0:45). Five digits start with the period ("21247" is 12:47 of
   * the second). Null when the seconds are 60 or more, or there are no digits.
   *
   * @param digits - The digits typed after K.
   */
  public static parseClockDigits(digits: string): {period: number | null; remaining: number} | null {
    if (!digits || !/^[0-9]{1,5}$/.test(digits)) {
      return null;
    }
    const period = digits.length === 5 ? Number(digits.charAt(0)) : null;
    const time = digits.length === 5 ? digits.substring(1) : digits;
    const seconds = Number(time.slice(-2));
    const minutes = time.length > 2 ? Number(time.slice(0, -2)) : 0;
    if (seconds >= 60 || period === 0) {
      return null;
    }
    return {period, remaining: minutes * 60 + seconds};
  }

  /**
   * A clock check's period and elapsed seconds, from the digits typed (time remaining) and the period the page is in.
   * Null when the digits can't be read or the time is longer than the period.
   *
   * @param digits - The digits typed after K.
   * @param currentPeriod - The period the page's clock is in, used when the digits don't give one (1 when unknown).
   * @param gameType - The game's type, for overtime's length.
   */
  public static toClockCheck(digits: string, currentPeriod: number | null,
                             gameType: NhlGameTypeEnum): GameClockPosition | null {
    const parsed = TaggingClockUtils.parseClockDigits(digits);
    if (!parsed) {
      return null;
    }
    const period = parsed.period ?? currentPeriod ?? 1;
    const length = TaggingClockUtils.getPeriodLength(period, gameType);
    if (parsed.remaining > length) {
      return null;
    }
    return {period, elapsed: length - parsed.remaining};
  }

  /**
   * The time remaining as the score bug shows it, like "12:47", from elapsed seconds: rounded up, since the score bug
   * only ticks down once a whole second has gone.
   *
   * @param period - The period number.
   * @param elapsed - Elapsed seconds in the period.
   * @param gameType - The game's type, for overtime's length.
   */
  public static formatRemaining(period: number, elapsed: number, gameType: NhlGameTypeEnum): string {
    if (period == null || elapsed == null) {
      return '--:--';
    }
    const remaining = Math.max(0, Math.ceil(TaggingClockUtils.getPeriodLength(period, gameType) - elapsed - 1e-6));
    return Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0');
  }

  /**
   * A period's short label: "P1" to "P3", "OT" for the first overtime and "2OT" on for the playoffs' later ones.
   */
  public static getPeriodLabel(period: number): string {
    if (period == null) {
      return '';
    }
    if (period <= 3) {
      return 'P' + period;
    }
    return period === 4 ? 'OT' : (period - 3) + 'OT';
  }

  /** Whether position A comes before position B on the game clock (negative), at it (0) or after it. */
  public static compare(positionA: GameClockPosition, positionB: GameClockPosition): number {
    return positionA.period - positionB.period || positionA.elapsed - positionB.elapsed;
  }

  /**
   * The plays up to a clock (inclusive, so a goal at the whistle is counted while stopped on it), in game order,
   * without the shootout.
   *
   * @param plays - The play-by-play's plays.
   * @param position - The page's clock.
   */
  public static getPlaysUpTo(plays: Play[], position: GameClockPosition): Play[] {
    if (!position) {
      return [];
    }
    return (plays ?? [])
        .filter(play => play.periodDescriptor && play.periodDescriptor.periodType !== NhlPeriodTypeEnum.SHOOTOUT &&
            TaggingClockUtils.compare(TaggingClockUtils.positionOf(play), position) <= 0)
        .sort((playA, playB) => playA.sortOrder - playB.sortOrder);
  }

  /**
   * The score up to a clock, by team, from the goals in the play-by-play: what the tagger has seen, never more.
   *
   * @param plays - The play-by-play's plays.
   * @param position - The page's clock, or null before the first sync (0-0).
   * @param awayTeamId - The away team.
   * @param homeTeamId - The home team.
   */
  public static getScoreAt(plays: Play[], position: GameClockPosition | null, awayTeamId: number,
                           homeTeamId: number): {away: number; home: number} {
    const goals = TaggingClockUtils.getPlaysUpTo(plays, position).filter(play => play.typeDescKey === NhlPlayTypeEnum.GOAL);
    return {
      away: goals.filter(play => play.details?.eventOwnerTeamId === awayTeamId).length,
      home: goals.filter(play => play.details?.eventOwnerTeamId === homeTeamId).length
    };
  }

  /**
   * The situation code (like "1551") at a clock: the last play's at or before it that has one.
   *
   * @param plays - The play-by-play's plays.
   * @param position - The clock.
   */
  public static getSituationCodeAt(plays: Play[], position: GameClockPosition | null): string | null {
    const played = TaggingClockUtils.getPlaysUpTo(plays, position).filter(play => play.situationCode);
    return played.length ? played[played.length - 1].situationCode : null;
  }

  /** A play's position on the game clock. */
  public static positionOf(play: Play): GameClockPosition {
    return {period: play.periodDescriptor.number, elapsed: GameClockSyncUtils.getSeconds(play.timeInPeriod)};
  }

}
