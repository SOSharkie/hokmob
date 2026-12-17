using System.Text.Json.Nodes;
using HokMob.App.Services;

namespace HokMob.App.Tests
{
    public class ScheduleGameScoresTests
    {
        private static List<JsonObject> RecentGames() => Fixtures.ReadRows("skater-summary-games-8478402.json");

        private static string Schedule() => Fixtures.Read("club-schedule-season-EDM-20262027.json");

        private static JsonObject Game(List<JsonObject> games, long gameId) =>
            games.Single(game => (long)game["gameId"]! == gameId);

        private static (long HomeTeamId, long VisitingTeamId, long HomeScore, long VisitingScore) Score(JsonObject game) =>
            ((long)game["homeTeamId"]!, (long)game["visitingTeamId"]!, (long)game["homeScore"]!, (long)game["visitingScore"]!);

        [Fact]
        public void AddScores_AddsBothTeamsAndTheirScoresToEveryGame()
        {
            var games = RecentGames();

            ScheduleGameScores.AddScores(games, [Schedule()]);

            Assert.Equal(10, games.Count);
            Assert.All(games, game => Assert.NotNull(game["homeScore"]));
            // EDM 5 @ PHI 2
            Assert.Equal((4, 22, 2, 5), Score(Game(games, 2026020326)));
            // EDM 4 @ CAR 7
            Assert.Equal((12, 22, 7, 4), Score(Game(games, 2026020359)));
            // EDM 3 @ SEA 2 in overtime
            Assert.Equal((55, 22, 2, 3), Score(Game(games, 2026020427)));
        }

        [Fact]
        public void AddScores_GivesTheShootoutWinnerItsGoal()
        {
            var games = RecentGames();

            ScheduleGameScores.AddScores(games, [Schedule()]);

            // EDM @ STL, won 5-4 by STL in the shootout
            Assert.Equal((19, 22, 5, 4), Score(Game(games, 2026020375)));
            // BUF @ EDM, won 3-2 by EDM at home in the shootout
            Assert.Equal((22, 7, 3, 2), Score(Game(games, 2026020441)));
        }

        [Fact]
        public void AddScores_LeavesTheGamesAsTheyAreWhenTheCallFailed()
        {
            var games = RecentGames();

            ScheduleGameScores.AddScores(games, [null, "not json", "{}"]);

            Assert.All(games, game => Assert.False(game.ContainsKey("homeScore")));
            Assert.Equal(RecentGames().Select(game => game.ToJsonString()), games.Select(game => game.ToJsonString()));
        }

        [Fact]
        public void AddScores_SkipsAGameWithoutAScore()
        {
            // The schedule's next game hasn't been played, so it has no score
            var future = new JsonObject {["gameId"] = 2026020557};
            var games = new List<JsonObject> {future, Game(RecentGames(), 2026020456)};

            ScheduleGameScores.AddScores(games, [Schedule()]);

            Assert.False(future.ContainsKey("homeScore"));
            Assert.Equal((22, 15, 4, 2), Score(games[1]));
        }

        [Fact]
        public void AddScores_SkipsAGameThatIsNotInTheSchedules()
        {
            var games = RecentGames();
            var schedule = JsonNode.Parse(Schedule())!;
            var scheduledGames = schedule["games"]!.AsArray();
            scheduledGames.Remove(scheduledGames.Single(game => (long)game!["id"]! == 2026020456));

            ScheduleGameScores.AddScores(games, [schedule.ToJsonString()]);

            Assert.False(Game(games, 2026020456).ContainsKey("homeScore"));
            Assert.True(Game(games, 2026020441).ContainsKey("homeScore"));
        }
    }
}
