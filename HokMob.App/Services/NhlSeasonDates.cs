using System.Globalization;
using System.Text.Json.Nodes;

namespace HokMob.App.Services
{
    /// <summary>
    /// A season's dates from a row of the stats API's season report: its ID, the game day of its first game and the
    /// last day of its regular season. The stats API's game report used to give the first game, but since 2026-12 it
    /// only answers a lookup of one game (see "Season dates and playoff mode" in docs/nhl-api.md).
    /// </summary>
    /// <param name="Id">The season ID, like 20262027.</param>
    /// <param name="FirstGameDate">The game day of the first preseason game, or of the first regular season game for a
    /// season without a preseason (2020-21). Null when the row has neither.</param>
    /// <param name="RegularSeasonEndDate">The game day of the last regular season game, or null.</param>
    public record NhlSeasonDates(long Id, DateOnly? FirstGameDate, DateOnly? RegularSeasonEndDate)
    {
        /// <summary>The game type of a playoff game in api-web's schedule.</summary>
        private const int PlayoffGameType = 3;

        /// <summary>
        /// Reads a season report row, or returns null when it has no ID. preseasonStartdate and startDate are the
        /// first game's Eastern start time, like "2023-09-23T00:05:00" for a game at 4:05 UTC, so their date part is
        /// the game day the schedule lists it on.
        /// </summary>
        public static NhlSeasonDates? FromSeasonRow(JsonObject row)
        {
            if (row["id"] is not JsonValue idValue || !idValue.TryGetValue(out long id))
            {
                return null;
            }
            var firstGameDate = ReadDate(row["preseasonStartdate"]) ?? ReadDate(row["startDate"]);
            return new NhlSeasonDates(id, firstGameDate, ReadDate(row["regularSeasonEndDate"]));
        }

        /// <summary>
        /// Reads the date part of a stats API date or date and time, like "2027-04-10T00:00:00", without converting it
        /// to another time zone. Null when it's missing or isn't a date.
        /// </summary>
        public static DateOnly? ReadDate(JsonNode? node)
        {
            if (node is not JsonValue value || !value.TryGetValue(out string? text) || text == null || text.Length < 10)
            {
                return null;
            }
            return DateOnly.TryParseExact(text[..10], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None,
                out var date)
                ? date
                : null;
        }

        /// <summary>
        /// Finds the first day with a playoff game in a week of api-web's schedule/{date} ({ gameWeek: [{ date,
        /// games: [{ gameType }] }] }), or null when the week has none.
        /// </summary>
        /// <exception cref="System.Text.Json.JsonException">When the body isn't JSON.</exception>
        public static DateOnly? FindFirstPlayoffGameDate(string scheduleContent)
        {
            if (JsonNode.Parse(scheduleContent) is not JsonObject body || body["gameWeek"] is not JsonArray days)
            {
                return null;
            }

            DateOnly? first = null;
            foreach (var day in days.OfType<JsonObject>())
            {
                var date = ReadDate(day["date"]);
                if (date == null || (first != null && date >= first) || day["games"] is not JsonArray games)
                {
                    continue;
                }
                if (games.OfType<JsonObject>().Any(game =>
                        game["gameType"] is JsonValue type && type.TryGetValue(out int gameType) &&
                        gameType == PlayoffGameType))
                {
                    first = date;
                }
            }
            return first;
        }
    }
}
