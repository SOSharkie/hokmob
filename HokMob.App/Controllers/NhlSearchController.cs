using System.Text.RegularExpressions;
using HokMob.App.Services;
using Microsoft.AspNetCore.Mvc;

namespace HokMob.App.Controllers
{
    /// <summary>
    /// Player search for the header search box: the player index the browser ranks itself, and the NHL's player
    /// search for the players it doesn't have.
    /// Example: GET /api/nhl-search/player?q=mac -> https://search.d3.nhle.com/api/v1/search/player?...
    /// Only the query parameters below are forwarded; everything else the client sends is dropped.
    /// </summary>
    [ApiController]
    [Route("api/nhl-search")]
    public class NhlSearchController : ControllerBase
    {
        private const int MaxLimit = 20;

        /// <summary>
        /// The longest search text: longer than any player's full name. Each new text is a call to the NHL's search, so
        /// it's kept short of anything that would only fill the cache.
        /// </summary>
        private const int MaxQueryLength = 50;

        private const string DefaultCulture = "en-us";

        private static readonly Regex CulturePattern = new("^[a-zA-Z]{2}-[a-zA-Z]{2}$", RegexOptions.Compiled);

        private readonly NhlSearchApiClient _nhlSearchApiClient;
        private readonly NhlPlayerSearchIndexService _playerSearchIndexService;
        private readonly ILogger<NhlSearchController> _logger;

        public NhlSearchController(NhlSearchApiClient nhlSearchApiClient,
            NhlPlayerSearchIndexService playerSearchIndexService, ILogger<NhlSearchController> logger)
        {
            _nhlSearchApiClient = nhlSearchApiClient;
            _playerSearchIndexService = playerSearchIndexService;
            _logger = logger;
        }

        /// <summary>
        /// Returns the player index the header search ranks and fuzzy matches in the browser: every NHL player of the
        /// current and last regular season, as { season, players: { playerId, name, position, team, season, current,
        /// score } } columns. See NhlPlayerSearchIndexService. The browser may keep it for 30 minutes.
        /// </summary>
        [HttpGet("players")]
        public async Task<IActionResult> GetPlayerIndex(CancellationToken cancellationToken)
        {
            var json = await _playerSearchIndexService.GetIndexJsonAsync(cancellationToken);
            if (json == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }
            Response.Headers.CacheControl = "private, max-age=1800";
            return new ContentResult {StatusCode = 200, Content = json, ContentType = "application/json"};
        }

        /// <summary>
        /// Searches players by name.
        /// </summary>
        /// <param name="q">The search text, up to MaxQueryLength characters. Required.</param>
        /// <param name="limit">The maximum number of results, capped at 20.</param>
        /// <param name="active">Whether to only return active players.</param>
        /// <param name="culture">The culture, like "en-us". Only a language-region code is accepted.</param>
        [HttpGet("player")]
        public async Task<IActionResult> SearchPlayers(string? q, int? limit, bool? active, string? culture,
            CancellationToken cancellationToken)
        {
            var query = q?.Trim();
            if (string.IsNullOrEmpty(query) || query.Length > MaxQueryLength)
            {
                return BadRequest();
            }

            try
            {
                var response = await _nhlSearchApiClient.SearchPlayersAsync(query, Math.Clamp(limit ?? MaxLimit, 1, MaxLimit),
                    active, GetCulture(culture), cancellationToken);
                return new ContentResult
                {
                    StatusCode = (int)response.StatusCode,
                    Content = response.Content,
                    ContentType = "application/json"
                };
            }
            catch (Exception ex) when ((ex is HttpRequestException or TaskCanceledException) && !cancellationToken.IsCancellationRequested)
            {
                _logger.LogError(ex, "Failed to reach the NHL search API for {Query}", query);
                return StatusCode(StatusCodes.Status502BadGateway);
            }
        }

        /// <summary>
        /// Returns a culture like "en-us", or the default for anything else.
        /// </summary>
        private static string GetCulture(string? culture)
        {
            if (culture == null || !CulturePattern.IsMatch(culture))
            {
                return DefaultCulture;
            }
            return culture.ToLowerInvariant();
        }
    }
}
