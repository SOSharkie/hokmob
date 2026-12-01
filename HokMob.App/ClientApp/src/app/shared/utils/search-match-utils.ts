/**
 * A name prepared for matching by SearchMatchUtils: its normalized words, and the words run together from each word
 * on ("connormcdavid", "mcdavid"), so a query typed without its spaces still matches.
 */
export interface SearchName {
  tokens: string[];
  compacts: string[];
}

/**
 * The header search's matching: ignores case, accents and punctuation, and forgives a typo or two. A match has a
 * tier, lower being better, which the search ranks by before anything else.
 */
export class SearchMatchUtils {

  /** Every query word is a whole word or the start of one: "mcd" or "connor mcdavid". */
  public static readonly prefixTier = 0;

  /** A query word appears inside a word: "david" in "McDavid". */
  public static readonly substringTier = 1;

  /** One typo: a wrong, missing, extra or swapped letter, like "mcdavd" or "mcdaivd". */
  public static readonly oneEditTier = 2;

  /** Two typos, only for a word of 8 letters or more. */
  public static readonly twoEditTier = 3;

  /** The shortest query word that can contain a typo. */
  private static readonly minFuzzyLength = 4;

  /** The shortest query word that can contain two typos. */
  private static readonly minTwoEditLength = 8;

  /**
   * The shortest query word whose typo can be in the part typed so far ("mcdva" for McDavid); shorter ones match
   * too much.
   */
  private static readonly minFuzzyPrefixLength = 5;

  /** The shortest query word matched inside a word. */
  private static readonly minSubstringLength = 3;

  /**
   * Lowercases a text, takes the accents off its letters, drops apostrophes and periods ("O'Reilly" is "oreilly",
   * "T.J." is "tj"), and turns anything else that isn't a letter or digit into a single space.
   */
  public static normalize(text: string): string {
    return (text ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/['’.]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
  }

  /**
   * Prepares the names of one result, like a team's full name, place name and abbreviation, for matching.
   */
  public static toSearchName(...names: string[]): SearchName {
    const tokens: string[] = [];
    const compacts: string[] = [];
    for (const name of names) {
      const words = SearchMatchUtils.normalize(name).split(" ").filter(word => word);
      words.forEach((word, index) => {
        tokens.push(word);
        compacts.push(words.slice(index).join(""));
      });
    }
    return {tokens, compacts};
  }

  /**
   * Returns the tier of a name's match for a query, or null when it doesn't match. Every word of the query has to
   * match a word of the name, and the worst of them is the tier; or the query without spaces can match the name's
   * words run together.
   *
   * @param query - The query, normalized (SearchMatchUtils.normalize).
   * @param name - The name, from toSearchName.
   */
  public static getMatchTier(query: string, name: SearchName): number | null {
    if (!query || !name) {
      return null;
    }
    const queryTokens = query.split(" ");
    let tier = 0;
    for (const queryToken of queryTokens) {
      const tokenTier = SearchMatchUtils.getBestTier(queryToken, name.tokens);
      if (tokenTier === null) {
        tier = null;
        break;
      }
      tier = Math.max(tier, tokenTier);
    }
    if (tier === SearchMatchUtils.prefixTier) {
      return tier;
    }
    if (queryTokens.length > 1) {
      // Only a whole or started run of words: a typo in it matches too much ("connor mc" for "Connor Murphy")
      const compactQuery = queryTokens.join("");
      return name.compacts.some(compact => compact.startsWith(compactQuery)) ? SearchMatchUtils.prefixTier : tier;
    }
    const compactTier = SearchMatchUtils.getBestTier(query, name.compacts);
    return tier === null || (compactTier !== null && compactTier < tier) ? compactTier : tier;
  }

  /** The best tier of one query word against any of the words, or null. */
  private static getBestTier(queryToken: string, tokens: string[]): number | null {
    let best: number = null;
    for (const token of tokens) {
      const tier = SearchMatchUtils.getTokenTier(queryToken, token);
      if (tier !== null && (best === null || tier < best)) {
        best = tier;
        if (best === SearchMatchUtils.prefixTier) {
          break;
        }
      }
    }
    return best;
  }

  /** The tier of one query word against one word, or null. */
  private static getTokenTier(queryToken: string, token: string): number | null {
    if (token.startsWith(queryToken)) {
      return SearchMatchUtils.prefixTier;
    }
    if (queryToken.length >= SearchMatchUtils.minSubstringLength && token.includes(queryToken)) {
      return SearchMatchUtils.substringTier;
    }
    const maxEdits = queryToken.length >= SearchMatchUtils.minTwoEditLength ? 2
        : queryToken.length >= SearchMatchUtils.minFuzzyLength ? 1 : 0;
    if (maxEdits === 0) {
      return null;
    }
    const matchPrefix = queryToken.length >= SearchMatchUtils.minFuzzyPrefixLength;
    const edits = SearchMatchUtils.getEditDistance(queryToken, token, matchPrefix, maxEdits);
    if (edits > maxEdits) {
      return null;
    }
    return edits === 1 ? SearchMatchUtils.oneEditTier : SearchMatchUtils.twoEditTier;
  }

  /**
   * The number of single letter edits (a wrong, missing or extra letter, or two neighbors swapped) that turn the
   * query into the word, or into its start when matchPrefix is set. Anything above maxEdits is returned as
   * maxEdits + 1, and words whose lengths are too far apart aren't compared.
   */
  public static getEditDistance(query: string, word: string, matchPrefix: boolean, maxEdits: number): number {
    if (!matchPrefix && Math.abs(query.length - word.length) > maxEdits) {
      return maxEdits + 1;
    }
    // A prefix match never needs more of the word than the query's length plus the edits
    const target = matchPrefix ? word.slice(0, query.length + maxEdits) : word;
    if (target.length < query.length - maxEdits) {
      return maxEdits + 1;
    }
    const columns = target.length + 1;
    let beforePrevious: number[] = null;
    let previous = Array.from({length: columns}, (_, index) => index);
    for (let i = 1; i <= query.length; i++) {
      const row = [i];
      let rowMin = i;
      for (let j = 1; j < columns; j++) {
        const cost = query[i - 1] === target[j - 1] ? 0 : 1;
        let value = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + cost);
        if (beforePrevious && i > 1 && j > 1 && query[i - 1] === target[j - 2] && query[i - 2] === target[j - 1]) {
          value = Math.min(value, beforePrevious[j - 2] + 1);
        }
        row.push(value);
        rowMin = Math.min(rowMin, value);
      }
      if (rowMin > maxEdits) {
        return maxEdits + 1;
      }
      beforePrevious = previous;
      previous = row;
    }
    const distance = matchPrefix ? Math.min(...previous) : previous[columns - 1];
    return Math.min(distance, maxEdits + 1);
  }
}
