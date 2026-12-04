using System.Net;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace HokMob.App.Tests
{
    /// <summary>
    /// The stats controller's endpoints with fake upstream APIs. One class, so its tests run one at a time: NhlApiClient
    /// shares its in-flight requests across instances.
    /// </summary>
    public class NhlStatsControllerTests
    {
        private const string SeasonReport = "/stats/rest/en/season?";

        private static HttpResponseMessage LatestSeasons(string pathAndQuery)
        {
            return pathAndQuery.StartsWith(SeasonReport)
                ? FakeHttpHandler.Json(Fixtures.Read("season-latest-2.json"))
                : FakeHttpHandler.Json("{}", HttpStatusCode.NotFound);
        }

        private static JsonArray ReadSeasons(IActionResult result)
        {
            var content = Assert.IsType<ContentResult>(result);
            Assert.Equal("application/json", content.ContentType);
            return JsonNode.Parse(content.Content!)!["seasons"]!.AsArray();
        }

        [Fact]
        public async Task GetSeasonDates_ReadsTheSeasonReportAndTheSchedule()
        {
            var backend = new TestBackend(LatestSeasons, TestBackend.ScheduleFixtures);

            var seasons = ReadSeasons(await backend.StatsController.GetSeasonDates(CancellationToken.None));

            Assert.Equal(
                "[{\"id\":20262027,\"firstGameDate\":\"2026-09-19\",\"firstPlayoffGameDate\":null}," +
                "{\"id\":20252026,\"firstGameDate\":\"2025-09-20\",\"firstPlayoffGameDate\":\"2026-04-18\"}]",
                seasons.ToJsonString());
            // One season report, no game report
            Assert.Equal(new[] {SeasonReport}, backend.StatsApi.Requests.Select(url => url[..SeasonReport.Length]));
            // 2026-27 has no playoffs scheduled yet, so its week after is read too; 2025-26 needs only its last week
            Assert.Equal(new[] {"/v1/schedule/2026-04-17", "/v1/schedule/2027-04-10", "/v1/schedule/2027-04-17"},
                backend.WebApi.Requests.OrderBy(url => url));
        }

        [Fact]
        public async Task GetSeasonDates_KeepsTheDatesForAnHour()
        {
            var backend = new TestBackend(LatestSeasons, TestBackend.ScheduleFixtures);

            var first = ReadSeasons(await backend.StatsController.GetSeasonDates(CancellationToken.None));
            var second = ReadSeasons(await backend.StatsController.GetSeasonDates(CancellationToken.None));

            Assert.Equal(first.ToJsonString(), second.ToJsonString());
            Assert.Single(backend.StatsApi.Requests);
            Assert.Equal(3, backend.WebApi.Requests.Count);
        }

        [Fact]
        public async Task GetSeasonDates_FindsPlayoffsThatStartedBeforeTheRegularSeasonEnded()
        {
            // 2020-21: makeup games until 05-19, playoffs from 05-15
            var season2020 = Fixtures.ReadRows("season-latest-10.json").Single(row => (long)row["id"]! == 20202021);
            var body = $"{{\"data\":[{season2020.ToJsonString()}],\"total\":1}}";
            var backend = new TestBackend(_ => FakeHttpHandler.Json(body), TestBackend.ScheduleFixtures);

            var seasons = ReadSeasons(await backend.StatsController.GetSeasonDates(CancellationToken.None));

            Assert.Equal("[{\"id\":20202021,\"firstGameDate\":\"2021-01-13\",\"firstPlayoffGameDate\":\"2021-05-15\"}]",
                seasons.ToJsonString());
            Assert.Equal(new[] {"/v1/schedule/2021-05-19", "/v1/schedule/2021-05-12"}, backend.WebApi.Requests);
        }

        [Fact]
        public async Task GetSeasonDates_FailsAndKeepsTheFailureWhenTheSeasonReportFails()
        {
            var backend = new TestBackend(_ => TestBackend.InvalidFilter(), TestBackend.ScheduleFixtures);

            var first = await backend.StatsController.GetSeasonDates(CancellationToken.None);
            var second = await backend.StatsController.GetSeasonDates(CancellationToken.None);

            Assert.Equal(StatusCodes.Status502BadGateway, Assert.IsType<StatusCodeResult>(first).StatusCode);
            Assert.Equal(StatusCodes.Status502BadGateway, Assert.IsType<StatusCodeResult>(second).StatusCode);
            // The scoreboard's 10 second refresh doesn't ask upstream again while it's failing
            Assert.Single(backend.StatsApi.Requests);
            Assert.Empty(backend.WebApi.Requests);
            // NhlSeasonService shares the failed lookup too
            Assert.Null(await backend.SeasonService.GetCurrentSeasonIdAsync(CancellationToken.None));
            Assert.Single(backend.StatsApi.Requests);
        }

        [Fact]
        public async Task GetSeasonDates_FailsWhenTheScheduleFails()
        {
            var backend = new TestBackend(LatestSeasons,
                path => path == "/v1/schedule/2027-04-17"
                    ? FakeHttpHandler.Json("{}", HttpStatusCode.Forbidden)
                    : TestBackend.ScheduleFixtures(path));

            var result = await backend.StatsController.GetSeasonDates(CancellationToken.None);

            // A missing playoff date would look like playoffs that aren't scheduled
            Assert.Equal(StatusCodes.Status502BadGateway, Assert.IsType<StatusCodeResult>(result).StatusCode);
        }

        [Fact]
        public async Task GetCurrentSeasonIdAsync_ReadsTheSeasonReportOnce()
        {
            var backend = new TestBackend(LatestSeasons);

            Assert.Equal(20262027, await backend.SeasonService.GetCurrentSeasonIdAsync(CancellationToken.None));
            Assert.Equal(20262027, await backend.SeasonService.GetCurrentSeasonIdAsync(CancellationToken.None));

            Assert.Single(backend.StatsApi.Requests);
            Assert.Empty(backend.WebApi.Requests);
        }

        [Fact]
        public async Task GetPlayerStats_ReadsTheRecentGameScoresFromTeamSummary()
        {
            var backend = new TestBackend(path =>
            {
                if (path.StartsWith("/stats/rest/en/skater/summary?") && path.Contains("isGame=true"))
                {
                    return FakeHttpHandler.Json(Fixtures.Read("skater-summary-games-8478402.json"));
                }
                if (path.StartsWith("/stats/rest/en/team/summary?"))
                {
                    return FakeHttpHandler.Json(Fixtures.Read("team-summary-games-8478402.json"));
                }
                return path.StartsWith("/stats/rest/en/game?")
                    ? TestBackend.InvalidFilter()
                    : FakeHttpHandler.Json("{\"data\":[],\"total\":0}");
            });

            var result = await backend.StatsController.GetPlayerStats(8478402, null, CancellationToken.None);

            var body = Assert.IsType<JsonObject>(Assert.IsType<JsonResult>(result).Value);
            var shootout = body["recentGames"]!.AsArray().OfType<JsonObject>()
                .Single(game => (long)game["gameId"]! == 2026020375);
            Assert.Equal(19, (long)shootout["homeTeamId"]!);
            Assert.Equal(22, (long)shootout["visitingTeamId"]!);
            Assert.Equal(5, (long)shootout["homeScore"]!);
            Assert.Equal(4, (long)shootout["visitingScore"]!);
            Assert.Equal(2, (int)shootout["gameType"]!);
            Assert.DoesNotContain(backend.StatsApi.Requests, path => path.StartsWith("/stats/rest/en/game?"));
            var teamSummary = Assert.Single(backend.StatsApi.Requests, path => path.StartsWith("/stats/rest/en/team/summary?"));
            Assert.Contains("isGame=true", teamSummary);
            Assert.Contains("limit=20", teamSummary);
            Assert.Contains("cayenneExp=gameId in (2026020456,", teamSummary);
        }

        [Fact]
        public async Task GetReportAsync_WarnsOnceForEachRejectedFilter()
        {
            var backend = new TestBackend(_ => TestBackend.InvalidFilter());
            // RejectedFilters is static, so the filter is new to this test run
            var filter = $"season={Guid.NewGuid():N}";
            var parameters = new[] {new KeyValuePair<string, string>("cayenneExp", filter)};

            Assert.Null(await backend.StatsApiClient.GetReportAsync("game", parameters, CancellationToken.None));
            Assert.Null(await backend.StatsApiClient.GetReportAsync("game", parameters, CancellationToken.None));

            var warnings = backend.StatsApiLogger.Entries.Where(entry => entry.Level == LogLevel.Warning).ToList();
            var warning = Assert.Single(warnings);
            Assert.Contains(filter, warning.Message);
            Assert.Contains("game report", warning.Message);
            Assert.Equal(2, backend.StatsApi.Requests.Count);
        }
    }
}
