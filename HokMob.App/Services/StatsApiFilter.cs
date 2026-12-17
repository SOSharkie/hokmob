namespace HokMob.App.Services
{
    /// <summary>
    /// Builds a stats API filter (cayenneExp) the way NHL.com's stats pages do, since 2026-12 the only queries the stats
    /// API answers (see "Query rules" in docs/nhl-api.md): the clauses sorted by their text, a season as a range, and
    /// no seasonId=, teamId, playerId or gameId clauses, which it rejects with 400 "Unsupported request (...)".
    /// </summary>
    public static class StatsApiFilter
    {
        /// <summary>The NHL's first season, the start of a player's career range.</summary>
        public const int FirstSeason = 19171918;

        /// <summary>
        /// Joins the clauses with "and", in the order the stats API requires: sorted by their text, so franchiseId comes
        /// before gameTypeId, then seasonId&lt;= before seasonId&gt;=, then skaterFullName.
        /// </summary>
        public static string Build(params IEnumerable<string> clauses)
        {
            return string.Join(" and ", clauses.Order(StringComparer.Ordinal));
        }

        /// <summary>
        /// The clauses of one season, or of a range of seasons. The stats API rejects seasonId=20262027.
        /// </summary>
        public static string[] Seasons(int from, int? to = null)
        {
            return [$"seasonId<={to ?? from}", $"seasonId>={from}"];
        }

        /// <summary>
        /// A clause that finds a player by name, the only way left to ask for one player (NHL.com's player search):
        /// skaterFullName or goalieFullName likeIgnoreCase "%Connor McDavid%". The rows can include other players whose
        /// name contains it, so the caller keeps the ones with the player's ID. Null for a name that can't be quoted.
        /// </summary>
        public static string? PlayerName(bool isGoalie, string? name)
        {
            if (string.IsNullOrWhiteSpace(name) || name.IndexOfAny(['"', '\\', '%']) >= 0)
            {
                return null;
            }
            return $"{(isGoalie ? "goalieFullName" : "skaterFullName")} likeIgnoreCase \"%{name.Trim()}%\"";
        }
    }
}
