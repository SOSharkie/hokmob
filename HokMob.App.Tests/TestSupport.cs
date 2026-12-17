using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using HokMob.App.Controllers;
using HokMob.App.Services;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace HokMob.App.Tests
{
    /// <summary>Reads the real API responses in Fixtures (see Fixtures/README.md).</summary>
    public static class Fixtures
    {
        public static string Read(string name)
        {
            return File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", name));
        }

        /// <summary>The rows of a stats API fixture's data array.</summary>
        public static List<JsonObject> ReadRows(string name)
        {
            return JsonNode.Parse(Read(name))!["data"]!.AsArray().OfType<JsonObject>().ToList();
        }
    }

    /// <summary>
    /// Answers HTTP requests with a function of the path and query (relative to the client's base address), and
    /// records them.
    /// </summary>
    public class FakeHttpHandler : HttpMessageHandler
    {
        private readonly Func<string, HttpResponseMessage> _respond;

        public List<string> Requests { get; } = new();

        public FakeHttpHandler(Func<string, HttpResponseMessage> respond)
        {
            _respond = respond;
        }

        public static HttpResponseMessage Json(string content, HttpStatusCode status = HttpStatusCode.OK)
        {
            return new HttpResponseMessage(status)
            {
                Content = new StringContent(content, Encoding.UTF8, "application/json")
            };
        }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            var pathAndQuery = Uri.UnescapeDataString(request.RequestUri!.PathAndQuery);
            lock (Requests)
            {
                Requests.Add(pathAndQuery);
            }
            return Task.FromResult(_respond(pathAndQuery));
        }
    }

    /// <summary>Keeps every log entry, to check what was logged.</summary>
    public class ListLogger<T> : ILogger<T>
    {
        public List<(LogLevel Level, string Message)> Entries { get; } = new();

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            lock (Entries)
            {
                Entries.Add((logLevel, formatter(state, exception)));
            }
        }
    }

    /// <summary>
    /// The backend's NHL clients and stats controller wired as in Program.cs, with fake upstream APIs and a cache of
    /// their own.
    /// </summary>
    public class TestBackend
    {
        public FakeHttpHandler StatsApi { get; }
        public FakeHttpHandler WebApi { get; }
        public ListLogger<NhlStatsApiClient> StatsApiLogger { get; } = new();
        public NhlStatsApiClient StatsApiClient { get; }
        public NhlSeasonService SeasonService { get; }
        public NhlStatsController StatsController { get; }
        public NhlPlayerSearchIndexService SearchIndex { get; }

        public TestBackend(Func<string, HttpResponseMessage> statsApi, Func<string, HttpResponseMessage>? webApi = null)
        {
            StatsApi = new FakeHttpHandler(statsApi);
            WebApi = new FakeHttpHandler(webApi ?? (_ => FakeHttpHandler.Json("{}", HttpStatusCode.NotFound)));
            var cache = new MemoryCache(new MemoryCacheOptions {SizeLimit = 150 * 1024 * 1024});
            StatsApiClient = new NhlStatsApiClient(
                new HttpClient(StatsApi) {BaseAddress = new Uri(NhlStatsApiClient.BaseUrl)}, cache, StatsApiLogger);
            SeasonService = new NhlSeasonService(StatsApiClient, cache);
            var webApiClient = new NhlApiClient(new HttpClient(WebApi) {BaseAddress = new Uri(NhlApiClient.BaseUrl)},
                cache, SeasonService, NullLogger<NhlApiClient>.Instance);
            StatsController = new NhlStatsController(StatsApiClient, webApiClient, SeasonService, cache,
                NullLogger<NhlStatsController>.Instance);
            SearchIndex = new NhlPlayerSearchIndexService(StatsApiClient, SeasonService, cache);
        }

        /// <summary>
        /// Answers api-web's schedule/{date} from the schedule fixtures, and 404 for any other path.
        /// </summary>
        public static HttpResponseMessage ScheduleFixtures(string pathAndQuery)
        {
            const string prefix = "/v1/schedule/";
            var name = pathAndQuery.StartsWith(prefix) ? "schedule-" + pathAndQuery[prefix.Length..] + ".json" : null;
            return name != null && File.Exists(Path.Combine(AppContext.BaseDirectory, "Fixtures", name))
                ? FakeHttpHandler.Json(Fixtures.Read(name))
                : FakeHttpHandler.Json("{}", HttpStatusCode.NotFound);
        }

        /// <summary>The stats API's answer to a filter a report doesn't allow.</summary>
        public static HttpResponseMessage InvalidFilter()
        {
            return FakeHttpHandler.Json("{\"message\":\"Invalid filter\"}", HttpStatusCode.BadRequest);
        }

        /// <summary>The stats API's answer to a query that breaks one of its rules (StatsApiRules).</summary>
        public static HttpResponseMessage UnsupportedRequest(string rule)
        {
            return FakeHttpHandler.Json($"{{\"message\":\"Unsupported request ({rule})\"}}", HttpStatusCode.BadRequest);
        }
    }

    /// <summary>
    /// The stats API's rules for a query since 2026-12, as found by trying them (see "Query rules" in docs/nhl-api.md):
    /// it only answers the queries NHL.com's stats pages send.
    /// </summary>
    public static class StatsApiRules
    {
        /// <summary>The reports the rules don't apply to: their queries have no filter, sort or pages.</summary>
        private static readonly string[] OpenReports = {"season", "team", "franchise"};

        /// <summary>
        /// The rule a stats API request breaks, as in its 400 "Unsupported request (RULE)", or null for one it answers.
        /// </summary>
        /// <param name="pathAndQuery">The request, unescaped, like FakeHttpHandler records it.</param>
        public static string? Check(string pathAndQuery)
        {
            const string prefix = "/stats/rest/en/";
            var queryStart = pathAndQuery.IndexOf('?');
            var report = pathAndQuery[prefix.Length..(queryStart < 0 ? pathAndQuery.Length : queryStart)];
            if (OpenReports.Contains(report))
            {
                return null;
            }
            // Split by hand: the values are unescaped already, and a name filter's "%De" isn't an escape
            var query = (queryStart < 0 ? "" : pathAndQuery[(queryStart + 1)..])
                .Split('&', StringSplitOptions.RemoveEmptyEntries)
                .Select(parameter => parameter.Split('=', 2))
                .ToDictionary(parts => parts[0], parts => parts.Length > 1 ? parts[1] : "");
            if (new[] {"isAggregate", "isGame", "sort", "start", "limit", "cayenneExp"}.Any(key => !query.ContainsKey(key)))
            {
                return "PARAM";
            }
            if (!int.TryParse(query["limit"], out var limit) || !int.TryParse(query["start"], out var start) ||
                limit is < 1 or > 100 || start < 0 || start % limit != 0)
            {
                return "PAGINATION";
            }
            var sort = JsonNode.Parse(query["sort"])!.AsArray()
                .Select(field => (string)field!["property"]!)
                .ToList();
            if (sort.Count == 0 || !sort[^1].EndsWith("Id") || sort.Contains("gameDate"))
            {
                return "SORT";
            }

            var clauses = query["cayenneExp"].Split(" and ");
            if (!clauses.SequenceEqual(clauses.Order(StringComparer.Ordinal)))
            {
                return "CANONICAL_ORDER";
            }
            bool Has(string start) => clauses.Any(clause => clause.StartsWith(start, StringComparison.Ordinal));
            if (Has("seasonId=") || Has("seasonId<=") != Has("seasonId>="))
            {
                return "SEASON";
            }
            if (Has("teamId"))
            {
                return "TEAM";
            }
            if (Has("playerId") || Has("gameId"))
            {
                return "GAME_OR_PLAYER_ID";
            }
            if (!Has("gameTypeId="))
            {
                return "GAME_TYPE";
            }
            if (Has("gameDate") && Has("seasonId"))
            {
                return "SEASON_AND_DATE";
            }
            if (Has("draft") && !Has("seasonId"))
            {
                return "MISSING_RANGE";
            }
            return null;
        }
    }
}
