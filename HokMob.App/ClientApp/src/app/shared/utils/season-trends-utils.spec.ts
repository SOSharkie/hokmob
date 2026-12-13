import {SeasonTrendsUtils} from '@shared/utils/season-trends-utils';
import {SeasonHistoryService} from '@shared/services/season-history.service';
import {
  derivedSeasonHistoryInProgress,
  derivedSeasonHistoryWithRepeatedGame,
  mockSeasonHistory
} from '@shared/testing/nhl-api-mocks/nhl-api-mocks';
import {SeasonHistory} from '@shared/models/nhl-history/season-history.model';
import {SeasonTrend, SeasonTrends, TrendType} from '@shared/models/nhl-history/season-trend.model';

describe('SeasonTrendsUtils', () => {

  /** NJD 0 @ BOS 4 on 2026-04-14, Jeremy Swayman's shutout. */
  const shutoutGameId = 2025021292;
  const bruinsId = 6;
  const devilsId = 1;

  function getTrends(history: SeasonHistory): SeasonTrends {
    return SeasonTrendsUtils.getTrends(history, SeasonHistoryService.rateSeason(history));
  }

  /** The fixture with the shutout played 5 more times, from 2026-04-15 to 2026-04-19. */
  function repeatedShutout(): SeasonTrends {
    return getTrends(derivedSeasonHistoryWithRepeatedGame(shutoutGameId, 5));
  }

  function findTrend(trends: SeasonTrend[], type: TrendType, id: number): SeasonTrend {
    return trends.find(trend => trend.type === type && (trend.playerId ?? trend.teamId) === id);
  }

  /** A made up trend for the picking tests: only the fields the pick reads matter. */
  function candidate(type: TrendType, id: number, score: number, direction: 'up' | 'down' = 'up'): SeasonTrend {
    return {type, subject: 'team', direction, teamId: id, name: String(id), stat: '', statLabel: '', headline: '',
      detail: '', score, formKind: 'results', formLabel: 'Results', form: []};
  }

  describe('getOvertimeGames', () => {
    it("should find the fixture's one overtime game from its winning goalie's time", () => {
      // BOS 5 @ CAR 6 went to overtime, Brandon Bussi playing 61:13; WPG 3-2 STL and CAR 2 @ NYI 1 didn't
      expect(SeasonTrendsUtils.getOvertimeGames(mockSeasonHistory()))
          .toEqual([false, false, false, true, false, false, false]);
    });
  });

  describe('getRecord', () => {
    it('should count wins, regulation losses and overtime losses', () => {
      expect(SeasonTrendsUtils.getRecord([{result: 'W'}, {result: 'OT'}, {result: 'L'}, {result: 'W'}])).toBe('2-1-1');
      expect(SeasonTrendsUtils.getRecord([])).toBe('0-0-0');
    });
  });

  describe('getZScores', () => {
    it('should give each value its standard deviations from the mean', () => {
      const zScores = SeasonTrendsUtils.getZScores([1, 2, 3]);
      expect(zScores[0]).toBeCloseTo(-1.2247, 4);
      expect(zScores[1]).toBe(0);
      expect(zScores[2]).toBeCloseTo(1.2247, 4);
    });

    it('should give 0 to values that are all the same, and nothing to no values', () => {
      expect(SeasonTrendsUtils.getZScores([4, 4])).toEqual([0, 0]);
      expect(SeasonTrendsUtils.getZScores([])).toEqual([]);
    });
  });

  describe('pickTrends', () => {
    it('should take the highest scores, highest first', () => {
      const picks = SeasonTrendsUtils.pickTrends([
        candidate('scoring', 1, 1.2), candidate('win-streak', 2, 3), candidate('possession', 3, 2),
        candidate('power-play', 4, 1.1), candidate('goal-differential', 5, 2.5), candidate('form-swing', 6, 1.5)
      ]);
      expect(picks.map(pick => pick.teamId)).toEqual([2, 5, 3, 6, 1]);
    });

    it('should take one trend per team and at most two of a kind', () => {
      const picks = SeasonTrendsUtils.pickTrends([
        candidate('win-streak', 1, 5), candidate('scoring', 1, 4), candidate('win-streak', 2, 3.5),
        candidate('win-streak', 3, 3), candidate('scoring', 4, 2), candidate('power-play', 5, 1.5),
        candidate('possession', 6, 1.2)
      ]);
      expect(picks.map(pick => pick.type + ' ' + pick.teamId))
          .toEqual(['win-streak 1', 'win-streak 2', 'scoring 4', 'power-play 5', 'possession 6']);
    });

    it('should fill the list with low scores only when there are too few above the minimum', () => {
      const picks = SeasonTrendsUtils.pickTrends([
        candidate('scoring', 1, 0.4), candidate('win-streak', 2, 2), candidate('possession', 3, 0.8)
      ]);
      expect(picks.map(pick => pick.teamId)).toEqual([2, 3, 1]);
    });

    it('should give the last spot to a cold trend when every pick is hot', () => {
      const picks = SeasonTrendsUtils.pickTrends([
        candidate('win-streak', 1, 4), candidate('scoring', 2, 3.5), candidate('possession', 3, 3),
        candidate('power-play', 4, 2.5), candidate('form-swing', 5, 2), candidate('winless-streak', 6, 1.6, 'down')
      ]);
      expect(picks.map(pick => pick.teamId)).toEqual([1, 2, 3, 4, 6]);
    });

    it('should keep every hot pick when the best cold trend scores too low', () => {
      const picks = SeasonTrendsUtils.pickTrends([
        candidate('win-streak', 1, 4), candidate('scoring', 2, 3.5), candidate('possession', 3, 3),
        candidate('power-play', 4, 2.5), candidate('form-swing', 5, 2), candidate('winless-streak', 6, 1.2, 'down')
      ]);
      expect(picks.map(pick => pick.teamId)).toEqual([1, 2, 3, 4, 5]);
    });

    it('should give nothing for no candidates', () => {
      expect(SeasonTrendsUtils.pickTrends([])).toEqual([]);
    });
  });

  describe('getOrdinal', () => {
    it('should give every rank its suffix', () => {
      expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 32].map(SeasonTrendsUtils.getOrdinal))
          .toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '32nd']);
    });
  });

  describe('getTeamTrends', () => {
    it("should give a team's three best trends, only the team's own", () => {
      const trends = SeasonTrendsUtils.getTeamTrends(derivedSeasonHistoryWithRepeatedGame(shutoutGameId, 5), null,
          bruinsId);
      expect(trends.teamId).toBe(bruinsId);
      expect(trends.from).toBe('2026-04-06');
      expect(trends.through).toBe('2026-04-19');
      expect(trends.trends.map(trend => trend.headline)).toEqual([
        'The Bruins have won 6 straight',
        'The Bruins are outscoring everyone',
        "The Bruins' offense is surging"
      ]);
      trends.trends.forEach(trend => {
        expect(trend.subject).toBe('team');
        expect(trend.teamId).toBe(bruinsId);
        expect(trend.playerId).toBeUndefined();
      });
    });

    it('should leave out a point streak that only adds a game to the win streak', () => {
      // The OT loss in Carolina and 6 wins: a 7 game point streak, which the win streak already tells
      const trends = SeasonTrendsUtils.getTeamTrends(derivedSeasonHistoryWithRepeatedGame(shutoutGameId, 5), null,
          bruinsId, 10);
      expect(trends.trends.map(trend => trend.type)).not.toContain('team-point-streak');
    });

    it("should tell a losing team's trends as cold", () => {
      const trends = SeasonTrendsUtils.getTeamTrends(derivedSeasonHistoryWithRepeatedGame(shutoutGameId, 5), null,
          devilsId);
      expect(trends.trends.map(trend => trend.headline)).toEqual([
        'The Devils are winless in 6',
        'The Devils are getting outscored',
        'The Devils are leaking goals'
      ]);
      expect(trends.trends.every(trend => trend.direction === 'down')).toBeTrue();
    });

    it('should fall back on the record over the two weeks when nothing else can be told', () => {
      // The Bruins played twice in the fixture's last two weeks, too few to compare with the league
      const [record] = SeasonTrendsUtils.getTeamTrends(mockSeasonHistory(), null, bruinsId).trends;
      expect(record.type).toBe('recent-form');
      expect(record.stat).toBe('1-0-1');
      expect(record.headline).toBe('The Bruins are winning');
      expect(record.detail).toBe('Outscoring opponents 9-6 in 2 games since Apr 1, and 1-0-1 on the season.');
    });

    it('should rank a team in the league when its own trends run out, one trend per stat', () => {
      const trends = SeasonTrendsUtils.getTeamTrends(derivedSeasonHistoryWithRepeatedGame(shutoutGameId, 5), null,
          bruinsId, 20).trends;
      const statLabels = trends.map(trend => trend.statLabel);
      expect(new Set(statLabels).size).toBe(statLabels.length);
      const ranks = trends.filter(trend => trend.type === 'league-rank');
      expect(ranks.length).toBeGreaterThan(0);
      ranks.forEach(rank => expect(rank.headline).toMatch(/^The Bruins rank \d+(st|nd|rd|th) in .+$/));
      // Every real trend scores above the record, and the record above the ranks
      const recordIndex = trends.findIndex(trend => trend.type === 'recent-form');
      trends.slice(recordIndex + 1).forEach(trend => expect(trend.type).toBe('league-rank'));
    });

    it('should mark a middling record steady', () => {
      // NYI 3-2 CAR instead of 1-2 on 2026-04-14 (in regulation): Carolina 1-1-0 in the fixture's last two weeks
      const history = mockSeasonHistory();
      history.games.homeScore[history.games.id.indexOf(2025021293)] = 3;
      const [record] = SeasonTrendsUtils.getTeamTrends(history, null, 12).trends;
      expect(record.type).toBe('recent-form');
      expect(record.stat).toBe('1-1-0');
      expect(record.direction).toBe('steady');
      expect(record.headline).toBe('The Hurricanes are holding steady');
    });

    it('should mark a rank hot or cold only at the ends of the league', () => {
      // The Bruins and the Devils are the only teams with three games in the two weeks, so each is 1st or 2nd: the
      // top and bottom of a two team league
      const history = derivedSeasonHistoryWithRepeatedGame(shutoutGameId, 5);
      const ranks = [bruinsId, devilsId].flatMap(teamId => SeasonTrendsUtils.getTeamTrends(history, null, teamId, 20)
          .trends.filter(trend => trend.type === 'league-rank'));
      expect(ranks.length).toBeGreaterThan(0);
      ranks.forEach(rank => expect(rank.direction).withContext(rank.headline)
          .toBe(rank.headline.includes(' rank 1st ') ? 'up' : 'down'));
    });

    it("should draw a team's goals for or against as bars, the two weeks' games in the trend", () => {
      const history = derivedSeasonHistoryWithRepeatedGame(shutoutGameId, 5);
      const scoring = SeasonTrendsUtils.getTeamTrends(history, null, bruinsId).trends
          .find(trend => trend.type === 'scoring');
      expect(scoring.formKind).toBe('bars');
      expect(scoring.formLabel).toBe('Goals for');
      // The 6-5 overtime loss in Carolina, then 6 shutout wins
      expect(scoring.form.map(game => game.label)).toEqual(['5', '4', '4', '4', '4', '4', '4']);
      expect(scoring.form.map(game => game.value)).toEqual([5, 4, 4, 4, 4, 4, 4]);
      expect(scoring.form.every(game => game.inTrend)).toBeTrue();
      expect(scoring.form[0].note).toBe('OT 5-6');

      const leaking = SeasonTrendsUtils.getTeamTrends(history, null, devilsId).trends
          .find(trend => trend.type === 'goals-against');
      expect(leaking.formKind).toBe('bars');
      expect(leaking.formLabel).toBe('Goals against');
      expect(leaking.form.slice(-6).map(game => game.value)).toEqual([4, 4, 4, 4, 4, 4]);
      expect(leaking.form[leaking.form.length - 1].note).toBe('L 0-4');
    });

    it("should draw a league rank in goals as bars, and power play goals with the game's score", () => {
      const trends = SeasonTrendsUtils.getTeamTrends(derivedSeasonHistoryWithRepeatedGame(shutoutGameId, 5), null,
          bruinsId, 20).trends.filter(trend => trend.type === 'league-rank');
      // The stats the Bruins' own trends don't already tell: their goal differential, scoring and goals against do
      expect(trends.map(trend => trend.headline.replace(/^The Bruins rank \d+\w+ in /, ''))).toEqual(
          jasmine.arrayWithExactContents(['power play goals', '5v5 shot share']));
      expect(trends.find(trend => trend.headline.endsWith(' in 5v5 shot share')).formKind).toBe('results');
      const powerPlay = trends.find(trend => trend.headline.endsWith(' in power play goals'));
      expect(powerPlay.formKind).toBe('bars');
      expect(powerPlay.formLabel).toBe('Power play goals');
      powerPlay.form.forEach(game => expect(game.note).toMatch(/^(W|OT|L) \d+-\d+, \d+ power play goals?$/));
    });

    it('should give no trends to a team without a game in the two weeks', () => {
      // Washington only played the fixture's November game
      expect(SeasonTrendsUtils.getTeamTrends(mockSeasonHistory(), null, 15).trends).toEqual([]);
    });
  });

  describe('getTrends', () => {
    it("should look at the two weeks up to a finished season's last game", () => {
      const trends = getTrends(mockSeasonHistory());
      expect(trends.season).toBe(20252026);
      expect(trends.gameType).toBe(2);
      expect(trends.through).toBe('2026-04-14');
      expect(trends.from).toBe('2026-04-01');
      expect(trends.inProgress).toBeFalse();
    });

    it("should end a season in progress on its file's throughDate", () => {
      const history = derivedSeasonHistoryInProgress();
      history.throughDate = '2026-04-16';
      const trends = getTrends(history);
      expect(trends.through).toBe('2026-04-16');
      expect(trends.from).toBe('2026-04-03');
      expect(trends.inProgress).toBeTrue();
    });

    it('should find no streaks in 7 scattered games', () => {
      const trends = getTrends(mockSeasonHistory());
      const streaks: TrendType[] = ['win-streak', 'winless-streak', 'team-point-streak', 'point-streak', 'goal-streak'];
      [...trends.teams, ...trends.players].forEach(trend =>
          expect(streaks).withContext(trend.headline).not.toContain(trend.type));
    });

    it('should give no trends for a season without games', () => {
      const history = mockSeasonHistory();
      [history.games, history.skaters, history.goalies].forEach(table =>
          Object.keys(table).forEach(field => (table as unknown as Record<string, unknown[]>)[field] = []));
      const trends = getTrends(history);
      expect(trends.teams).toEqual([]);
      expect(trends.players).toEqual([]);
      expect(trends.from).toBeNull();
      expect(trends.through).toBeNull();
    });

    it("should tell a team's winning streak, with the run's score and the season's record", () => {
      const trends = repeatedShutout();
      expect(trends.through).toBe('2026-04-19');
      // The OT loss in Carolina, then 6 shutout wins
      const bruins = findTrend(trends.teams, 'win-streak', bruinsId);
      expect(bruins.subject).toBe('team');
      expect(bruins.direction).toBe('up');
      expect(bruins.name).toBe('Boston Bruins');
      expect(bruins.stat).toBe('6');
      expect(bruins.headline).toBe('The Bruins have won 6 straight');
      expect(bruins.detail).toBe('Outscoring opponents 24-0 in the run, and 6-0-1 on the season.');
    });

    it("should tell a team's winless streak", () => {
      const devils = findTrend(repeatedShutout().teams, 'winless-streak', devilsId);
      expect(devils.direction).toBe('down');
      expect(devils.stat).toBe('6');
      expect(devils.headline).toBe('The Devils are winless in 6');
      expect(devils.detail).toBe('0-6-0 since Apr 14, outscored 24-0.');
    });

    it("should show a team's last games, with the streak's games in it", () => {
      const bruins = findTrend(repeatedShutout().teams, 'win-streak', bruinsId);
      expect(bruins.formKind).toBe('results');
      expect(bruins.formLabel).toBe('Results');
      expect(bruins.form.map(game => game.label)).toEqual(['OT', 'W', 'W', 'W', 'W', 'W', 'W']);
      expect(bruins.form.map(game => game.inTrend)).toEqual([false, true, true, true, true, true, true]);
      expect(bruins.form[0].note).toBe('OT 5-6');
      expect(bruins.form[0].opponentId).toBe(12);
      expect(bruins.form[0].isHome).toBeFalse();
      expect(bruins.form[1].note).toBe('W 4-0');
    });

    it('should keep at most five trends a list, one per team or player, highest score first', () => {
      const trends = repeatedShutout();
      for (const list of [trends.teams, trends.players]) {
        expect(list.length).toBeLessThanOrEqual(SeasonTrendsUtils.trendsPerSubject);
        const subjects = list.map(trend => trend.playerId ?? trend.teamId);
        expect(new Set(subjects).size).toBe(subjects.length);
        list.slice(1).forEach((trend, index) => expect(trend.score).toBeLessThanOrEqual(list[index].score));
      }
      expect(trends.teams.every(trend => trend.subject === 'team')).toBeTrue();
      expect(trends.players.every(trend => trend.subject === 'player')).toBeTrue();
    });

    it("should tell a goalie's run of saves, as his save percentage", () => {
      const swayman = repeatedShutout().players.find(trend => trend.name === 'Jeremy Swayman');
      expect(swayman.type).toBe('goalie-hot');
      expect(swayman.position).toBe('G');
      expect(swayman.teamId).toBe(bruinsId);
      expect(swayman.headline).toBe('Swayman is standing tall in net');
      expect(swayman.formKind).toBe('bars');
      expect(swayman.formLabel).toBe('Saves above average');
      // He also played (and was pulled from) the overtime game in Carolina, inside the two weeks
      expect(swayman.form.length).toBe(7);
      expect(swayman.form.every(game => game.inTrend)).toBeTrue();
      expect(swayman.form[0].value).toBeLessThan(0);
      swayman.form.slice(1).forEach(game => expect(game.value).toBeGreaterThan(0));
    });

    it("should tell a goalie's bad run", () => {
      const daws = repeatedShutout().players.find(trend => trend.name === 'Nico Daws');
      expect(daws.type).toBe('goalie-cold');
      expect(daws.direction).toBe('down');
      expect(daws.headline).toBe('Daws is struggling in net');
      expect(daws.detail).toContain('in 6 games since Apr 6');
      expect(daws.detail).toContain('(0-6-0)');
    });

    it("should tell a skater's point streak, with his goals and assists in it", () => {
      // David Pastrnak had 2 assists in Carolina and one in each shutout
      const pastrnak = repeatedShutout().players.find(trend => trend.name === 'David Pastrnak');
      expect(pastrnak.type).toBe('point-streak');
      expect(pastrnak.stat).toBe('7');
      expect(pastrnak.headline).toBe('Pastrnak has a point in 7 straight');
      expect(pastrnak.detail).toBe('0 goals and 8 assists in the run, and 8 points in 7 games this season.');
      expect(pastrnak.formLabel).toBe('Points');
      expect(pastrnak.form.map(game => game.label)).toEqual(['2', '1', '1', '1', '1', '1', '1']);
      expect(pastrnak.form[0].note).toBe('2 points');
      expect(pastrnak.form[1].note).toBe('1 point');
    });

    it("should tell a skater's goal streak, and the goals before it", () => {
      const trends = repeatedShutout();
      // Mark Kastelic scored twice in each shutout, and not in Carolina
      const kastelic = trends.players.find(trend => trend.name === 'Mark Kastelic');
      expect(kastelic.type).toBe('goal-streak');
      expect(kastelic.headline).toBe('Kastelic has scored in 6 straight');
      expect(kastelic.detail).toBe('12 goals in the run, after 0 goals in 1 game before it.');
      expect(kastelic.form.map(game => game.inTrend)).toEqual([false, true, true, true, true, true, true]);
      // Morgan Geekie scored in every game
      const geekie = trends.players.find(trend => trend.name === 'Morgan Geekie');
      expect(geekie.detail).toBe('9 goals in the run, a goal in every game this season.');
    });
  });
});
