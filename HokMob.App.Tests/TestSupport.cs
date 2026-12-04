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
    }
}
