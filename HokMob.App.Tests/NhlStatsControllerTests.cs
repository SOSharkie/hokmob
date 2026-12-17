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

        private const string NoRows = "{\"data\":[],\"total\":0}";

        /// <summary>
        /// api-web for a player page: McDavid's landing, Edmonton's 2026-27 schedule, and 404 for anything else.
        /// </summary>
        private static HttpResponseMessage PlayerWebApi(string path)
        {
            return path switch
            {
                "/v1/player/8478402/landing" => FakeHttpHandler.Json(Fixtures.Read("player-landing-8478402.json")),
                "/v1/club-schedule-season/EDM/20262027" =>
                    FakeHttpHandler.Json(Fixtures.Read("club-schedule-season-EDM-20262027.json")),
                _ => FakeHttpHandler.Json("{}", HttpStatusCode.NotFound)
            };
        }

        /// <summary>
        /// A stats API that answers 400 to a query breaking its rules (StatsApiRules), like the real one, and otherwise
        /// with the rows of answer, or none when it gives null.
        /// </summary>
        private static Func<string, HttpResponseMessage> RuleCheckedStatsApi(Func<string, string?> answer)
        {
            return path => StatsApiRules.Check(path) is { } rule
                ? TestBackend.UnsupportedRequest(rule)
                : FakeHttpHandler.Json(answer(path) ?? NoRows);
        }

        /// <summary>The team report's row for Edmonton (team 22), whose franchise is 25.</summary>
        private const string EdmontonTeamReport = "{\"data\":[{\"id\":22,\"franchiseId\":25,\"triCode\":\"EDM\"}],\"total\":1}";

        [Fact]
        public async Task Endpoints_SendOnlyQueriesTheStatsApiAllows()
        {
            var backend = new TestBackend(RuleCheckedStatsApi(path =>
                path.StartsWith("/stats/rest/en/team?") ? EdmontonTeamReport :
                path.StartsWith(SeasonReport) ? Fixtures.Read("season-latest-2.json") : null), PlayerWebApi);
            var none = CancellationToken.None;

            var results = new IActionResult[]
            {
                await backend.StatsController.GetPlayerStats(8478402, null, none),
                await backend.StatsController.GetPlayerStats(8478402, "goalie", none),
                await backend.StatsController.GetLeaders(20262027, 2, 5, none),
                await backend.StatsController.GetSeasonPlayerStats(20262027, 2, "skater", "8478402,8477934", none),
                await backend.StatsController.GetSeasonPlayerStats(20252026, 3, "goalie", "8478048", none),
                await backend.StatsController.GetLeaguePlayers(20262027, 2, "skater", none),
                await backend.StatsController.GetLeaguePlayers(20262027, 2, "goalie", none),
                await backend.StatsController.GetTeamPlayerStats(22, 20262027, 2, none),
                await backend.StatsController.GetTeamStats(20262027, 2, none),
                await backend.StatsController.GetTeamGames(20262027, 2, none),
                await backend.StatsController.GetDraftStats(2015, 1, none)
            };

            Assert.All(results, result => Assert.IsType<JsonResult>(result));
            Assert.NotNull(await backend.SearchIndex.GetIndexJsonAsync(none));
            Assert.DoesNotContain(backend.StatsApi.Requests, path => StatsApiRules.Check(path) != null);
            // The team players are asked for by franchise
            Assert.Contains(backend.StatsApi.Requests, path => path.Contains(
                "cayenneExp=franchiseId=25 and gameTypeId=2 and seasonId<=20262027 and seasonId>=20262027"));
        }

        [Fact]
        public async Task GetPlayerStats_FindsThePlayerByNameAndReadsTheScoresFromTheSchedule()
        {
            // Another Connor McDavid's newer game, which the name filter finds too
            var namesake = (JsonObject)JsonNode.Parse(Fixtures.ReadRows("skater-summary-games-8478402.json")[0].ToJsonString())!;
            namesake["playerId"] = 8499999;
            namesake["gameId"] = 2026020470;
            namesake["gameDate"] = "2026-12-05";
            var recentGames = JsonNode.Parse(Fixtures.Read("skater-summary-games-8478402.json"))!;
            recentGames["data"]!.AsArray().Insert(0, namesake);
            var career = "{\"data\":[{\"playerId\":8478402,\"seasonId\":20252026,\"goals\":48}],\"total\":1}";
            var backend = new TestBackend(RuleCheckedStatsApi(path =>
                !path.StartsWith("/stats/rest/en/skater/summary?") || !path.Contains("gameTypeId=2") ? null :
                path.Contains("isGame=true") ? recentGames.ToJsonString() : career), PlayerWebApi);

            var result = await backend.StatsController.GetPlayerStats(8478402, null, CancellationToken.None);

            var body = Assert.IsType<JsonObject>(Assert.IsType<JsonResult>(result).Value);
            var games = body["recentGames"]!.AsArray().OfType<JsonObject>().ToList();
            Assert.Equal(10, games.Count);
            Assert.All(games, game => Assert.Equal(8478402, (long)game["playerId"]!));
            Assert.Equal(2026020456, (long)games[0]["gameId"]!);
            Assert.Equal(2026020326, (long)games[^1]["gameId"]!);
            // STL won the shootout 5-4 at home
            var shootout = games.Single(game => (long)game["gameId"]! == 2026020375);
            Assert.Equal(19, (long)shootout["homeTeamId"]!);
            Assert.Equal(22, (long)shootout["visitingTeamId"]!);
            Assert.Equal(5, (long)shootout["homeScore"]!);
            Assert.Equal(4, (long)shootout["visitingScore"]!);
            Assert.Equal(2, (int)shootout["gameType"]!);
            // Found by name, one game type at a time, and every game's score from one schedule
            Assert.Contains(backend.StatsApi.Requests, path => path.Contains(
                "cayenneExp=gameTypeId=3 and seasonId<=") && path.Contains("skaterFullName likeIgnoreCase \"%Connor McDavid%\""));
            Assert.Single(backend.WebApi.Requests, path => path.StartsWith("/v1/club-schedule-season/"));
            Assert.Contains("/v1/club-schedule-season/EDM/20262027", backend.WebApi.Requests);
            Assert.DoesNotContain(backend.StatsApi.Requests, path => path.StartsWith("/stats/rest/en/team/summary?"));
        }

        [Fact]
        public async Task GetPlayerStats_LooksForTheLastNameWhenTheFullNameFindsNothing()
        {
            var season = "{\"data\":[{\"playerId\":8478402,\"seasonId\":20252026,\"goals\":48}," +
                         "{\"playerId\":8471111,\"seasonId\":20252026,\"goals\":3}],\"total\":2}";
            var backend = new TestBackend(RuleCheckedStatsApi(path =>
                path.StartsWith("/stats/rest/en/skater/summary?") && path.Contains("isGame=false") &&
                path.Contains("gameTypeId=2") && path.Contains("\"%McDavid%\"")
                    ? season
                    : null), PlayerWebApi);

            var result = await backend.StatsController.GetPlayerStats(8478402, null, CancellationToken.None);

            var body = Assert.IsType<JsonObject>(Assert.IsType<JsonResult>(result).Value);
            var regularSeason = Assert.Single(body["regularSeasons"]!.AsArray());
            Assert.Equal(48, (long)regularSeason!["goals"]!);
            Assert.Contains(backend.StatsApi.Requests, path => path.Contains("\"%Connor McDavid%\""));
            // The rest is asked for by the name that found him
            Assert.Contains(backend.StatsApi.Requests, path => path.Contains("isGame=true") && path.Contains("\"%McDavid%\""));
            Assert.DoesNotContain(backend.StatsApi.Requests, path => path.Contains("isGame=true") &&
                                                                     path.Contains("\"%Connor McDavid%\""));
        }

        [Fact]
        public async Task GetPlayerStats_FailsWithoutThePlayerLanding()
        {
            var backend = new TestBackend(RuleCheckedStatsApi(_ => null));

            var result = await backend.StatsController.GetPlayerStats(8478402, null, CancellationToken.None);

            Assert.Equal(StatusCodes.Status502BadGateway, Assert.IsType<StatusCodeResult>(result).StatusCode);
            Assert.Empty(backend.StatsApi.Requests);
        }

        [Fact]
        public async Task GetSeasonPlayerStats_KeepsTheAskedPlayersFromTheWholeSeason()
        {
            var rows = "{\"data\":[{\"playerId\":8477934,\"points\":80},{\"playerId\":8478402,\"points\":100}," +
                       "{\"playerId\":8479318,\"points\":70}],\"total\":3}";
            var backend = new TestBackend(RuleCheckedStatsApi(path =>
                path.StartsWith("/stats/rest/en/skater/summary?") ? rows : null));

            var result = await backend.StatsController.GetSeasonPlayerStats(20262027, 2, "skater", "8478402,8479318",
                CancellationToken.None);

            var body = Assert.IsType<JsonObject>(Assert.IsType<JsonResult>(result).Value);
            Assert.Equal(new long[] {8478402, 8479318},
                body["players"]!.AsArray().Select(row => (long)row!["playerId"]!).Order());
        }

        [Fact]
        public async Task GetTeamPlayerStats_RejectsATeamTheTeamReportDoesNotHave()
        {
            var backend = new TestBackend(RuleCheckedStatsApi(path =>
                path.StartsWith("/stats/rest/en/team?") ? EdmontonTeamReport : null));

            var result = await backend.StatsController.GetTeamPlayerStats(99, 20262027, 2, CancellationToken.None);

            Assert.IsType<BadRequestResult>(result);
            Assert.Single(backend.StatsApi.Requests);
        }

        [Fact]
        public async Task GetReportAsync_WarnsOnceForEachUnsupportedQuery()
        {
            var backend = new TestBackend(_ => TestBackend.UnsupportedRequest("SEASON"));
            var filter = $"seasonId={Guid.NewGuid().ToString("N")[..8]} and gameTypeId=2";
            var parameters = new[] {new KeyValuePair<string, string>("cayenneExp", filter)};

            Assert.Null(await backend.StatsApiClient.GetReportAsync("skater/summary", parameters, CancellationToken.None));
            Assert.Null(await backend.StatsApiClient.GetReportAsync("skater/summary", parameters, CancellationToken.None));

            var warning = Assert.Single(backend.StatsApiLogger.Entries, entry => entry.Level == LogLevel.Warning);
            Assert.Contains(filter, warning.Message);
            Assert.Contains("Unsupported request (SEASON)", warning.Message);
        }

        [Fact]
        public async Task GetReportAsync_AddsTheFirstPageToAQueryWithALimit()
        {
            var backend = new TestBackend(_ => FakeHttpHandler.Json(NoRows));

            await backend.StatsApiClient.GetReportAsync("skater/summary",
                [new("limit", "5"), new("sort", "[]")], CancellationToken.None);

            Assert.Equal("/stats/rest/en/skater/summary?limit=5&sort=[]&start=0", Assert.Single(backend.StatsApi.Requests));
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
