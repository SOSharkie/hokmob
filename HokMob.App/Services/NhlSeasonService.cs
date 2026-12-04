using Microsoft.Extensions.Caching.Memory;

namespace HokMob.App.Services
{
    /// <summary>
    /// Reads the two latest seasons' dates from the stats API's season report, and works out the current NHL season on
    /// the server the way the client's DateTimeUtils.getCurrentNhlSeason does from /api/nhl-stats/seasons: the newest
    /// season whose first game is at most 2 weeks away or already played. NhlApiClient uses the current season to decide
    /// whether a score/{date} day belongs to the current regular season, so it can be cached long-term once it's
    /// settled. NhlStatsController's /seasons endpoint adds each season's first playoff game to the same dates.
    /// </summary>
    public class NhlSeasonService
    {
        /// <summary>How many days before a season's first game it's considered current (the client's
        /// DateTimeUtils.seasonStartLeadDays).</summary>
        private const int SeasonStartLeadDays = 14;

        private const string LatestSeasonsCacheKey = "nhl:latest-seasons";

        /// <summary>How long the season dates are kept. They only change when a schedule is published.</summary>
        private static readonly TimeSpan CacheDuration = TimeSpan.FromHours(1);

        /// <summary>
        /// How long a failed lookup is kept, so every score response doesn't ask the stats API again while it's failing.
        /// </summary>
        private static readonly TimeSpan FailureCacheDuration = TimeSpan.FromSeconds(60);

        /// <summary>America/New_York, DST-aware. .NET resolves IANA IDs on Windows too (ICU-backed since .NET 6),
        /// so this works the same in Azure App Service and in CI.</summary>
        public static readonly TimeZoneInfo EasternTimeZone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");

        private readonly NhlStatsApiClient _nhlStatsApiClient;
        private readonly IMemoryCache _cache;

        public NhlSeasonService(NhlStatsApiClient nhlStatsApiClient, IMemoryCache cache)
        {
            _nhlStatsApiClient = nhlStatsApiClient;
            _cache = cache;
        }

        /// <summary>
        /// Gets the dates of the two latest seasons, newest first, or null when the stats API call failed. The newest
        /// season can be listed before any of its games are scheduled, so the one before it is included too. Reused
        /// for an hour, and a failure for a minute.
        /// </summary>
        public async Task<IReadOnlyList<NhlSeasonDates>?> GetLatestSeasonsAsync(CancellationToken cancellationToken)
        {
            if (_cache.TryGetValue(LatestSeasonsCacheKey, out LatestSeasons? cached) && cached != null)
            {
                return cached.Seasons;
            }

            var rows = await _nhlStatsApiClient.GetReportAsync("season", new[]
            {
                new KeyValuePair<string, string>("sort", "[{\"property\":\"id\",\"direction\":\"DESC\"}]"),
                new KeyValuePair<string, string>("limit", "2")
            }, cancellationToken);
            var seasons = rows?.Select(NhlSeasonDates.FromSeasonRow).OfType<NhlSeasonDates>().ToList();
            if (seasons is {Count: 0})
            {
                seasons = null;
            }

            // A handful of bytes; not worth counting against the response cache's size limit.
            _cache.Set(LatestSeasonsCacheKey, new LatestSeasons(seasons), new MemoryCacheEntryOptions
            {
                AbsoluteExpirationRelativeToNow = seasons == null ? FailureCacheDuration : CacheDuration,
                Size = 0
            });
            return seasons;
        }

        /// <summary>
        /// Gets the current season ID (like 20262027), or null when the stats API call failed.
        /// </summary>
        public async Task<long?> GetCurrentSeasonIdAsync(CancellationToken cancellationToken)
        {
            var seasons = await GetLatestSeasonsAsync(cancellationToken);
            if (seasons == null)
            {
                return null;
            }
            var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, EasternTimeZone).DateTime);
            return GetCurrentSeason(seasons, today).Id;
        }

        /// <summary>
        /// The newest season whose first game is at most 2 weeks after a day, or already played, or else the oldest one
        /// listed. Mirrors the client's DateTimeUtils.getCurrentNhlSeason.
        /// </summary>
        /// <param name="seasons">The latest seasons, newest first; at least one.</param>
        /// <param name="today">The Eastern day to work it out for.</param>
        public static NhlSeasonDates GetCurrentSeason(IReadOnlyList<NhlSeasonDates> seasons, DateOnly today)
        {
            return seasons.FirstOrDefault(season =>
                       season.FirstGameDate != null && today >= season.FirstGameDate.Value.AddDays(-SeasonStartLeadDays))
                   ?? seasons[^1];
        }

        /// <summary>A season lookup in the cache, whose Seasons are null when it failed.</summary>
        private record LatestSeasons(IReadOnlyList<NhlSeasonDates>? Seasons);
    }
}
