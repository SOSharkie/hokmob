using System.Text.RegularExpressions;
using HokMob.App.Services;
using Microsoft.AspNetCore.Mvc;

namespace HokMob.App.Controllers
{
    /// <summary>
    /// Proxies requests from the Angular app to the NHL web API, avoiding browser CORS restrictions.
    /// Example: GET /api/nhl/score/now -> https://api-web.nhle.com/v1/score/now
    /// </summary>
    [ApiController]
    [Route("api/nhl")]
    public class NhlController : ControllerBase
    {
        // Only these top-level NHL API paths may be proxied, so this can't be used as an open proxy.
        private static readonly HashSet<string> AllowedRoots = new(StringComparer.OrdinalIgnoreCase)
        {
            "score", "scoreboard", "schedule", "club-schedule", "club-schedule-season", "standings",
            "gamecenter", "player", "roster", "club-stats", "playoff-series", "playoff-bracket",
            "skater-stats-leaders", "goalie-stats-leaders", "draft", "edge"
        };

        /// <summary>
        /// What a path segment may be, like "2026-12-01", "8478402" or "play-by-play". Anything else, like a backslash or
        /// an encoded "..", which HttpClient would resolve into a path outside AllowedRoots, is refused. A segment can't
        /// start with a dot, so "." and ".." can't get through either.
        /// </summary>
        private static readonly Regex SegmentPattern = new("^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$", RegexOptions.Compiled);

        /// <summary>The most path segments a proxied path has (edge/skater-detail/{id}/{season}/{gameType} is 5).</summary>
        private const int MaxSegments = 8;

        /// <summary>The leaders roots' only query parameters: categories like "points,goals" and a limit.</summary>
        private static readonly HashSet<string> LeadersRoots = new(StringComparer.OrdinalIgnoreCase)
        {
            "skater-stats-leaders", "goalie-stats-leaders"
        };

        private static readonly Regex CategoriesPattern = new("^[A-Za-z]{1,40}(,[A-Za-z]{1,40}){0,19}$", RegexOptions.Compiled);

        private const int MaxLeadersLimit = 100;

        private readonly NhlApiClient _nhlApiClient;
        private readonly ILogger<NhlController> _logger;

        public NhlController(NhlApiClient nhlApiClient, ILogger<NhlController> logger)
        {
            _nhlApiClient = nhlApiClient;
            _logger = logger;
        }

        [HttpGet("{**path}")]
        public async Task<IActionResult> Get(string path, CancellationToken cancellationToken)
        {
            var segments = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (segments.Length == 0 || segments.Length > MaxSegments || !AllowedRoots.Contains(segments[0]) ||
                !segments.All(SegmentPattern.IsMatch))
            {
                return NotFound();
            }
            var queryString = GetQueryString(segments[0]);
            if (queryString == null)
            {
                return BadRequest();
            }

            try
            {
                var response = await _nhlApiClient.GetAsync(string.Join('/', segments), queryString, cancellationToken);
                var statusCode = (int)response.StatusCode;
                if (statusCode >= 400)
                {
                    // The NHL API answers an error with an HTML page, which would reach the Angular app labelled
                    // as JSON and die in its parser rather than in the service's error handler.
                    return StatusCode(statusCode, new {status = statusCode, error = "The NHL API request failed."});
                }
                return new ContentResult
                {
                    StatusCode = statusCode,
                    Content = response.Content,
                    ContentType = "application/json"
                };
            }
            catch (Exception ex) when ((ex is HttpRequestException or TaskCanceledException) && !cancellationToken.IsCancellationRequested)
            {
                _logger.LogError(ex, "Failed to reach NHL API for {Path}", path);
                return StatusCode(StatusCodes.Status502BadGateway);
            }
        }

        /// <summary>
        /// The query string to forward, rebuilt from the parameters a root takes, in a fixed order: "" for every root
        /// but the leaders, which take limit and categories. Anything else the client sends is dropped, so a made up
        /// parameter can't skip the cache (it's part of the cache key) and send every request on to the NHL. Null when
        /// limit or categories isn't valid.
        /// </summary>
        /// <param name="root">The path's first segment, like "skater-stats-leaders".</param>
        private string? GetQueryString(string root)
        {
            if (!LeadersRoots.Contains(root))
            {
                return "";
            }

            var parameters = new List<string>();
            var limit = Request.Query["limit"].ToString();
            if (limit != "")
            {
                if (!int.TryParse(limit, out var limitValue) || limitValue < 1 || limitValue > MaxLeadersLimit)
                {
                    return null;
                }
                parameters.Add("limit=" + limitValue);
            }
            var categories = Request.Query["categories"].ToString();
            if (categories != "")
            {
                if (!CategoriesPattern.IsMatch(categories))
                {
                    return null;
                }
                parameters.Add("categories=" + categories);
            }
            return parameters.Count == 0 ? "" : "?" + string.Join('&', parameters);
        }
    }
}
