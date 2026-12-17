using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using HokMob.App.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Caching.Memory;

namespace HokMob.App.Controllers
{
    /// <summary>
    /// Per-player, leaderboard and per-team stats from the NHL stats API (https://api.nhle.com/stats/rest/en/), which
    /// sends no CORS header. Every upstream query is built here, so a client can't pass its own cayenneExp or sort.
    /// The parts of one page are merged into a single response, so the browser makes one request.
    /// </summary>
    [ApiController]
    [Route("api/nhl-stats")]
    public class NhlStatsController : ControllerBase
    {
        /// <summary>The realtime fields merged into a skater's rows, by season and by game.</summary>
        private static readonly string[] SkaterRealtimeFields =
            {"hits", "blockedShots", "takeaways", "giveaways", "missedShots"};

        /// <summary>The faceoff count merged into a skater's per game rows, for the HokMob rating's faceoff term.</summary>
        private static readonly string[] SkaterFaceoffFields = {"totalFaceoffs"};

        /// <summary>The assist split merged into a skater's per game rows, for the HokMob rating's assist term.</summary>
        private static readonly string[] SkaterAssistFields = {"totalPrimaryAssists", "totalSecondaryAssists"};

        /// <summary>The power play assists merged into a skater's per game rows, for the HokMob rating's plus/minus.</summary>
        private static readonly string[] SkaterPowerPlayFields = {"ppAssists"};

        /// <summary>The penalties drawn merged into a skater's per game rows, for the HokMob rating's penalties drawn.</summary>
        private static readonly string[] SkaterPenaltyFields = {"penaltiesDrawn"};

        /// <summary>The saves by strength fields merged into a goalie's per game rows.</summary>
        private static readonly string[] GoalieSavesByStrengthFields =
            {"evSaves", "evShotsAgainst", "ppSaves", "ppShotsAgainst", "shSaves", "shShotsAgainst"};

        private const int RecentGameCount = 10;

        private const int MaxLeaderLimit = 25;

        /// <summary>Above every NHL team ID, current and former (Utah Mammoth is 68).</summary>
        private const int MaxTeamId = 100;

        /// <summary>The first draft the draft page shows.</summary>
        private const int FirstDraftYear = 2006;

        /// <summary>The rounds of every draft from 2006 on.</summary>
        private const int DraftRounds = 7;

        /// <summary>The scoring fields merged into a drafted goalie's bio from their summary.</summary>
        private static readonly string[] DraftScoringFields = {"gamesPlayed", "goals", "assists", "points"};

        private const string SeasonDatesCacheKey = "nhl-stats:season-dates";

        /// <summary>How long /seasons is kept: it only changes when a schedule is published. The client's
        /// NhlStatsApiService.seasonDatesMaxAge matches it.</summary>
        private static readonly TimeSpan SeasonDatesCacheDuration = TimeSpan.FromHours(1);

        /// <summary>How long a failed /seasons is kept, so a scoreboard refreshing every 10 seconds doesn't ask
        /// upstream again each time while it's failing.</summary>
        private static readonly TimeSpan SeasonDatesFailureCacheDuration = TimeSpan.FromSeconds(60);

        /// <summary>The days of api-web's schedule/{date}, which answers the week from that day.</summary>
        private const int ScheduleWeekDays = 7;

        private readonly NhlStatsApiClient _nhlStatsApiClient;
        private readonly NhlApiClient _nhlApiClient;
        private readonly NhlSeasonService _nhlSeasonService;
        private readonly IMemoryCache _cache;
        private readonly ILogger<NhlStatsController> _logger;

        public NhlStatsController(NhlStatsApiClient nhlStatsApiClient, NhlApiClient nhlApiClient,
            NhlSeasonService nhlSeasonService, IMemoryCache cache, ILogger<NhlStatsController> logger)
        {
            _nhlStatsApiClient = nhlStatsApiClient;
            _nhlApiClient = nhlApiClient;
            _nhlSeasonService = nhlSeasonService;
            _cache = cache;
            _logger = logger;
        }

        /// <summary>
        /// Returns a player's NHL stats by season and for their last 10 games, as
        /// { regularSeasons, playoffSeasons, recentGames }. A skater's rows include the realtime stats (hits, blocks,
        /// takeaways and giveaways), and their per game rows the faceoffs taken, the primary/secondary assist split,
        /// the power play assists and the penalties drawn. A goalie's per game rows include the saves by strength. Recent games have the
        /// final score, and are newest first with playoff and regular season games mixed. The stats API no longer
        /// filters by player ID, so the player is looked up by name, from api-web's player landing, and their rows are
        /// kept by ID (see "Query rules" in docs/nhl-api.md).
        /// </summary>
        /// <param name="id">The NHL player ID.</param>
        /// <param name="position">"skater" (the default) or "goalie", from the player landing's position.</param>
        [HttpGet("player/{id:int}")]
        [EnableRateLimiting(RateLimits.Expensive)]
        public async Task<IActionResult> GetPlayerStats(int id, string? position, CancellationToken cancellationToken)
        {
            if (id <= 0 || (position != null && position != "skater" && position != "goalie"))
            {
                return BadRequest();
            }
            var isGoalie = position == "goalie";
            var summaryReport = isGoalie ? "goalie/summary" : "skater/summary";
            var gameExtrasReport = isGoalie ? "goalie/savesByStrength" : "skater/realtime";

            var names = await GetPlayerNamesAsync(id, cancellationToken);
            if (names == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }
            // The full name finds nearly every player; the last name alone is for one whose name the stats API spells
            // differently. A player without NHL games has no rows either way
            string? nameFilter = null;
            List<JsonObject>? regularSeasons = null;
            foreach (var name in names)
            {
                nameFilter = StatsApiFilter.PlayerName(isGoalie, name);
                if (nameFilter == null)
                {
                    continue;
                }
                regularSeasons = await GetPlayerSeasonsAsync(summaryReport, id, 2, nameFilter, cancellationToken);
                if (regularSeasons == null || regularSeasons.Count > 0)
                {
                    break;
                }
            }
            if (regularSeasons == null || nameFilter == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }

            // Everything else but the scores of the recent games, which need their game IDs, is asked for at once.
            var playoffSeasonsTask = GetPlayerSeasonsAsync(summaryReport, id, 3, nameFilter, cancellationToken);
            var recentGamesTask = GetRecentGamesAsync(summaryReport, id, nameFilter, cancellationToken);
            var recentGameExtrasTask = GetRecentGamesAsync(gameExtrasReport, id, nameFilter, cancellationToken);
            var regularSeasonExtrasTask = isGoalie
                ? Task.FromResult<List<JsonObject>?>(null)
                : GetPlayerSeasonsAsync("skater/realtime", id, 2, nameFilter, cancellationToken);
            var playoffSeasonExtrasTask = isGoalie
                ? Task.FromResult<List<JsonObject>?>(null)
                : GetPlayerSeasonsAsync("skater/realtime", id, 3, nameFilter, cancellationToken);
            var recentGameFaceoffsTask = isGoalie
                ? Task.FromResult<List<JsonObject>?>(null)
                : GetRecentGamesAsync("skater/faceoffwins", id, nameFilter, cancellationToken);
            var recentGameAssistsTask = isGoalie
                ? Task.FromResult<List<JsonObject>?>(null)
                : GetRecentGamesAsync("skater/scoringpergame", id, nameFilter, cancellationToken);
            var recentGamePowerPlayTask = isGoalie
                ? Task.FromResult<List<JsonObject>?>(null)
                : GetRecentGamesAsync("skater/powerplay", id, nameFilter, cancellationToken);
            var recentGamePenaltiesTask = isGoalie
                ? Task.FromResult<List<JsonObject>?>(null)
                : GetRecentGamesAsync("skater/penalties", id, nameFilter, cancellationToken);

            await Task.WhenAll(playoffSeasonsTask, recentGamesTask, recentGameExtrasTask,
                regularSeasonExtrasTask, playoffSeasonExtrasTask, recentGameFaceoffsTask, recentGameAssistsTask,
                recentGamePowerPlayTask, recentGamePenaltiesTask);

            var playoffSeasons = playoffSeasonsTask.Result;
            var recentGames = recentGamesTask.Result?.Take(RecentGameCount).ToList();
            if (playoffSeasons == null || recentGames == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }

            var seasonExtraFields = isGoalie ? Array.Empty<string>() : SkaterRealtimeFields;
            Merge(regularSeasons, regularSeasonExtrasTask.Result, "seasonId", seasonExtraFields);
            Merge(playoffSeasons, playoffSeasonExtrasTask.Result, "seasonId", seasonExtraFields);
            Merge(recentGames, recentGameExtrasTask.Result, "gameId",
                isGoalie ? GoalieSavesByStrengthFields : SkaterRealtimeFields);
            Merge(recentGames, recentGameFaceoffsTask.Result, "gameId", SkaterFaceoffFields);
            Merge(recentGames, recentGameAssistsTask.Result, "gameId", SkaterAssistFields);
            Merge(recentGames, recentGamePowerPlayTask.Result, "gameId", SkaterPowerPlayFields);
            Merge(recentGames, recentGamePenaltiesTask.Result, "gameId", SkaterPenaltyFields);
            SortBySeason(regularSeasons);
            SortBySeason(playoffSeasons);
            await AddGameScores(recentGames, cancellationToken);

            return new JsonResult(new JsonObject
            {
                ["regularSeasons"] = ToJsonArray(regularSeasons),
                ["playoffSeasons"] = ToJsonArray(playoffSeasons),
                ["recentGames"] = ToJsonArray(recentGames)
            });
        }

        /// <summary>
        /// Returns a season's hits and shots leaders as { hits, shots }. The other leaderboards come from the NHL web
        /// API, which has no hits or shots categories.
        /// </summary>
        /// <param name="season">The season ID, like 20252026.</param>
        /// <param name="gameType">2 for the regular season, 3 for the playoffs.</param>
        /// <param name="limit">The number of leaders per category, capped at 25.</param>
        [HttpGet("leaders")]
        public async Task<IActionResult> GetLeaders(int season, int gameType, int? limit, CancellationToken cancellationToken)
        {
            if (!IsValidSeason(season) || !IsValidGameType(gameType))
            {
                return BadRequest();
            }
            var leaderLimit = Math.Clamp(limit ?? 5, 1, MaxLeaderLimit);

            var hitsTask = _nhlStatsApiClient.GetReportAsync("skater/realtime",
                GetLeaderParameters(season, gameType, leaderLimit, "hits"), cancellationToken);
            var shotsTask = _nhlStatsApiClient.GetReportAsync("skater/summary",
                GetLeaderParameters(season, gameType, leaderLimit, "shots"), cancellationToken);
            await Task.WhenAll(hitsTask, shotsTask);

            if (hitsTask.Result == null || shotsTask.Result == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }

            return new JsonResult(new JsonObject
            {
                ["hits"] = ToJsonArray(hitsTask.Result),
                ["shots"] = ToJsonArray(shotsTask.Result)
            });
        }

        /// <summary>
        /// Returns the season stats of some players, as { players } in no particular order: the stats page's top 25 of a
        /// category, whose order comes from the leaders. A skater's rows include the realtime stats (hits, blocks,
        /// takeaways and giveaways), which are left out when that call fails. A player traded during the season has one
        /// row, with every team of the season ("CGY,VAN"). The stats API no longer filters by player ID, so every
        /// player's row of the season is read, page by page, the same reads as /league-players, which share their cache.
        /// </summary>
        /// <param name="season">The season ID, like 20252026.</param>
        /// <param name="gameType">2 for the regular season, 3 for the playoffs.</param>
        /// <param name="position">"skater" or "goalie".</param>
        /// <param name="ids">The player IDs, comma separated, at most 25 of them.</param>
        [HttpGet("season-players")]
        [EnableRateLimiting(RateLimits.Expensive)]
        public async Task<IActionResult> GetSeasonPlayerStats(int season, int gameType, string? position, string? ids,
            CancellationToken cancellationToken)
        {
            var playerIds = ParsePlayerIds(ids);
            if (!IsValidSeason(season) || !IsValidGameType(gameType) || (position != "skater" && position != "goalie")
                || playerIds == null)
            {
                return BadRequest();
            }
            var isGoalie = position == "goalie";

            var parameters = GetSeasonParameters(season, gameType);
            var summaryTask = _nhlStatsApiClient.GetAllReportRowsAsync(isGoalie ? "goalie/summary" : "skater/summary",
                parameters, LeaguePlayerSort, cancellationToken);
            var realtimeTask = isGoalie
                ? Task.FromResult<List<JsonObject>?>(null)
                : _nhlStatsApiClient.GetAllReportRowsAsync("skater/realtime", parameters, LeaguePlayerSort,
                    cancellationToken);
            await Task.WhenAll(summaryTask, realtimeTask);

            if (summaryTask.Result == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }
            var players = summaryTask.Result
                .Where(row => GetLongValue(row["playerId"]) is { } playerId && playerIds.Contains(playerId))
                .ToList();
            Merge(players, realtimeTask.Result, "playerId", SkaterRealtimeFields);

            return new JsonResult(new JsonObject {["players"] = ToJsonArray(players)});
        }

        /// <summary>
        /// Returns every player's season row of one season, as { players: { playerId: [...], ... }, mostTeamGames }: one
        /// row per player who played, as columns of equally long arrays (LeagueSkaterFields or LeagueGoalieFields) so
        /// the field names aren't repeated over a season's 1,000 skaters, sorted by player ID. Each row merges the
        /// reports in LeagueSkaterReports or LeagueGoalieReports. A traded player's season is one combined row
        /// ("CAR,COL"). mostTeamGames is the most games any team has played, which a page's minimum games are scaled
        /// to. Every report is required, so a failed one answers 502.
        /// </summary>
        /// <param name="season">The season ID, like 20262027.</param>
        /// <param name="gameType">2 for the regular season, 3 for the playoffs. Defaults to the regular season.</param>
        /// <param name="position">"skater" or "goalie".</param>
        [HttpGet("league-players")]
        [EnableRateLimiting(RateLimits.Expensive)]
        public async Task<IActionResult> GetLeaguePlayers(int season, int? gameType, string? position,
            CancellationToken cancellationToken)
        {
            var playerGameType = gameType ?? 2;
            if (!IsValidSeason(season) || !IsValidGameType(playerGameType) ||
                (position != "skater" && position != "goalie"))
            {
                return BadRequest();
            }
            var isGoalie = position == "goalie";
            var reports = isGoalie ? LeagueGoalieReports : LeagueSkaterReports;
            var fields = isGoalie ? LeagueGoalieFields : LeagueSkaterFields;

            var parameters = GetSeasonParameters(season, playerGameType);
            // A season is up to about 1,000 skaters per report, so each is read page by page, by player ID: a player
            // has one row per season
            var reportTasks = reports
                .Select(report => _nhlStatsApiClient.GetAllReportRowsAsync(report, parameters, LeaguePlayerSort,
                    cancellationToken))
                .ToList();
            var teamsTask = _nhlStatsApiClient.GetAllReportRowsAsync("team/summary", parameters, TeamSort,
                cancellationToken);
            await Task.WhenAll(reportTasks.Cast<Task>().Append(teamsTask));
            if (reportTasks.Any(task => task.Result == null) || teamsTask.Result == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }

            var players = reportTasks[0].Result!;
            for (var i = 1; i < reportTasks.Count; i++)
            {
                var reportIndex = i;
                Merge(players, reportTasks[i].Result, "playerId", fields
                    .Where(field => field.Report == reportIndex)
                    .Select(field => field.Field)
                    .ToArray());
            }
            players.Sort((rowA, rowB) =>
                (GetLongValue(rowA["playerId"]) ?? 0).CompareTo(GetLongValue(rowB["playerId"]) ?? 0));

            var columns = new JsonObject();
            foreach (var field in fields)
            {
                columns[field.Field] = new JsonArray(players.Select(row => CopyValue(row[field.Field])).ToArray());
            }
            var mostTeamGames = teamsTask.Result.Select(team => GetLongValue(team["gamesPlayed"]) ?? 0)
                .DefaultIfEmpty(0)
                .Max();
            return new JsonResult(new JsonObject {["players"] = columns, ["mostTeamGames"] = mostTeamGames});
        }

        /// <summary>
        /// The skater reports of /league-players, in the order LeagueSkaterFields refers to them by index. The summary
        /// comes first: its rows are the players.
        /// </summary>
        private static readonly string[] LeagueSkaterReports =
        {
            "skater/summary", "skater/realtime", "skater/scoringpergame", "skater/summaryshooting", "skater/timeonice",
            "skater/penalties", "skater/faceoffwins"
        };

        /// <summary>The goalie reports of /league-players, like LeagueSkaterReports.</summary>
        private static readonly string[] LeagueGoalieReports = {"goalie/summary", "goalie/savesByStrength"};

        /// <summary>The order the league player reports are paged in. A player has one row per season.</summary>
        private static readonly string[] LeaguePlayerSort = {"playerId"};

        /// <summary>The order a season's team rows are paged in. A team has one row per season.</summary>
        private static readonly string[] TeamSort = {"teamId"};

        /// <summary>
        /// The columns of /league-players for skaters: the report each comes from (an index into LeagueSkaterReports)
        /// and its field. The 5v5 shot attempts (sat, Corsi; usat, Fenwick) are on ice, for and against. penalties is
        /// the penalties he took, and the ice times are in seconds (timeOnIce over the season, the others per game).
        /// </summary>
        private static readonly (int Report, string Field)[] LeagueSkaterFields =
        {
            (0, "playerId"), (0, "skaterFullName"), (0, "lastName"), (0, "positionCode"), (0, "teamAbbrevs"),
            (0, "gamesPlayed"), (0, "goals"), (0, "assists"), (0, "points"), (0, "plusMinus"), (0, "ppGoals"),
            (0, "ppPoints"), (0, "shGoals"), (0, "gameWinningGoals"), (0, "shots"), (0, "penaltyMinutes"),
            (0, "faceoffWinPct"), (0, "timeOnIcePerGame"),
            (1, "hits"), (1, "blockedShots"), (1, "takeaways"), (1, "giveaways"), (1, "missedShots"),
            (1, "shotAttemptsBlocked"), (1, "totalShotAttempts"),
            (2, "totalPrimaryAssists"), (2, "totalSecondaryAssists"),
            (3, "satFor"), (3, "satAgainst"), (3, "usatFor"), (3, "usatAgainst"), (3, "timeOnIcePerGame5v5"),
            (4, "timeOnIce"), (4, "evTimeOnIcePerGame"), (4, "ppTimeOnIcePerGame"), (4, "shTimeOnIcePerGame"),
            (5, "penalties"), (5, "penaltiesDrawn"),
            (6, "totalFaceoffWins"), (6, "totalFaceoffLosses")
        };

        /// <summary>The columns of /league-players for goalies, like LeagueSkaterFields.</summary>
        private static readonly (int Report, string Field)[] LeagueGoalieFields =
        {
            (0, "playerId"), (0, "goalieFullName"), (0, "lastName"), (0, "teamAbbrevs"), (0, "gamesPlayed"),
            (0, "gamesStarted"), (0, "wins"), (0, "losses"), (0, "otLosses"), (0, "shutouts"), (0, "shotsAgainst"),
            (0, "saves"), (0, "goalsAgainst"), (0, "goalsAgainstAverage"), (0, "savePct"), (0, "timeOnIce"),
            (1, "evSaves"), (1, "evShotsAgainst"), (1, "ppSaves"), (1, "ppShotsAgainst"), (1, "shSaves"),
            (1, "shShotsAgainst")
        };

        /// <summary>
        /// Returns a team's player stats for one season, as { skaters, goalies } in no particular order: the team page's
        /// player stats tab. The stats API filters by franchise, not team, and a franchise has one team in a season.
        /// Filtered by franchise, it counts only a traded player's games for this team, though teamAbbrevs still lists
        /// every team of their season ("SJS,NYR"). A skater's rows include the realtime stats (hits, blocks, takeaways
        /// and giveaways), which are left out when that call fails.
        /// </summary>
        /// <param name="teamId">The NHL team ID, like 28.</param>
        /// <param name="season">The season ID, like 20252026.</param>
        /// <param name="gameType">2 for the regular season, 3 for the playoffs.</param>
        [HttpGet("team-players")]
        public async Task<IActionResult> GetTeamPlayerStats(int teamId, int season, int gameType,
            CancellationToken cancellationToken)
        {
            if (teamId <= 0 || teamId > MaxTeamId || !IsValidSeason(season) || !IsValidGameType(gameType))
            {
                return BadRequest();
            }

            var franchise = await GetFranchiseIdAsync(teamId, cancellationToken);
            if (!franchise.Succeeded)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }
            if (franchise.FranchiseId == null)
            {
                return BadRequest();
            }

            var parameters = GetSeasonParameters(season, gameType, $"franchiseId={franchise.FranchiseId}");
            var skatersTask = _nhlStatsApiClient.GetAllReportRowsAsync("skater/summary", parameters, LeaguePlayerSort,
                cancellationToken);
            var realtimeTask = _nhlStatsApiClient.GetAllReportRowsAsync("skater/realtime", parameters, LeaguePlayerSort,
                cancellationToken);
            var goaliesTask = _nhlStatsApiClient.GetAllReportRowsAsync("goalie/summary", parameters, LeaguePlayerSort,
                cancellationToken);
            await Task.WhenAll(skatersTask, realtimeTask, goaliesTask);

            var skaters = skatersTask.Result;
            var goalies = goaliesTask.Result;
            if (skaters == null || goalies == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }
            Merge(skaters, realtimeTask.Result, "playerId", SkaterRealtimeFields);

            return new JsonResult(new JsonObject
            {
                ["skaters"] = ToJsonArray(skaters),
                ["goalies"] = ToJsonArray(goalies)
            });
        }

        /// <summary>
        /// Returns every team's season stats (power play, penalty kill, goals and shots per game, faceoffs) as
        /// { teams }. All teams come back in one response, so a team page works out league ranks itself and every team
        /// page shares the same cached response.
        /// </summary>
        /// <param name="season">The season ID, like 20252026.</param>
        /// <param name="gameType">2 for the regular season, 3 for the playoffs. Defaults to the regular season.</param>
        [HttpGet("teams")]
        public async Task<IActionResult> GetTeamStats(int season, int? gameType, CancellationToken cancellationToken)
        {
            var teamGameType = gameType ?? 2;
            if (!IsValidSeason(season) || !IsValidGameType(teamGameType))
            {
                return BadRequest();
            }

            var teams = await _nhlStatsApiClient.GetAllReportRowsAsync("team/summary",
                GetSeasonParameters(season, teamGameType), TeamSort, cancellationToken);

            if (teams == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }

            return new JsonResult(new JsonObject {["teams"] = ToJsonArray(teams)});
        }

        /// <summary>
        /// Returns every team's game by game stats for one season, as { games: { gameId: [...], teamId: [...], ... } }:
        /// one row per team and game, as columns of equally long arrays so the field names aren't repeated over the
        /// season's 2,600 rows. Each row merges the team reports a power rating needs (results, shots, special teams
        /// and the 5v5 shot attempts and goals) and the opponent's 5v5 shots, sorted by date. Only games with both
        /// teams in every report are kept, so a game the stats API has only partly is left out.
        /// </summary>
        /// <param name="season">The season ID, like 20252026.</param>
        /// <param name="gameType">2 for the regular season, 3 for the playoffs. Defaults to the regular season.</param>
        [HttpGet("team-games")]
        [EnableRateLimiting(RateLimits.Expensive)]
        public async Task<IActionResult> GetTeamGames(int season, int? gameType, CancellationToken cancellationToken)
        {
            var teamGameType = gameType ?? 2;
            if (!IsValidSeason(season) || !IsValidGameType(teamGameType))
            {
                return BadRequest();
            }

            var parameters = GetReportParameters(false, true,
                StatsApiFilter.Build([$"gameTypeId={teamGameType}", ..StatsApiFilter.Seasons(season)]));
            // A season is up to 2,624 rows per report, so each is read page by page, in an order that's unique per row
            var reportTasks = TeamGameReports
                .Select(report => _nhlStatsApiClient.GetAllReportRowsAsync(report, parameters, TeamGameSort,
                    cancellationToken))
                .ToList();
            await Task.WhenAll(reportTasks);
            // A missing report would rate every team on part of the stats, so every call is required.
            if (reportTasks.Any(task => task.Result == null))
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }

            var reports = reportTasks.Select(task => IndexByTeamGame(task.Result!)).ToList();
            var summaries = reports[0];
            var games = new List<(JsonObject Row, JsonObject?[] Reports, JsonObject?[] OpponentReports)>();
            foreach (var gameRows in summaries.Values.GroupBy(row => GetLongValue(row["gameId"])))
            {
                var pair = gameRows.ToList();
                if (pair.Count != 2)
                {
                    continue;
                }
                var teamReports = pair.Select(row => FindTeamGameRows(reports, row)).ToList();
                if (teamReports.Any(rows => rows == null))
                {
                    continue;
                }
                games.Add((pair[0], teamReports[0]!, teamReports[1]!));
                games.Add((pair[1], teamReports[1]!, teamReports[0]!));
            }
            games.Sort((gameA, gameB) =>
            {
                var byDate = string.CompareOrdinal(gameA.Row["gameDate"]?.GetValue<string>(), gameB.Row["gameDate"]?.GetValue<string>());
                return byDate != 0 ? byDate : (GetLongValue(gameA.Row["gameId"]) ?? 0).CompareTo(GetLongValue(gameB.Row["gameId"]) ?? 0);
            });

            var columns = new JsonObject();
            foreach (var field in TeamGameFields)
            {
                columns[field.Name] = new JsonArray(games
                    .Select(game => CopyValue(GetTeamGameValue(game.Reports, game.OpponentReports, field)))
                    .ToArray());
            }
            return new JsonResult(new JsonObject {["games"] = columns});
        }

        /// <summary>
        /// The team reports of /team-games, in the order TeamGameFields refers to them by index. The summary comes
        /// first: its rows are the games. The goals by strength reports have no game for a team that scored no goals (a
        /// shutout loss's goalsforbystrength row has no game ID), so they're optional (OptionalTeamGameReports).
        /// </summary>
        private static readonly string[] TeamGameReports =
        {
            "team/summary", "team/summaryshooting", "team/powerplay", "team/penaltykill", "team/goalsforbystrength",
            "team/goalsagainstbystrength"
        };

        /// <summary>
        /// The order the team reports are paged in. A team has one row per game, so it's unique per row. A
        /// goalsforbystrength row of a shutout loss has no game ID; those sort first and are left out.
        /// </summary>
        private static readonly string[] TeamGameSort = {"gameId", "teamId"};

        /// <summary>The reports of TeamGameReports, by index, whose missing row counts as 0 goals.</summary>
        private static readonly HashSet<int> OptionalTeamGameReports = new() {4, 5};

        /// <summary>
        /// The columns of /team-games: the name sent, the report it comes from (an index into TeamGameReports), the
        /// report's field, and whether it's read from the opponent's row of the same game.
        /// </summary>
        private static readonly (string Name, int Report, string Field, bool Opponent)[] TeamGameFields =
        {
            ("gameId", 0, "gameId", false),
            ("gameDate", 0, "gameDate", false),
            ("teamId", 0, "teamId", false),
            ("opponentTeamId", 0, "teamId", true),
            ("homeRoad", 0, "homeRoad", false),
            ("wins", 0, "wins", false),
            ("losses", 0, "losses", false),
            ("otLosses", 0, "otLosses", false),
            ("points", 0, "points", false),
            ("goalsFor", 0, "goalsFor", false),
            ("goalsAgainst", 0, "goalsAgainst", false),
            // A single game's "per game" values are the game's counts
            ("shotsFor", 0, "shotsForPerGame", false),
            ("shotsAgainst", 0, "shotsAgainstPerGame", false),
            ("satFor", 1, "satFor", false),
            ("satAgainst", 1, "satAgainst", false),
            ("usatFor", 1, "usatFor", false),
            ("usatAgainst", 1, "usatAgainst", false),
            ("shots5v5For", 1, "shots5v5", false),
            ("shots5v5Against", 1, "shots5v5", true),
            ("ppGoalsFor", 2, "powerPlayGoalsFor", false),
            ("ppOpportunities", 2, "ppOpportunities", false),
            ("shGoalsAgainst", 2, "shGoalsAgainst", false),
            ("ppGoalsAgainst", 3, "ppGoalsAgainst", false),
            ("timesShorthanded", 3, "timesShorthanded", false),
            ("shGoalsFor", 3, "shGoalsFor", false),
            ("goalsFor5v5", 4, "goalsFor5On5", false),
            ("goalsAgainst5v5", 5, "goalsAgainst5On5", false)
        };

        /// <summary>
        /// A report's per game rows by game and team ID.
        /// </summary>
        private static Dictionary<(long GameId, long TeamId), JsonObject> IndexByTeamGame(List<JsonObject> rows)
        {
            var index = new Dictionary<(long, long), JsonObject>();
            foreach (var row in rows)
            {
                var gameId = GetLongValue(row["gameId"]);
                var teamId = GetLongValue(row["teamId"]);
                if (gameId.HasValue && teamId.HasValue)
                {
                    index[(gameId.Value, teamId.Value)] = row;
                }
            }
            return index;
        }

        /// <summary>
        /// A team's row of the same game in every report, or null when a required report doesn't have it. An optional
        /// report's missing row is null in the array.
        /// </summary>
        private static JsonObject?[]? FindTeamGameRows(List<Dictionary<(long GameId, long TeamId), JsonObject>> reports,
            JsonObject summaryRow)
        {
            var key = (GetLongValue(summaryRow["gameId"]) ?? 0, GetLongValue(summaryRow["teamId"]) ?? 0);
            var rows = new JsonObject?[reports.Count];
            for (var i = 0; i < reports.Count; i++)
            {
                if (reports[i].TryGetValue(key, out var row))
                {
                    rows[i] = row;
                }
                else if (!OptionalTeamGameReports.Contains(i))
                {
                    return null;
                }
            }
            return rows;
        }

        /// <summary>
        /// A column's value for one team and game: 0 when an optional report has no row for it.
        /// </summary>
        private static JsonNode? GetTeamGameValue(JsonObject?[] reports, JsonObject?[] opponentReports,
            (string Name, int Report, string Field, bool Opponent) field)
        {
            var row = (field.Opponent ? opponentReports : reports)[field.Report];
            return row == null ? JsonValue.Create(0) : row[field.Field];
        }

        /// <summary>
        /// Returns the regular season career stats of the players drafted in one round, as { players: [{ draftOverall,
        /// playerId, name, lastName, positionCode, gamesPlayed, goals, assists, points }] }, sorted by overall pick. The
        /// NHL web API's draft picks have no player IDs, so the client matches them to these rows by overall pick.
        /// Players who never played an NHL game aren't listed.
        /// </summary>
        /// <param name="year">The draft year, from 2006 on.</param>
        /// <param name="round">The round, 1 to 7.</param>
        [HttpGet("draft")]
        [EnableRateLimiting(RateLimits.Expensive)]
        public async Task<IActionResult> GetDraftStats(int year, int round, CancellationToken cancellationToken)
        {
            if (year < FirstDraftYear || year > 2100 || round < 1 || round > DraftRounds)
            {
                return BadRequest();
            }

            // The bios have the overall pick, but only a goalie's summary has their goals and assists.
            var parameters = GetDraftParameters(year, round);
            var skaterBiosTask = _nhlStatsApiClient.GetAllReportRowsAsync("skater/bios", parameters, LeaguePlayerSort,
                cancellationToken);
            var goalieBiosTask = _nhlStatsApiClient.GetAllReportRowsAsync("goalie/bios", parameters, LeaguePlayerSort,
                cancellationToken);
            var goalieSummaryTask = _nhlStatsApiClient.GetAllReportRowsAsync("goalie/summary", parameters,
                LeaguePlayerSort, cancellationToken);
            await Task.WhenAll(skaterBiosTask, goalieBiosTask, goalieSummaryTask);

            var skaterBios = skaterBiosTask.Result;
            var goalieBios = goalieBiosTask.Result;
            var goalieSummary = goalieSummaryTask.Result;
            // Without one of them, players would silently show no stats, so every call is required.
            if (skaterBios == null || goalieBios == null || goalieSummary == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }

            // A goalie missing from the summary keeps 0s.
            foreach (var goalie in goalieBios)
            {
                goalie["goals"] = 0;
                goalie["assists"] = 0;
                goalie["points"] = 0;
            }
            Merge(goalieBios, goalieSummary, "playerId", DraftScoringFields);

            var players = skaterBios.Select(skater => ToDraftPlayer(skater, "skaterFullName", skater["positionCode"]))
                .Concat(goalieBios.Select(goalie => ToDraftPlayer(goalie, "goalieFullName", "G")))
                .OrderBy(player => GetLongValue(player["draftOverall"]) ?? long.MaxValue)
                .ToList();

            return new JsonResult(new JsonObject {["players"] = ToJsonArray(players)});
        }

        /// <summary>
        /// Returns the dates the client works out the current season and playoff mode from, as
        /// { seasons: [{ id, firstGameDate, firstPlayoffGameDate }] } for the two latest seasons, newest first. The first
        /// game is the first preseason game, or the first regular season game for a season without a preseason, from
        /// the stats API's season report (NhlSeasonService). The first playoff game is found in api-web's schedule
        /// around the end of the regular season (GetFirstPlayoffGameDate). A date is null while no such game is
        /// scheduled. The dates are local game days, like "2026-09-19". Kept for an hour, and a failure (502) for a
        /// minute.
        /// </summary>
        [HttpGet("seasons")]
        public async Task<IActionResult> GetSeasonDates(CancellationToken cancellationToken)
        {
            if (!_cache.TryGetValue(SeasonDatesCacheKey, out SeasonDatesResult? result) || result == null)
            {
                var json = await BuildSeasonDatesAsync(cancellationToken);
                result = new SeasonDatesResult(json);
                // A few hundred bytes; not worth counting against the response cache's size limit.
                _cache.Set(SeasonDatesCacheKey, result, new MemoryCacheEntryOptions
                {
                    AbsoluteExpirationRelativeToNow = json == null ? SeasonDatesFailureCacheDuration : SeasonDatesCacheDuration,
                    Size = 0
                });
            }
            return result.Json == null
                ? StatusCode(StatusCodes.Status502BadGateway)
                : Content(result.Json, "application/json");
        }

        /// <summary>A /seasons response in the cache, whose Json is null when it failed.</summary>
        private record SeasonDatesResult(string? Json);

        /// <summary>
        /// Builds the /seasons body, or returns null when any upstream call failed: a missing date would look like a
        /// season that hasn't started, or playoffs that aren't scheduled.
        /// </summary>
        private async Task<string?> BuildSeasonDatesAsync(CancellationToken cancellationToken)
        {
            var seasons = await _nhlSeasonService.GetLatestSeasonsAsync(cancellationToken);
            if (seasons == null)
            {
                return null;
            }

            var firstPlayoffGameTasks = seasons.Select(season => GetFirstPlayoffGameDate(season, cancellationToken)).ToList();
            await Task.WhenAll(firstPlayoffGameTasks);
            if (firstPlayoffGameTasks.Any(task => !task.Result.Succeeded))
            {
                return null;
            }

            var result = new JsonArray();
            for (var i = 0; i < seasons.Count; i++)
            {
                result.Add(new JsonObject
                {
                    ["id"] = seasons[i].Id,
                    ["firstGameDate"] = FormatDate(seasons[i].FirstGameDate),
                    ["firstPlayoffGameDate"] = FormatDate(firstPlayoffGameTasks[i].Result.Date)
                });
            }
            return new JsonObject {["seasons"] = result}.ToJsonString();
        }

        /// <summary>
        /// Gets the game day of a season's first playoff game from api-web's schedule, with one request in most
        /// seasons: the week from the last regular season day, then the week after it when that one has none (playoffs
        /// not scheduled yet). When the playoffs had already started on the last regular season day, as in 2020-21
        /// (playoffs from 2021-05-15, makeup games until 05-19), the week before is read too. Date is null when no
        /// playoff game is found, and Succeeded is false when a call failed.
        /// </summary>
        private async Task<(bool Succeeded, DateOnly? Date)> GetFirstPlayoffGameDate(NhlSeasonDates season,
            CancellationToken cancellationToken)
        {
            if (season.RegularSeasonEndDate is not { } regularSeasonEnd)
            {
                return (true, null);
            }

            var week = await GetFirstPlayoffGameDateInWeek(regularSeasonEnd, cancellationToken);
            if (!week.Succeeded)
            {
                return week;
            }
            if (week.Date == null)
            {
                return await GetFirstPlayoffGameDateInWeek(regularSeasonEnd.AddDays(ScheduleWeekDays), cancellationToken);
            }
            if (week.Date <= regularSeasonEnd)
            {
                var weekBefore = await GetFirstPlayoffGameDateInWeek(regularSeasonEnd.AddDays(-ScheduleWeekDays),
                    cancellationToken);
                return weekBefore.Succeeded ? (true, weekBefore.Date ?? week.Date) : weekBefore;
            }
            return week;
        }

        /// <summary>
        /// Gets the first day with a playoff game in the schedule week starting on a day. Succeeded is false when the
        /// call failed.
        /// </summary>
        private async Task<(bool Succeeded, DateOnly? Date)> GetFirstPlayoffGameDateInWeek(DateOnly weekStart,
            CancellationToken cancellationToken)
        {
            var path = "schedule/" + weekStart.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            try
            {
                var response = await _nhlApiClient.GetAsync(path, "", cancellationToken);
                if ((int)response.StatusCode is < 200 or >= 300)
                {
                    _logger.LogWarning("NHL API returned {StatusCode} for {Path}", (int)response.StatusCode, path);
                    return (false, null);
                }
                return (true, NhlSeasonDates.FindFirstPlayoffGameDate(response.Content));
            }
            catch (Exception ex) when ((ex is HttpRequestException or TaskCanceledException or JsonException) &&
                                       !cancellationToken.IsCancellationRequested)
            {
                _logger.LogError(ex, "Failed to read the NHL schedule {Path}", path);
                return (false, null);
            }
        }

        /// <summary>A game day as the client reads it, like "2026-09-19", or null.</summary>
        private static string? FormatDate(DateOnly? date)
        {
            return date?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        /// <summary>
        /// The parameters every stats API query needs (the stats API rejects one without isAggregate and isGame), with
        /// its filter. The paged reads add the sort, limit and start.
        /// </summary>
        private static KeyValuePair<string, string>[] GetReportParameters(bool isAggregate, bool isGame, string filter)
        {
            return
            [
                new("isAggregate", isAggregate ? "true" : "false"),
                new("isGame", isGame ? "true" : "false"),
                new("cayenneExp", filter)
            ];
        }

        /// <summary>
        /// The query for every per season row of one season and game type, narrowed by more clauses like a franchise.
        /// </summary>
        private static KeyValuePair<string, string>[] GetSeasonParameters(int season, int gameType,
            params string[] clauses)
        {
            return GetReportParameters(false, false,
                StatsApiFilter.Build([$"gameTypeId={gameType}", ..StatsApiFilter.Seasons(season), ..clauses]));
        }

        /// <summary>
        /// A player's names from api-web's player landing, which the stats API's rows are looked for by: the full name,
        /// then the last name alone. Null when the call fails.
        /// </summary>
        private async Task<List<string>?> GetPlayerNamesAsync(int playerId, CancellationToken cancellationToken)
        {
            var path = $"player/{playerId}/landing";
            try
            {
                var response = await _nhlApiClient.GetAsync(path, "", cancellationToken);
                if ((int)response.StatusCode is < 200 or >= 300)
                {
                    _logger.LogWarning("NHL API returned {StatusCode} for {Path}", (int)response.StatusCode, path);
                    return null;
                }
                var landing = JsonNode.Parse(response.Content);
                var firstName = landing?["firstName"]?["default"]?.GetValue<string>().Trim();
                var lastName = landing?["lastName"]?["default"]?.GetValue<string>().Trim();
                if (string.IsNullOrEmpty(lastName))
                {
                    return null;
                }
                return new[] {string.IsNullOrEmpty(firstName) ? lastName : firstName + " " + lastName, lastName}
                    .Distinct()
                    .ToList();
            }
            catch (Exception ex) when ((ex is HttpRequestException or TaskCanceledException or JsonException or
                                           InvalidOperationException) && !cancellationToken.IsCancellationRequested)
            {
                _logger.LogError(ex, "Failed to read the NHL player landing {Path}", path);
                return null;
            }
        }

        /// <summary>
        /// A player's per season rows of one game type, over their whole career, found by name and kept by ID. Rows
        /// don't say which game type they are, so the regular season and the playoffs are asked for separately. Null
        /// when the call fails.
        /// </summary>
        private async Task<List<JsonObject>?> GetPlayerSeasonsAsync(string report, int playerId, int gameType,
            string nameFilter, CancellationToken cancellationToken)
        {
            var filter = StatsApiFilter.Build([
                $"gameTypeId={gameType}", ..StatsApiFilter.Seasons(StatsApiFilter.FirstSeason, GetCurrentSeason()),
                nameFilter
            ]);
            var rows = await _nhlStatsApiClient.GetAllReportRowsAsync(report, GetReportParameters(false, false, filter),
                PlayerSeasonSort, cancellationToken);
            return rows?.Where(row => GetLongValue(row["playerId"]) == playerId).ToList();
        }

        /// <summary>The order a player's per season rows are paged in.</summary>
        private static readonly string[] PlayerSeasonSort = {"playerId", "seasonId"};

        /// <summary>The newest games first. The stats API can't sort by date, and wants an ID last.</summary>
        private const string RecentGameSort =
            "[{\"property\":\"gameId\",\"direction\":\"DESC\"},{\"property\":\"playerId\",\"direction\":\"ASC\"}]";

        /// <summary>
        /// A player's games of this season and the one before it, newest first, so a player who hasn't played yet this
        /// season still has games: the latest PageSize rows of each game type found by name (other players with the
        /// same name share them), kept by ID. The stats API wants one game type per query, so the regular season and
        /// the playoffs are merged here, by date. Null when a call fails.
        /// </summary>
        private async Task<List<JsonObject>?> GetRecentGamesAsync(string report, int playerId, string nameFilter,
            CancellationToken cancellationToken)
        {
            var gameTypeTasks = new[] {2, 3}.Select(gameType =>
            {
                var filter = StatsApiFilter.Build([
                    $"gameTypeId={gameType}", ..StatsApiFilter.Seasons(GetPreviousSeason(), GetCurrentSeason()),
                    nameFilter
                ]);
                return _nhlStatsApiClient.GetReportAsync(report,
                [
                    ..GetReportParameters(false, true, filter),
                    new("sort", RecentGameSort),
                    new("limit", NhlStatsApiClient.PageSize.ToString(CultureInfo.InvariantCulture))
                ], cancellationToken);
            }).ToList();
            await Task.WhenAll(gameTypeTasks);
            if (gameTypeTasks.Any(task => task.Result == null))
            {
                return null;
            }

            var games = gameTypeTasks.SelectMany(task => task.Result!)
                .Where(row => GetLongValue(row["playerId"]) == playerId)
                .ToList();
            games.Sort((gameA, gameB) =>
            {
                var byDate = string.CompareOrdinal(GetStringValue(gameB["gameDate"]), GetStringValue(gameA["gameDate"]));
                return byDate != 0
                    ? byDate
                    : (GetLongValue(gameB["gameId"]) ?? 0).CompareTo(GetLongValue(gameA["gameId"]) ?? 0);
            });
            return games;
        }

        /// <summary>
        /// A team's franchise ID, from the stats API's team report, which lists every team, past ones too. The stats API
        /// filters by franchise, not team. FranchiseId is null for an unknown team, and Succeeded is false when the call
        /// failed.
        /// </summary>
        private async Task<(bool Succeeded, long? FranchiseId)> GetFranchiseIdAsync(int teamId,
            CancellationToken cancellationToken)
        {
            var teams = await _nhlStatsApiClient.GetReportAsync("team", [], cancellationToken);
            if (teams == null)
            {
                return (false, null);
            }
            var team = teams.FirstOrDefault(row => GetLongValue(row["id"]) == teamId);
            return (true, team == null ? null : GetLongValue(team["franchiseId"]));
        }

        /// <summary>
        /// The query for one leaderboard of a season, like the top skaters by hits. The stats API wants a sort that ends
        /// on an ID, so ties are in player ID order.
        /// </summary>
        private static KeyValuePair<string, string>[] GetLeaderParameters(int season, int gameType, int limit, string field)
        {
            return
            [
                ..GetSeasonParameters(season, gameType),
                new("limit", limit.ToString(CultureInfo.InvariantCulture)),
                new("sort", "[{\"property\":\"" + field + "\",\"direction\":\"DESC\"}," +
                            "{\"property\":\"playerId\",\"direction\":\"ASC\"}]")
            ];
        }

        /// <summary>
        /// Reads a comma separated list of player IDs, like "8478402,8476453", without duplicates. Null when it's
        /// missing or empty, has more than MaxLeaderLimit IDs, or an ID isn't a positive number.
        /// </summary>
        private static List<long>? ParsePlayerIds(string? ids)
        {
            if (string.IsNullOrWhiteSpace(ids))
            {
                return null;
            }
            var playerIds = new List<long>();
            foreach (var part in ids.Split(','))
            {
                if (!long.TryParse(part.Trim(), out var playerId) || playerId <= 0)
                {
                    return null;
                }
                if (!playerIds.Contains(playerId))
                {
                    playerIds.Add(playerId);
                }
            }
            return playerIds.Count <= MaxLeaderLimit ? playerIds : null;
        }

        /// <summary>
        /// The query for the regular season career rows of the players drafted in one round. Without the game type, a
        /// player gets a regular season row and a playoff row.
        /// </summary>
        private static KeyValuePair<string, string>[] GetDraftParameters(int year, int round)
        {
            // The stats API wants a range of seasons with a draft filter, so it's every season
            return GetReportParameters(true, false, StatsApiFilter.Build([
                $"draftRound={round}", $"draftYear={year}", "gameTypeId=2",
                ..StatsApiFilter.Seasons(StatsApiFilter.FirstSeason, GetCurrentSeason())
            ]));
        }

        /// <summary>
        /// Picks the fields of a drafted player's row that the draft page uses.
        /// </summary>
        /// <param name="row">A skater bio, or a goalie bio with the summary's scoring merged in.</param>
        /// <param name="nameField">"skaterFullName" or "goalieFullName".</param>
        /// <param name="positionCode">The position: the skater bio's "C", "L", "R" or "D", or "G".</param>
        private static JsonObject ToDraftPlayer(JsonObject row, string nameField, JsonNode? positionCode)
        {
            return new JsonObject
            {
                ["draftOverall"] = CopyValue(row["draftOverall"]),
                ["playerId"] = CopyValue(row["playerId"]),
                ["name"] = CopyValue(row[nameField]),
                ["lastName"] = CopyValue(row["lastName"]),
                ["positionCode"] = CopyValue(positionCode),
                ["gamesPlayed"] = CopyValue(row["gamesPlayed"]),
                ["goals"] = CopyValue(row["goals"]),
                ["assists"] = CopyValue(row["assists"]),
                ["points"] = CopyValue(row["points"])
            };
        }

        /// <summary>
        /// Copies a JSON value, because a node can only belong to one parent.
        /// </summary>
        private static JsonNode? CopyValue(JsonNode? node)
        {
            return node == null ? null : JsonNode.Parse(node.ToJsonString());
        }

        /// <summary>
        /// Adds the game type and the final score to a player's recent games, from api-web's season schedule of each of
        /// the player's teams (see ScheduleGameScores), usually one call. The stats API no longer filters by game ID, and
        /// its game report only answers a lookup of one game. A game whose schedule call fails keeps its other stats.
        /// </summary>
        private async Task AddGameScores(List<JsonObject> games, CancellationToken cancellationToken)
        {
            var schedulePaths = new HashSet<string>();
            foreach (var game in games)
            {
                var gameId = GetLongValue(game["gameId"]);
                if (!gameId.HasValue)
                {
                    continue;
                }
                // Per game rows have no game type, but the 5th and 6th digit of a game ID hold it (2025030416), and its
                // first four the year the season starts in.
                game["gameType"] = JsonValue.Create((int)(gameId.Value / 10000 % 100));
                var startYear = gameId.Value / 1000000;
                if (GetStringValue(game["teamAbbrev"]) is {Length: 3} abbrev && abbrev.All(char.IsAsciiLetterUpper))
                {
                    schedulePaths.Add($"club-schedule-season/{abbrev}/{startYear}{startYear + 1}");
                }
            }

            var schedules = await Task.WhenAll(schedulePaths.Select(path => GetScheduleAsync(path, cancellationToken)));
            ScheduleGameScores.AddScores(games, schedules);
        }

        /// <summary>
        /// An api-web schedule's body, or null when the call fails.
        /// </summary>
        private async Task<string?> GetScheduleAsync(string path, CancellationToken cancellationToken)
        {
            try
            {
                var response = await _nhlApiClient.GetAsync(path, "", cancellationToken);
                if ((int)response.StatusCode is >= 200 and < 300)
                {
                    return response.Content;
                }
                _logger.LogWarning("NHL API returned {StatusCode} for {Path}", (int)response.StatusCode, path);
            }
            catch (Exception ex) when ((ex is HttpRequestException or TaskCanceledException) &&
                                       !cancellationToken.IsCancellationRequested)
            {
                _logger.LogError(ex, "Failed to read the NHL schedule {Path}", path);
            }
            return null;
        }

        /// <summary>
        /// Reads a string field, or null when it's missing or isn't a string.
        /// </summary>
        private static string? GetStringValue(JsonNode? node)
        {
            return node is JsonValue value && value.TryGetValue(out string? text) ? text : null;
        }

        /// <summary>
        /// Merges fields of a second report into the rows of the first one, matched on a key like the season or game
        /// ID. Rows without a match, and a second report that failed, leave those fields out.
        /// </summary>
        /// <param name="rows">The rows to merge into.</param>
        /// <param name="extraRows">The second report's rows, or null when that call failed.</param>
        /// <param name="key">The field the reports are matched on.</param>
        /// <param name="fields">The fields to take from the second report.</param>
        private static void Merge(List<JsonObject> rows, List<JsonObject>? extraRows, string key, string[] fields)
        {
            if (extraRows == null || fields.Length == 0)
            {
                return;
            }

            var extraRowsByKey = new Dictionary<long, JsonObject>();
            foreach (var extraRow in extraRows)
            {
                var extraRowKey = GetLongValue(extraRow[key]);
                if (extraRowKey.HasValue)
                {
                    extraRowsByKey[extraRowKey.Value] = extraRow;
                }
            }

            foreach (var row in rows)
            {
                var rowKey = GetLongValue(row[key]);
                if (!rowKey.HasValue || !extraRowsByKey.TryGetValue(rowKey.Value, out var extraRow))
                {
                    continue;
                }
                foreach (var field in fields)
                {
                    if (extraRow.TryGetPropertyValue(field, out var value))
                    {
                        row[field] = value == null ? null : JsonNode.Parse(value.ToJsonString());
                    }
                }
            }
        }

        /// <summary>
        /// Sorts per season rows newest season first. The stats API doesn't return them in a useful order.
        /// </summary>
        private static void SortBySeason(List<JsonObject> rows)
        {
            rows.Sort((rowA, rowB) => (GetLongValue(rowB["seasonId"]) ?? 0).CompareTo(GetLongValue(rowA["seasonId"]) ?? 0));
        }

        /// <summary>
        /// Reads a number like a season or game ID, or null when the field is missing or isn't a number.
        /// </summary>
        private static long? GetLongValue(JsonNode? node)
        {
            return node is JsonValue value && value.TryGetValue(out long number) ? number : null;
        }

        /// <summary>
        /// The season before the current one, like 20252026 in the 2026-27 season. Recent games are looked for from
        /// that season on.
        /// </summary>
        private static int GetPreviousSeason()
        {
            return GetCurrentSeason() - 10001;
        }

        /// <summary>
        /// The current season, like 20262027 from September 2026 to August 2027: the end of a player's career range.
        /// </summary>
        private static int GetCurrentSeason()
        {
            var today = DateTime.UtcNow;
            // A season is named after the year it starts in, and its first games are played in September.
            var startYear = today.Month >= 9 ? today.Year : today.Year - 1;
            return startYear * 10000 + startYear + 1;
        }

        /// <summary>
        /// Whether a season ID is two consecutive years, like 20252026, from the NHL's first season (1917-18) to next
        /// year's, which the stats API can list before it starts.
        /// </summary>
        private static bool IsValidSeason(int season)
        {
            return season >= 19171918 && season / 10000 <= DateTime.UtcNow.Year + 1 &&
                   season % 10000 - season / 10000 == 1;
        }

        private static bool IsValidGameType(int gameType)
        {
            return gameType is 2 or 3;
        }

        private static JsonArray ToJsonArray(List<JsonObject> rows)
        {
            return new JsonArray(rows.Cast<JsonNode>().ToArray());
        }
    }
}
