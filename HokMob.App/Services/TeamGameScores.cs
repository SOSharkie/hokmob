using System.Text.Json.Nodes;

namespace HokMob.App.Services
{
    /// <summary>
    /// Reads final scores from the stats API's per game team rows (team/summary with isGame=true), which have two rows
    /// a game, one for each team: teamId, homeRoad ("H" or "R"), goalsFor, goalsAgainst and winsInShootout. The game
    /// report used to give the scores, but since 2026-12 it only answers a lookup of one game.
    /// </summary>
    public static class TeamGameScores
    {
        /// <summary>
        /// Adds homeTeamId, visitingTeamId, homeScore and visitingScore to the games (rows with a gameId) that have both
        /// teams' rows. A shootout's goals aren't in goalsFor (a 4-4 shootout win is 4 and 4), so its winner gets the one
        /// goal the final score gives them, as on the scoreboard and in the game report (5-4). Games without both rows,
        /// and every game when the call failed (null rows), are left without a score.
        /// </summary>
        /// <param name="games">The rows to add the scores to.</param>
        /// <param name="teamGameRows">team/summary's per game rows, or null when that call failed.</param>
        public static void AddScores(List<JsonObject> games, List<JsonObject>? teamGameRows)
        {
            if (teamGameRows == null)
            {
                return;
            }

            var homeRows = new Dictionary<long, JsonObject>();
            var roadRows = new Dictionary<long, JsonObject>();
            foreach (var row in teamGameRows)
            {
                var gameId = GetLongValue(row["gameId"]);
                if (gameId == null || row["homeRoad"] is not JsonValue homeRoadValue ||
                    !homeRoadValue.TryGetValue(out string? homeRoad))
                {
                    continue;
                }
                if (homeRoad == "H")
                {
                    homeRows[gameId.Value] = row;
                }
                else if (homeRoad == "R")
                {
                    roadRows[gameId.Value] = row;
                }
            }

            foreach (var game in games)
            {
                var gameId = GetLongValue(game["gameId"]);
                if (gameId == null || !homeRows.TryGetValue(gameId.Value, out var home) ||
                    !roadRows.TryGetValue(gameId.Value, out var road))
                {
                    continue;
                }
                var homeTeamId = GetLongValue(home["teamId"]);
                var visitingTeamId = GetLongValue(road["teamId"]);
                var homeScore = GetScore(home);
                var visitingScore = GetScore(road);
                if (homeTeamId == null || visitingTeamId == null || homeScore == null || visitingScore == null)
                {
                    continue;
                }
                game["homeTeamId"] = homeTeamId.Value;
                game["visitingTeamId"] = visitingTeamId.Value;
                game["homeScore"] = homeScore.Value;
                game["visitingScore"] = visitingScore.Value;
            }
        }

        /// <summary>
        /// A team's final score in a game: its goals, plus one for a shootout win. Null without goalsFor.
        /// </summary>
        private static long? GetScore(JsonObject row)
        {
            var goals = GetLongValue(row["goalsFor"]);
            return goals == null ? null : goals.Value + (GetLongValue(row["winsInShootout"]) == 1 ? 1 : 0);
        }

        private static long? GetLongValue(JsonNode? node)
        {
            return node is JsonValue value && value.TryGetValue(out long number) ? number : null;
        }
    }
}
