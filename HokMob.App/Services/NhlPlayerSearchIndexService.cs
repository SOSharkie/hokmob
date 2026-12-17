using System.Text.Json.Nodes;
using Microsoft.Extensions.Caching.Memory;

namespace HokMob.App.Services
{
    /// <summary>
    /// Builds the header search's player index: every NHL player of the current season and the one before it (but
    /// not one of last season without a team today), with their current team and a star score, so the browser can rank and fuzzy match players itself instead of asking
    /// the player search on every query. It comes from the stats API's skater and goalie bios (about 20 pages of 100
    /// rows), and is kept for 6 hours, so all visitors share one build.
    /// </summary>
    public class NhlPlayerSearchIndexService
    {
        private const string CacheKey = "nhl-search:player-index";

        private static readonly TimeSpan CacheDuration = TimeSpan.FromHours(6);

        /// <summary>
        /// Until a season is this many games old, a player's star score is padded with last season's pace, so the
        /// stars still come first in October.
        /// </summary>
        private const int PaceGames = 20;

        /// <summary>A goalie's wins count double in the star score, so a 40 win goalie ranks like an 80 point skater.</summary>
        private const int GoalieWinWeight = 2;

        /// <summary>Concurrent misses wait for one build instead of each asking the stats API.</summary>
        private static readonly SemaphoreSlim BuildLock = new(1, 1);

        private static readonly string[] BioSort = {"playerId"};

        private readonly NhlStatsApiClient _nhlStatsApiClient;
        private readonly NhlSeasonService _nhlSeasonService;
        private readonly IMemoryCache _cache;

        public NhlPlayerSearchIndexService(NhlStatsApiClient nhlStatsApiClient, NhlSeasonService nhlSeasonService,
            IMemoryCache cache)
        {
            _nhlStatsApiClient = nhlStatsApiClient;
            _nhlSeasonService = nhlSeasonService;
            _cache = cache;
        }

        /// <summary>
        /// Gets the index as JSON, or null when the current season or its players can't be read. Last season's
        /// players are left out when only their call fails.
        /// </summary>
        public async Task<string?> GetIndexJsonAsync(CancellationToken cancellationToken)
        {
            if (_cache.TryGetValue(CacheKey, out string? cached) && cached != null)
            {
                return cached;
            }

            await BuildLock.WaitAsync(cancellationToken);
            try
            {
                if (_cache.TryGetValue(CacheKey, out cached) && cached != null)
                {
                    return cached;
                }
                var json = await BuildIndexJsonAsync(cancellationToken);
                if (json != null)
                {
                    _cache.Set(CacheKey, json, new MemoryCacheEntryOptions
                    {
                        AbsoluteExpirationRelativeToNow = CacheDuration,
                        Size = json.Length
                    });
                }
                return json;
            }
            finally
            {
                BuildLock.Release();
            }
        }

        /// <summary>
        /// Builds { season, players: { playerId: [...], ... } }, one column per IndexPlayer field, sorted by player
        /// ID. current is whether the player has played this season (everyone of last season counts as current before
        /// the season's first game). season is the latest season the player played, for their headshot.
        /// </summary>
        private async Task<string?> BuildIndexJsonAsync(CancellationToken cancellationToken)
        {
            var season = await _nhlSeasonService.GetCurrentSeasonIdAsync(cancellationToken);
            if (!season.HasValue)
            {
                return null;
            }
            var previousSeason = (season.Value / 10000 - 1) * 10000 + season.Value / 10000;

            var tasks = new[]
            {
                GetBiosAsync("skater/bios", season.Value, cancellationToken),
                GetBiosAsync("goalie/bios", season.Value, cancellationToken),
                GetBiosAsync("skater/bios", previousSeason, cancellationToken),
                GetBiosAsync("goalie/bios", previousSeason, cancellationToken)
            };
            await Task.WhenAll(tasks);
            if (tasks[0].Result == null || tasks[1].Result == null)
            {
                return null;
            }

            var current = ToPlayers(tasks[0].Result!, false, season.Value)
                .Concat(ToPlayers(tasks[1].Result!, true, season.Value))
                .GroupBy(player => player.PlayerId)
                .ToDictionary(group => group.Key, group => group.First());
            var previous = ToPlayers(tasks[2].Result ?? new List<JsonObject>(), false, previousSeason)
                .Concat(ToPlayers(tasks[3].Result ?? new List<JsonObject>(), true, previousSeason))
                .GroupBy(player => player.PlayerId)
                .ToDictionary(group => group.Key, group => group.First());

            var seasonGames = current.Values.Select(player => player.GamesPlayed).DefaultIfEmpty(0).Max();
            var paddedGames = Math.Max(0, PaceGames - seasonGames);
            var seasonStarted = current.Count > 0;

            // A player of last season without a team today has retired or is unsigned; the NHL's player search
            // still finds an active one
            var players = current.Keys
                .Union(previous.Where(entry => !string.IsNullOrEmpty(entry.Value.TeamAbbrev)).Select(entry => entry.Key))
                .OrderBy(id => id)
                .Select(id =>
                {
                    current.TryGetValue(id, out var now);
                    previous.TryGetValue(id, out var before);
                    var latest = now ?? before!;
                    var pace = before is {GamesPlayed: > 0} ? before.Production / before.GamesPlayed : 0;
                    return new IndexPlayer(id, latest.Name, latest.Position, latest.TeamAbbrev, latest.Season,
                        now != null || !seasonStarted,
                        Math.Round((now?.Production ?? 0) + pace * paddedGames, 1));
                })
                .ToList();

            var columns = new JsonObject
            {
                ["playerId"] = new JsonArray(players.Select(player => (JsonNode)player.PlayerId).ToArray()),
                ["name"] = new JsonArray(players.Select(player => (JsonNode?)player.Name).ToArray()),
                ["position"] = new JsonArray(players.Select(player => (JsonNode?)player.Position).ToArray()),
                ["team"] = new JsonArray(players.Select(player => (JsonNode?)player.TeamAbbrev).ToArray()),
                ["season"] = new JsonArray(players.Select(player => (JsonNode)player.Season).ToArray()),
                ["current"] = new JsonArray(players.Select(player => (JsonNode)player.Current).ToArray()),
                ["score"] = new JsonArray(players.Select(player => (JsonNode)player.Score).ToArray())
            };
            return new JsonObject {["season"] = season.Value, ["players"] = columns}.ToJsonString();
        }

        /// <summary>Every row of a bios report for one regular season, or null when a page fails.</summary>
        private Task<List<JsonObject>?> GetBiosAsync(string report, long season, CancellationToken cancellationToken)
        {
            return _nhlStatsApiClient.GetAllReportRowsAsync(report, new[]
            {
                new KeyValuePair<string, string>("isAggregate", "false"),
                new KeyValuePair<string, string>("isGame", "false"),
                new KeyValuePair<string, string>("cayenneExp",
                    StatsApiFilter.Build(["gameTypeId=2", ..StatsApiFilter.Seasons((int)season)]))
            }, BioSort, cancellationToken);
        }

        /// <summary>
        /// Reads the bios rows. A skater's production is his points, a goalie's his wins times GoalieWinWeight. The
        /// team is the player's team today (currentTeamAbbrev), which a traded player's season rows don't say.
        /// </summary>
        private static IEnumerable<BioPlayer> ToPlayers(IEnumerable<JsonObject> rows, bool isGoalie, long season)
        {
            foreach (var row in rows)
            {
                var playerId = GetLongValue(row["playerId"]);
                var name = GetStringValue(row[isGoalie ? "goalieFullName" : "skaterFullName"]);
                if (!playerId.HasValue || string.IsNullOrEmpty(name))
                {
                    continue;
                }
                var production = isGoalie
                    ? (GetLongValue(row["wins"]) ?? 0) * GoalieWinWeight
                    : GetLongValue(row["points"]) ?? 0;
                yield return new BioPlayer(playerId.Value, name, isGoalie ? "G" : GetStringValue(row["positionCode"]),
                    GetStringValue(row["currentTeamAbbrev"]), season, GetLongValue(row["gamesPlayed"]) ?? 0,
                    production);
            }
        }

        private static long? GetLongValue(JsonNode? node)
        {
            return node is JsonValue value && value.TryGetValue(out long number) ? number : null;
        }

        private static string? GetStringValue(JsonNode? node)
        {
            return node is JsonValue value && value.TryGetValue(out string? text) ? text : null;
        }

        private record BioPlayer(long PlayerId, string Name, string? Position, string? TeamAbbrev, long Season,
            long GamesPlayed, double Production);

        private record IndexPlayer(long PlayerId, string Name, string? Position, string? TeamAbbrev, long Season,
            bool Current, double Score);
    }
}
