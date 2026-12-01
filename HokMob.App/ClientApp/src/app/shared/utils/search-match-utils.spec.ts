import {SearchMatchUtils} from './search-match-utils';

describe('SearchMatchUtils', () => {

  function tier(query: string, ...names: string[]): number | null {
    return SearchMatchUtils.getMatchTier(SearchMatchUtils.normalize(query), SearchMatchUtils.toSearchName(...names));
  }

  describe('normalize', () => {
    it('should lowercase, drop accents and punctuation, and collapse spaces', () => {
      expect(SearchMatchUtils.normalize('  Tim   STÜTZLE ')).toBe('tim stutzle');
      expect(SearchMatchUtils.normalize('Alexis Lafrenière')).toBe('alexis lafreniere');
      expect(SearchMatchUtils.normalize("Ryan O'Reilly")).toBe('ryan oreilly');
      expect(SearchMatchUtils.normalize('Oliver Ekman-Larsson')).toBe('oliver ekman larsson');
      expect(SearchMatchUtils.normalize('T.J. Brodie')).toBe('tj brodie');
    });

    it('should return an empty string for a missing text', () => {
      expect(SearchMatchUtils.normalize(null)).toBe('');
      expect(SearchMatchUtils.normalize('  ')).toBe('');
    });
  });

  describe('getMatchTier', () => {
    it('should ignore case and accents', () => {
      expect(tier('MCDAVID', 'Connor McDavid')).toBe(SearchMatchUtils.prefixTier);
      expect(tier('stutzle', 'Tim Stützle')).toBe(SearchMatchUtils.prefixTier);
      expect(tier('STÜTZ', 'Tim Stützle')).toBe(SearchMatchUtils.prefixTier);
    });

    it('should match a whole word or the start of one', () => {
      expect(tier('connor', 'Connor McDavid')).toBe(SearchMatchUtils.prefixTier);
      expect(tier('mc', 'Connor McDavid')).toBe(SearchMatchUtils.prefixTier);
      expect(tier('connor mc', 'Connor McDavid')).toBe(SearchMatchUtils.prefixTier);
      expect(tier('mcdavid connor', 'Connor McDavid')).toBe(SearchMatchUtils.prefixTier);
    });

    it('should match a word inside a word from 3 letters', () => {
      expect(tier('david', 'Connor McDavid')).toBe(SearchMatchUtils.substringTier);
      expect(tier('av', 'Connor McDavid')).toBeNull();
    });

    it('should forgive one typo from 4 letters', () => {
      expect(tier('mcdavd', 'Connor McDavid')).toBe(SearchMatchUtils.oneEditTier);
      expect(tier('mcdaivd', 'Connor McDavid')).toBe(SearchMatchUtils.oneEditTier);
      expect(tier('mcddavid', 'Connor McDavid')).toBe(SearchMatchUtils.oneEditTier);
      expect(tier('makr', 'Cale Makar')).toBe(SearchMatchUtils.oneEditTier);
      expect(tier('mak', 'Cale Makar')).toBe(SearchMatchUtils.prefixTier);
      expect(tier('mkr', 'Cale Makar')).toBeNull();
    });

    it('should forgive a typo in the start of a word from 5 letters', () => {
      expect(tier('mcdva', 'Connor McDavid')).toBe(SearchMatchUtils.oneEditTier);
      expect(tier('celbr', 'Macklin Celebrini')).toBe(SearchMatchUtils.oneEditTier);
      expect(tier('pens', 'Pittsburgh Penguins')).toBeNull();
    });

    it('should forgive two typos from 8 letters', () => {
      expect(tier('draisatl', 'Leon Draisaitl')).toBe(SearchMatchUtils.oneEditTier);
      expect(tier('driasatl', 'Leon Draisaitl')).toBe(SearchMatchUtils.twoEditTier);
      expect(tier('mcdvd', 'Connor McDavid')).toBeNull();
    });

    it('should match a query typed without its spaces', () => {
      expect(tier('connormcdavid', 'Connor McDavid')).toBe(SearchMatchUtils.prefixTier);
      expect(tier('ekmanlarsson', 'Oliver Ekman-Larsson')).toBe(SearchMatchUtils.prefixTier);
      expect(tier('conor mcdavid', 'Connor McDavid')).toBe(SearchMatchUtils.oneEditTier);
      expect(tier('conormcdavid', 'Connor McDavid')).toBe(SearchMatchUtils.oneEditTier);
    });

    it('should need every word of the query to match', () => {
      expect(tier('connor hughes', 'Connor McDavid')).toBeNull();
      expect(tier('connor mc', 'Connor Murphy')).toBeNull();
      expect(tier('jack hughes', 'Jack Hughes')).toBe(SearchMatchUtils.prefixTier);
    });

    it('should match any of several names', () => {
      expect(tier('bos', 'Boston Bruins', 'Boston', 'Bruins', 'BOS')).toBe(SearchMatchUtils.prefixTier);
      expect(tier('bruns', 'Boston Bruins', 'Boston', 'Bruins', 'BOS')).toBe(SearchMatchUtils.oneEditTier);
    });

    it('should not match an empty query or name', () => {
      expect(tier('', 'Connor McDavid')).toBeNull();
      expect(SearchMatchUtils.getMatchTier('mc', null)).toBeNull();
    });
  });

  describe('getEditDistance', () => {
    it('should count a wrong, missing, extra or swapped letter as one edit', () => {
      expect(SearchMatchUtils.getEditDistance('makar', 'makar', false, 2)).toBe(0);
      expect(SearchMatchUtils.getEditDistance('mekar', 'makar', false, 2)).toBe(1);
      expect(SearchMatchUtils.getEditDistance('makr', 'makar', false, 2)).toBe(1);
      expect(SearchMatchUtils.getEditDistance('makaar', 'makar', false, 2)).toBe(1);
      expect(SearchMatchUtils.getEditDistance('mkaar', 'makar', false, 2)).toBe(1);
    });

    it('should cap the distance at one more than the most edits', () => {
      expect(SearchMatchUtils.getEditDistance('abcdef', 'uvwxyz', false, 2)).toBe(3);
      expect(SearchMatchUtils.getEditDistance('ab', 'abcdef', false, 1)).toBe(2);
    });

    it('should compare with the start of the word for a prefix match', () => {
      expect(SearchMatchUtils.getEditDistance('mcdva', 'mcdavid', true, 1)).toBe(1);
      expect(SearchMatchUtils.getEditDistance('mcdav', 'mcdavid', true, 1)).toBe(0);
      expect(SearchMatchUtils.getEditDistance('mcdva', 'mcdavid', false, 1)).toBe(2);
    });
  });
});
