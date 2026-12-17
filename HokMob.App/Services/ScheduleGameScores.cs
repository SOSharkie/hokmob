using System.Text.Json;
using System.Text.Json.Nodes;

namespace HokMob.App.Services
{
    /// <summary>
    /// Reads final scores from api-web's season schedule of a team (club-schedule-season/{team}/{season}), whose games
    /// have homeTeam and awayTeam with their id and score. Its score is the final one: a shootout's winner has the goal
    /// the shootout gives them (5-4). The stats API's per game team rows gave the scores until 2026-12, when it stopped
    /// filtering by game ID.
    /// </summary>
    public static class ScheduleGameScores
    {
        /// <summary>
        /// Adds homeTeamId, visitingTeamId, homeScore and visitingScore to the games (rows with a gameId) found in the
        /// schedules with both scores. A game that isn't in them, hasn't been played, or whose schedule call failed (a
        /// null body) is left without a score.
        /// </summary>
        /// <param name="games">The rows to add the scores to.</param>
        /// <param name="schedules">The schedules' bodies, null for a call that failed.</param>
        public static void AddScores(List<JsonObject> games, IEnumerable<string?> schedules)
        {
            var scheduledGames = new Dictionary<long, JsonObject>();
            foreach (var schedule in schedules)
            {
                foreach (var game in ReadGames(schedule))
                {
                    if (GetLongValue(game["id"]) is { } id)
                    {
                        scheduledGames[id] = game;
                    }
                }
            }

            foreach (var game in games)
            {
                var gameId = GetLongValue(game["gameId"]);
                if (gameId == null || !scheduledGames.TryGetValue(gameId.Value, out var scheduled))
                {
                    continue;
                }
                var homeTeamId = GetLongValue(scheduled["homeTeam"]?["id"]);
                var visitingTeamId = GetLongValue(scheduled["awayTeam"]?["id"]);
                var homeScore = GetLongValue(scheduled["homeTeam"]?["score"]);
                var visitingScore = GetLongValue(scheduled["awayTeam"]?["score"]);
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
        /// A schedule's games, or none when the body is missing or has no games array.
        /// </summary>
        private static IEnumerable<JsonObject> ReadGames(string? schedule)
        {
            if (string.IsNullOrEmpty(schedule))
            {
                return [];
            }
            try
            {
                return JsonNode.Parse(schedule)?["games"] is JsonArray games ? games.OfType<JsonObject>().ToList() : [];
            }
            catch (JsonException)
            {
                return [];
            }
        }

        private static long? GetLongValue(JsonNode? node)
        {
            return node is JsonValue value && value.TryGetValue(out long number) ? number : null;
        }
    }
}
