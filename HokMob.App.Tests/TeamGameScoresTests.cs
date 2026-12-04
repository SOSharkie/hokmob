using System.Text.Json.Nodes;
using HokMob.App.Services;

namespace HokMob.App.Tests
{
    public class TeamGameScoresTests
    {
        private static List<JsonObject> RecentGames() => Fixtures.ReadRows("skater-summary-games-8478402.json");

        private static List<JsonObject> TeamGames() => Fixtures.ReadRows("team-summary-games-8478402.json");

        private static JsonObject Game(List<JsonObject> games, long gameId) =>
            games.Single(game => (long)game["gameId"]! == gameId);

        private static (long HomeTeamId, long VisitingTeamId, long HomeScore, long VisitingScore) Score(JsonObject game) =>
            ((long)game["homeTeamId"]!, (long)game["visitingTeamId"]!, (long)game["homeScore"]!, (long)game["visitingScore"]!);

        [Fact]
        public void AddScores_AddsBothTeamsAndTheirScoresToEveryGame()
        {
            var games = RecentGames();

            TeamGameScores.AddScores(games, TeamGames());

            Assert.Equal(10, games.Count);
            Assert.All(games, game => Assert.NotNull(game["homeScore"]));
            // EDM 5 @ PHI 2
            Assert.Equal((4, 22, 2, 5), Score(Game(games, 2026020326)));
            // EDM 4 @ CAR 7
            Assert.Equal((12, 22, 7, 4), Score(Game(games, 2026020359)));
        }

        [Fact]
        public void AddScores_MatchesTheGameReportForAnOvertimeGame()
        {
            var games = RecentGames();

            TeamGameScores.AddScores(games, TeamGames());

            // The game report: homeTeamId 55, visitingTeamId 22, homeScore 2, visitingScore 3
            Assert.Equal((55, 22, 2, 3), Score(Game(games, 2026020427)));
        }

        [Fact]
        public void AddScores_GivesTheShootoutWinnerItsGoal()
        {
            var games = RecentGames();

            TeamGameScores.AddScores(games, TeamGames());

            // team/summary has 4-4 with STL's winsInShootout 1; the game report has homeScore 5, visitingScore 4
            Assert.Equal((19, 22, 5, 4), Score(Game(games, 2026020375)));
            // BUF @ EDM, 2-2, won by EDM at home in the shootout
            Assert.Equal((22, 7, 3, 2), Score(Game(games, 2026020441)));
        }

        [Fact]
        public void AddScores_LeavesTheGamesAsTheyAreWhenTheCallFailed()
        {
            var games = RecentGames();

            TeamGameScores.AddScores(games, null);

            Assert.All(games, game => Assert.False(game.ContainsKey("homeScore")));
            Assert.Equal(RecentGames().Select(game => game.ToJsonString()), games.Select(game => game.ToJsonString()));
        }

        [Fact]
        public void AddScores_SkipsAGameWithOnlyOneTeamsRow()
        {
            var games = RecentGames();
            var teamGames = TeamGames()
                .Where(row => !((long)row["gameId"]! == 2026020456 && (string)row["homeRoad"]! == "R")).ToList();

            TeamGameScores.AddScores(games, teamGames);

            Assert.False(Game(games, 2026020456).ContainsKey("homeScore"));
            Assert.True(Game(games, 2026020441).ContainsKey("homeScore"));
        }

        [Fact]
        public void AddScores_DoesNothingWithoutRows()
        {
            var games = RecentGames();

            TeamGameScores.AddScores(games, new List<JsonObject>());

            Assert.All(games, game => Assert.False(game.ContainsKey("homeScore")));
        }
    }
}
