import {TaggingClockUtils} from "@shared/utils/tagging-clock-utils";
import {NhlGameTypeEnum} from "@shared/enums/nhl-game-type.enum";
import {mockGamePlayByPlay} from "@shared/testing/nhl-api-mocks/nhl-api-mocks";
import {Play} from "@shared/models/nhl-web-api/play-by-play.model";

describe('TaggingClockUtils', () => {

  /** Calgary at Anaheim, March 1 2026: 2-2 after regulation, decided in a shootout. */
  let plays: Play[];
  const calgary = 20;
  const anaheim = 24;

  beforeEach(() => {
    plays = mockGamePlayByPlay(2025020952).plays;
  });

  describe('getPeriodLength', () => {
    it('should be 20 minutes for regulation and playoff overtime, 5 for regular season overtime', () => {
      expect(TaggingClockUtils.getPeriodLength(1, NhlGameTypeEnum.REGULAR_SEASON)).toBe(1200);
      expect(TaggingClockUtils.getPeriodLength(3, NhlGameTypeEnum.PLAYOFFS)).toBe(1200);
      expect(TaggingClockUtils.getPeriodLength(4, NhlGameTypeEnum.REGULAR_SEASON)).toBe(300);
      expect(TaggingClockUtils.getPeriodLength(4, NhlGameTypeEnum.PRESEASON)).toBe(300);
      expect(TaggingClockUtils.getPeriodLength(5, NhlGameTypeEnum.PLAYOFFS)).toBe(1200);
    });
  });

  describe('parseClockDigits', () => {
    it('should read the last two digits as seconds and the ones before as minutes', () => {
      expect(TaggingClockUtils.parseClockDigits('1247')).toEqual({period: null, remaining: 767});
      expect(TaggingClockUtils.parseClockDigits('947')).toEqual({period: null, remaining: 587});
      expect(TaggingClockUtils.parseClockDigits('45')).toEqual({period: null, remaining: 45});
      expect(TaggingClockUtils.parseClockDigits('7')).toEqual({period: null, remaining: 7});
    });

    it('should read a fifth digit, in front, as the period', () => {
      expect(TaggingClockUtils.parseClockDigits('21247')).toEqual({period: 2, remaining: 767});
    });

    it('should refuse 60 seconds or more, period 0 and anything but digits', () => {
      expect(TaggingClockUtils.parseClockDigits('1275')).toBeNull();
      expect(TaggingClockUtils.parseClockDigits('01247')).toBeNull();
      expect(TaggingClockUtils.parseClockDigits('12:47')).toBeNull();
      expect(TaggingClockUtils.parseClockDigits('')).toBeNull();
      expect(TaggingClockUtils.parseClockDigits(null)).toBeNull();
    });
  });

  describe('toClockCheck', () => {
    it('should turn the time remaining into elapsed seconds in the page\'s period', () => {
      expect(TaggingClockUtils.toClockCheck('1247', 2, NhlGameTypeEnum.REGULAR_SEASON)).toEqual({period: 2, elapsed: 433});
      expect(TaggingClockUtils.toClockCheck('2000', 1, NhlGameTypeEnum.REGULAR_SEASON)).toEqual({period: 1, elapsed: 0});
    });

    it('should use the period typed, or the first before any sync', () => {
      expect(TaggingClockUtils.toClockCheck('31000', 1, NhlGameTypeEnum.REGULAR_SEASON)).toEqual({period: 3, elapsed: 600});
      expect(TaggingClockUtils.toClockCheck('1000', null, NhlGameTypeEnum.REGULAR_SEASON)).toEqual({period: 1, elapsed: 600});
    });

    it('should count overtime from its own length', () => {
      expect(TaggingClockUtils.toClockCheck('432', 4, NhlGameTypeEnum.REGULAR_SEASON)).toEqual({period: 4, elapsed: 28});
      expect(TaggingClockUtils.toClockCheck('432', 4, NhlGameTypeEnum.PLAYOFFS)).toEqual({period: 4, elapsed: 928});
    });

    it('should refuse a time longer than the period, or one it can\'t read', () => {
      expect(TaggingClockUtils.toClockCheck('2001', 1, NhlGameTypeEnum.REGULAR_SEASON)).toBeNull();
      expect(TaggingClockUtils.toClockCheck('600', 4, NhlGameTypeEnum.REGULAR_SEASON)).toBeNull();
      expect(TaggingClockUtils.toClockCheck('99', 1, NhlGameTypeEnum.REGULAR_SEASON)).toBeNull();
    });
  });

  describe('formatRemaining', () => {
    it('should show the time remaining as the score bug does, rounded up', () => {
      expect(TaggingClockUtils.formatRemaining(2, 433, NhlGameTypeEnum.REGULAR_SEASON)).toBe('12:47');
      expect(TaggingClockUtils.formatRemaining(2, 432.4, NhlGameTypeEnum.REGULAR_SEASON)).toBe('12:48');
      expect(TaggingClockUtils.formatRemaining(1, 0, NhlGameTypeEnum.REGULAR_SEASON)).toBe('20:00');
      expect(TaggingClockUtils.formatRemaining(1, 1200, NhlGameTypeEnum.REGULAR_SEASON)).toBe('0:00');
      expect(TaggingClockUtils.formatRemaining(4, 255, NhlGameTypeEnum.REGULAR_SEASON)).toBe('0:45');
    });

    it('should show dashes without a clock', () => {
      expect(TaggingClockUtils.formatRemaining(null, null, NhlGameTypeEnum.REGULAR_SEASON)).toBe('--:--');
    });
  });

  it('should label the periods and overtimes', () => {
    expect([1, 3, 4, 5, 6].map(period => TaggingClockUtils.getPeriodLabel(period))).toEqual(['P1', 'P3', 'OT', '2OT', '3OT']);
    expect(TaggingClockUtils.getPeriodLabel(null)).toBe('');
  });

  describe('getScoreAt', () => {
    it('should count only the goals up to the clock, a goal at the whistle included', () => {
      // Calgary's power play goal at 16:10 of the second made it 2-1
      expect(TaggingClockUtils.getScoreAt(plays, {period: 2, elapsed: 969}, calgary, anaheim)).toEqual({away: 1, home: 1});
      expect(TaggingClockUtils.getScoreAt(plays, {period: 2, elapsed: 970}, calgary, anaheim)).toEqual({away: 2, home: 1});
    });

    it('should leave the shootout out', () => {
      expect(TaggingClockUtils.getScoreAt(plays, {period: 5, elapsed: 0}, calgary, anaheim)).toEqual({away: 2, home: 2});
    });

    it('should be 0-0 before the first sync', () => {
      expect(TaggingClockUtils.getScoreAt(plays, null, calgary, anaheim)).toEqual({away: 0, home: 0});
      expect(TaggingClockUtils.getScoreAt(undefined, {period: 3, elapsed: 1200}, calgary, anaheim)).toEqual({away: 0, home: 0});
    });
  });

  describe('getSituationCodeAt', () => {
    it('should read the last play\'s code at or before the clock', () => {
      // Five on four during Calgary's power play, five on five after the faceoff that followed its goal
      expect(TaggingClockUtils.getSituationCodeAt(plays, {period: 2, elapsed: 965})).toBe('1541');
      expect(TaggingClockUtils.getSituationCodeAt(plays, {period: 2, elapsed: 970})).toBe('1551');
    });

    it('should be null without a clock', () => {
      expect(TaggingClockUtils.getSituationCodeAt(plays, null)).toBeNull();
    });
  });

  it('should keep plays up to the clock in game order', () => {
    const played = TaggingClockUtils.getPlaysUpTo(plays, {period: 1, elapsed: 8});
    expect(played[0].typeDescKey).toBe('period-start');
    expect(played.map(play => play.typeDescKey)).toContain('faceoff');
    expect(played.every(play => play.periodDescriptor.number === 1)).toBeTrue();
    expect(TaggingClockUtils.compare({period: 1, elapsed: 1200}, {period: 2, elapsed: 0})).toBeLessThan(0);
  });

});
