// Lists a season's games for the data scripts (build-season-data.js, build-edge-data.js, build-play-by-play.js and the
// update-history-season skill's season-status.js), from api-web's weekly schedule (api-web.nhle.com/v1/schedule/{date}).
// Since 2026-12 the stats API's game report only answers a single game (cayenneExp=id=...): any other filter, or none,
// is HTTP 400 "Invalid filter". See "The game list" under "History data" in docs/nhl-api.md.
//
// The rows keep the stats API game report's field names, so the scripts read them as before.

const apiWebUrl = 'https://api-web.nhle.com/v1/';
const statsUrl = 'https://api.nhle.com/stats/rest/en/';
/** api-web allows about one request a second. */
const minIntervalMs = 1100;
const maxAttempts = 6;
const timeoutMs = 60000;

/**
 * The stats API's gameStateId for each api-web gameState. A game is final at OFF (7), when its stats are official;
 * FINAL comes first, as the game ends.
 */
const gameStateIds = {FUT: 1, PRE: 2, LIVE: 3, CRIT: 4, FINAL: 6, OFF: 7};
/** The gameStateId of a finished game, whose stats are in the stats API's reports. */
const finalGameState = 7;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

let nextRequestAt = 0;

/** Gets a JSON response, paced at minIntervalMs, retrying a 429 (after its Retry-After), a 5xx or a network error. */
async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    const wait = nextRequestAt - Date.now();
    if (wait > 0) {
      await sleep(wait);
    }
    nextRequestAt = Date.now() + minIntervalMs;
    let response = null;
    let failure;
    try {
      response = await fetch(url, {signal: AbortSignal.timeout(timeoutMs)});
      if (response.ok) {
        return await response.json();
      }
      failure = new Error(`HTTP ${response.status} for ${url}`);
    } catch (error) {
      failure = error;
    }
    const retryable = !response || response.status === 429 || response.status >= 500;
    if (!retryable || attempt >= maxAttempts) {
      throw failure;
    }
    const retryAfter = Number(response?.headers.get('retry-after'));
    await sleep(response?.status === 429 && retryAfter ? (retryAfter + 2) * 1000 : 5000 * attempt);
  }
}

/** A date string like "2026-10-07", plus some days. */
function addDays(date, days) {
  const day = new Date(date + 'T12:00:00Z');
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().substring(0, 10);
}

/** The stats API row of a season, for its dates: the id filter still works on its season report. */
async function getSeasonDates(season) {
  const row = (await getJson(`${statsUrl}season?cayenneExp=${encodeURIComponent(`id=${season}`)}`)).data?.[0];
  if (!row?.startDate || !row.regularSeasonEndDate || !row.endDate) {
    throw new Error(`The stats API has no dates for season ${season}`);
  }
  return {
    start: row.startDate.substring(0, 10),
    regularSeasonEnd: row.regularSeasonEndDate.substring(0, 10),
    end: row.endDate.substring(0, 10)
  };
}

/** One api-web schedule game as a stats API game report row. */
function toGameRow(game, gameDate) {
  return {
    id: game.id,
    season: game.season,
    gameType: game.gameType,
    gameDate,
    gameState: game.gameState,
    gameStateId: gameStateIds[game.gameState] ?? 0,
    gameScheduleState: game.gameScheduleState,
    homeTeamId: game.homeTeam?.id,
    visitingTeamId: game.awayTeam?.id,
    homeScore: game.homeTeam?.score,
    visitingScore: game.awayTeam?.score
  };
}

/**
 * Every game of a season and game type, sorted by id, read week by week from api-web's schedule: about 30 requests
 * for a regular season, a few seconds each. A game's gameDate is its day in the schedule, the Eastern date the stats
 * API gives.
 *
 * @param {number} season Like 20262027.
 * @param {number} gameType 2 for the regular season, 3 for the playoffs.
 * @returns {Promise<object[]>} Rows with id, season, gameType, gameDate, gameState, gameStateId (7 when final),
 *     gameScheduleState, homeTeamId, visitingTeamId, homeScore and visitingScore.
 */
async function getSeasonGames(season, gameType) {
  const dates = await getSeasonDates(season);
  // The playoffs start right after the regular season, and a week's schedule starts on the day asked for
  let date = gameType === 3 ? addDays(dates.regularSeasonEnd, 1) : dates.start;
  const last = gameType === 3 ? dates.end : dates.regularSeasonEnd;
  const games = new Map();
  while (date && date <= last) {
    const week = await getJson(`${apiWebUrl}schedule/${date}`);
    for (const day of week.gameWeek ?? []) {
      for (const game of day.games ?? []) {
        if (game.season === season && game.gameType === gameType) {
          games.set(game.id, toGameRow(game, day.date));
        }
      }
    }
    const next = week.nextStartDate;
    date = next && next > date ? next : addDays(date, 7);
  }
  return [...games.values()].sort((gameA, gameB) => gameA.id - gameB.id);
}

module.exports = {getSeasonGames, finalGameState};
