using System.Text.Json.Nodes;
using HokMob.App.Services;

namespace HokMob.App.Tests
{
    public class NhlSeasonDatesTests
    {
        private static NhlSeasonDates ReadSeason(long id)
        {
            var row = Fixtures.ReadRows("season-latest-10.json").Single(row => (long)row["id"]! == id);
            return NhlSeasonDates.FromSeasonRow(row)!;
        }

        [Fact]
        public void FromSeasonRow_ReadsThePreseasonStartAndRegularSeasonEnd()
        {
            var season = ReadSeason(20262027);

            Assert.Equal(new NhlSeasonDates(20262027, new DateOnly(2026, 9, 19), new DateOnly(2027, 4, 10)), season);
        }

        [Fact]
        public void FromSeasonRow_UsesTheRegularSeasonStartWithoutAPreseason()
        {
            // 2020-21 had no preseason: preseasonStartdate is null and the season started on 2021-01-13
            var season = ReadSeason(20202021);

            Assert.Equal(new DateOnly(2021, 1, 13), season.FirstGameDate);
            Assert.Equal(new DateOnly(2021, 5, 19), season.RegularSeasonEndDate);
        }

        [Fact]
        public void FromSeasonRow_KeepsTheEasternGameDayOfAnEarlyMorningStart()
        {
            // "2023-09-23T00:05:00": the Melbourne game at 4:05 UTC, which the schedule and the game report list on 09-23
            Assert.Equal(new DateOnly(2023, 9, 23), ReadSeason(20232024).FirstGameDate);
        }

        [Theory]
        // The first preseason (or regular season) game days the game report gave, checked against api-web's schedule
        [InlineData(20262027, "2026-09-19")]
        [InlineData(20252026, "2025-09-20")]
        [InlineData(20242025, "2024-09-21")]
        [InlineData(20232024, "2023-09-23")]
        [InlineData(20222023, "2022-09-24")]
        [InlineData(20212022, "2021-09-25")]
        [InlineData(20202021, "2021-01-13")]
        public void FromSeasonRow_MatchesTheGameReportForTheLastSevenSeasons(long id, string firstGameDate)
        {
            Assert.Equal(DateOnly.Parse(firstGameDate), ReadSeason(id).FirstGameDate);
        }

        [Fact]
        public void FromSeasonRow_ReturnsNullWithoutAnId()
        {
            Assert.Null(NhlSeasonDates.FromSeasonRow(new JsonObject {["startDate"] = "2026-09-29T17:00:00"}));
        }

        [Fact]
        public void FromSeasonRow_LeavesMissingDatesNull()
        {
            var season = NhlSeasonDates.FromSeasonRow(
                JsonNode.Parse("{\"id\":20272028,\"preseasonStartdate\":null,\"startDate\":\"TBD\"}")!.AsObject());

            Assert.Equal(new NhlSeasonDates(20272028, null, null), season);
        }

        [Fact]
        public void FindFirstPlayoffGameDate_FindsTheFirstPlayoffDayOfAWeek()
        {
            // 2025-26: the regular season ended on 04-17 and the playoffs started on 04-18
            Assert.Equal(new DateOnly(2026, 4, 18),
                NhlSeasonDates.FindFirstPlayoffGameDate(Fixtures.Read("schedule-2026-04-17.json")));
        }

        [Fact]
        public void FindFirstPlayoffGameDate_FindsADayWithBothRegularSeasonAndPlayoffGames()
        {
            Assert.Equal(new DateOnly(2021, 5, 15),
                NhlSeasonDates.FindFirstPlayoffGameDate(Fixtures.Read("schedule-2021-05-12.json")));
            Assert.Equal(new DateOnly(2021, 5, 19),
                NhlSeasonDates.FindFirstPlayoffGameDate(Fixtures.Read("schedule-2021-05-19.json")));
        }

        [Theory]
        [InlineData("schedule-2027-04-10.json")]
        [InlineData("schedule-2027-04-17.json")]
        public void FindFirstPlayoffGameDate_ReturnsNullWhileNoPlayoffGameIsScheduled(string fixture)
        {
            Assert.Null(NhlSeasonDates.FindFirstPlayoffGameDate(Fixtures.Read(fixture)));
        }

        [Fact]
        public void FindFirstPlayoffGameDate_ReturnsNullWithoutAGameWeek()
        {
            Assert.Null(NhlSeasonDates.FindFirstPlayoffGameDate("{}"));
        }

        [Theory]
        [InlineData("2026-09-04", 20252026)]
        [InlineData("2026-09-05", 20262027)]
        [InlineData("2026-12-04", 20262027)]
        public void GetCurrentSeason_StartsTwoWeeksBeforeTheFirstGame(string today, long expected)
        {
            var seasons = Fixtures.ReadRows("season-latest-2.json").Select(NhlSeasonDates.FromSeasonRow)
                .OfType<NhlSeasonDates>().ToList();

            Assert.Equal(expected, NhlSeasonService.GetCurrentSeason(seasons, DateOnly.Parse(today)).Id);
        }

        [Fact]
        public void GetCurrentSeason_FallsBackToTheOldestSeasonListed()
        {
            var seasons = new List<NhlSeasonDates>
            {
                new(20272028, null, null),
                new(20262027, new DateOnly(2026, 9, 19), new DateOnly(2027, 4, 10))
            };

            Assert.Equal(20262027, NhlSeasonService.GetCurrentSeason(seasons, new DateOnly(2026, 1, 1)).Id);
        }
    }
}
