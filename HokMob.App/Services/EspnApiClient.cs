using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;

namespace HokMob.App.Services
{
    /// <summary>
    /// A game on ESPN's NHL scoreboard, with the NHL's team abbreviations.
    /// </summary>
    /// <param name="EspnId">ESPN's game ID, like "401892913".</param>
    /// <param name="HomeAbbrev">The home team's NHL abbreviation, like "BUF".</param>
    /// <param name="AwayAbbrev">The away team's NHL abbreviation, like "ANA".</param>
    /// <param name="State">"pre", "in" or "post".</param>
    /// <param name="OnEspnPlus">Whether ESPN lists ESPN+ among the game's broadcasts.</param>
    public record EspnGame(string EspnId, string HomeAbbrev, string AwayAbbrev, string State, bool OnEspnPlus);

    /// <summary>
    /// Typed HttpClient for ESPN's public site and Watch APIs, for the game page's ESPN+ links. Neither API is
    /// documented, so anything unexpected in a response is skipped rather than failing the page (see "ESPN" in
    /// docs/nhl-api.md). Both responses are cached for a minute, so visitors share one request each.
    /// </summary>
    public class EspnApiClient
    {
        /// <summary>The scoreboard of one day, which lists every game with ESPN's ID, teams, state and broadcasts.</summary>
        private const string ScoreboardUrl =
            "https://site.web.api.espn.com/apis/v2/scoreboard/header?sport=hockey&league=nhl&dates=";

        /// <summary>
        /// ESPN Watch's home page, which lists every live ESPN+ game (and nothing upcoming) with its streams.
        /// </summary>
        private const string WatchHomeUrl =
            "https://watch.product.api.espn.com/api/product/v3/watchespn/web/home?lang=en&countryCode=US&tz=America/New_York";

        private static readonly TimeSpan CacheDuration = TimeSpan.FromMinutes(1);

        /// <summary>ESPN's abbreviations that differ from the NHL's.</summary>
        private static readonly Dictionary<string, string> NhlAbbrevs = new(StringComparer.OrdinalIgnoreCase)
        {
            ["LA"] = "LAK",
            ["NJ"] = "NJD",
            ["SJ"] = "SJS",
            ["TB"] = "TBL",
            ["UTAH"] = "UTA"
        };

        private readonly HttpClient _httpClient;
        private readonly IMemoryCache _cache;
        private readonly ILogger<EspnApiClient> _logger;

        public EspnApiClient(HttpClient httpClient, IMemoryCache cache, ILogger<EspnApiClient> logger)
        {
            _httpClient = httpClient;
            _cache = cache;
            _logger = logger;
        }

        /// <summary>
        /// Gets the NHL games on ESPN's scoreboard for a day. Returns null when ESPN can't be reached or answers an error.
        /// </summary>
        /// <param name="date">The game day, in US Eastern time like the NHL's gameDate.</param>
        public async Task<IReadOnlyList<EspnGame>?> GetGamesAsync(DateOnly date, CancellationToken cancellationToken)
        {
            var day = date.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
            return await GetCachedAsync("espn:scoreboard:" + day, ScoreboardUrl + day, ParseGames,
                games => games.Count, cancellationToken);
        }

        /// <summary>
        /// Gets the stream ID of each live ESPN+ game by ESPN's game ID, from ESPN Watch. Returns null when ESPN can't be
        /// reached or answers an error.
        /// </summary>
        public async Task<IReadOnlyDictionary<string, Guid>?> GetLiveStreamsAsync(CancellationToken cancellationToken)
        {
            return await GetCachedAsync("espn:watch-home", WatchHomeUrl, ParseStreams, streams => streams.Count,
                cancellationToken);
        }

        /// <summary>
        /// Reads the games from a scoreboard response: sports[0].leagues[0].events[], each with competitors (homeAway,
        /// abbreviation), fullStatus.type.state and broadcasts (name). A game missing any of them is left out.
        /// </summary>
        public static IReadOnlyList<EspnGame> ParseGames(string json)
        {
            var games = new List<EspnGame>();
            using var document = JsonDocument.Parse(json);
            foreach (var league in Children(document.RootElement, "sports").SelectMany(sport => Children(sport, "leagues")))
            {
                foreach (var gameEvent in Children(league, "events"))
                {
                    var id = GetString(gameEvent, "id");
                    var competitors = Children(gameEvent, "competitors").ToList();
                    var home = competitors.FirstOrDefault(team => GetString(team, "homeAway") == "home");
                    var away = competitors.FirstOrDefault(team => GetString(team, "homeAway") == "away");
                    var homeAbbrev = ToNhlAbbrev(GetString(home, "abbreviation"));
                    var awayAbbrev = ToNhlAbbrev(GetString(away, "abbreviation"));
                    if (id == null || !id.All(char.IsAsciiDigit) || homeAbbrev == null || awayAbbrev == null)
                    {
                        continue;
                    }
                    var state = gameEvent.TryGetProperty("fullStatus", out var status) &&
                                status.TryGetProperty("type", out var type)
                        ? GetString(type, "state") ?? ""
                        : "";
                    var onEspnPlus = Children(gameEvent, "broadcasts")
                        .Any(broadcast => GetString(broadcast, "name") == "ESPN+" ||
                                          GetString(broadcast, "shortName") == "ESPN+");
                    games.Add(new EspnGame(id, homeAbbrev, awayAbbrev, state, onEspnPlus));
                }
            }
            return games;
        }

        /// <summary>
        /// Reads each live game's first stream from ESPN Watch's home page: any listing with isEvent and an eventId, whose
        /// streams[] have a GUID id. The listings sit in nested buckets whose shape changes, so the whole response is
        /// searched. Only ESPN+ (BAM_DTC) streams are kept, the first one ESPN lists for a game.
        /// </summary>
        public static IReadOnlyDictionary<string, Guid> ParseStreams(string json)
        {
            var streams = new Dictionary<string, Guid>();
            using var document = JsonDocument.Parse(json);
            var pending = new Stack<JsonElement>();
            pending.Push(document.RootElement);
            while (pending.Count > 0)
            {
                var element = pending.Pop();
                if (element.ValueKind == JsonValueKind.Array)
                {
                    // Pushed in reverse, so a bucket's listings are read in ESPN's order
                    foreach (var child in element.EnumerateArray().Reverse())
                    {
                        pending.Push(child);
                    }
                    continue;
                }
                if (element.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }
                if (element.TryGetProperty("isEvent", out var isEvent) && isEvent.ValueKind == JsonValueKind.True &&
                    element.TryGetProperty("eventId", out var eventId))
                {
                    var key = eventId.ValueKind == JsonValueKind.Number ? eventId.GetRawText() : GetString(element, "eventId");
                    var stream = Children(element, "streams").Select(item => new
                        {
                            Id = Guid.TryParse(GetString(item, "id"), out var guid) ? guid : Guid.Empty,
                            Source = item.TryGetProperty("source", out var source) ? GetString(source, "id") : null
                        })
                        .FirstOrDefault(item => item.Id != Guid.Empty && item.Source == "BAM_DTC");
                    if (key != null && stream != null && !streams.ContainsKey(key))
                    {
                        streams[key] = stream.Id;
                    }
                    continue;
                }
                foreach (var property in element.EnumerateObject().Reverse())
                {
                    pending.Push(property.Value);
                }
            }
            return streams;
        }

        /// <summary>
        /// The NHL's abbreviation for an ESPN one, like "SJS" for "SJ". Others are the same in both.
        /// </summary>
        public static string? ToNhlAbbrev(string? espnAbbrev)
        {
            if (string.IsNullOrWhiteSpace(espnAbbrev))
            {
                return null;
            }
            return NhlAbbrevs.TryGetValue(espnAbbrev, out var nhlAbbrev) ? nhlAbbrev : espnAbbrev.ToUpperInvariant();
        }

        /// <summary>
        /// Returns a successful response read by parse, cached for CacheDuration, or null when the request fails or the
        /// response isn't JSON. Failures aren't cached, so the next visitor tries again. Only what's read is kept, not
        /// the response (ESPN Watch's home page is about 600 KB).
        /// </summary>
        private async Task<T?> GetCachedAsync<T>(string cacheKey, string url, Func<string, T> parse, Func<T, int> count,
            CancellationToken cancellationToken) where T : class
        {
            if (_cache.TryGetValue(cacheKey, out T? cached) && cached != null)
            {
                return cached;
            }
            try
            {
                using var response = await _httpClient.GetAsync(url, cancellationToken);
                if (!response.IsSuccessStatusCode)
                {
                    _logger.LogWarning("ESPN returned {StatusCode} for {Url}", (int)response.StatusCode, url);
                    return null;
                }
                var result = parse(await response.Content.ReadAsStringAsync(cancellationToken));
                // About 100 bytes an entry
                _cache.Set(cacheKey, result, new MemoryCacheEntryOptions
                {
                    AbsoluteExpirationRelativeToNow = CacheDuration,
                    Size = 100 + count(result) * 100
                });
                return result;
            }
            catch (JsonException ex)
            {
                _logger.LogError(ex, "ESPN sent a response that isn't JSON for {Url}", url);
                return null;
            }
            catch (Exception ex) when ((ex is HttpRequestException or TaskCanceledException) &&
                                       !cancellationToken.IsCancellationRequested)
            {
                _logger.LogError(ex, "Failed to reach ESPN for {Url}", url);
                return null;
            }
        }

        private static IEnumerable<JsonElement> Children(JsonElement? element, string name)
        {
            if (element is {ValueKind: JsonValueKind.Object} value && value.TryGetProperty(name, out var children) &&
                children.ValueKind == JsonValueKind.Array)
            {
                return children.EnumerateArray();
            }
            return [];
        }

        private static string? GetString(JsonElement? element, string name)
        {
            if (element is {ValueKind: JsonValueKind.Object} value && value.TryGetProperty(name, out var property) &&
                property.ValueKind == JsonValueKind.String)
            {
                return property.GetString();
            }
            return null;
        }
    }
}
