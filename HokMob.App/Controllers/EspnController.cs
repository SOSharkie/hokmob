using System.Globalization;
using System.Text.RegularExpressions;
using HokMob.App.Services;
using Microsoft.AspNetCore.Mvc;

namespace HokMob.App.Controllers
{
    /// <summary>
    /// ESPN's links for an NHL game, for the game page's ESPN+ link and watch button.
    /// Example: GET /api/espn/game?date=2026-12-12&amp;home=BUF&amp;away=ANA
    /// </summary>
    [ApiController]
    [Route("api/espn")]
    public class EspnController : ControllerBase
    {
        private const string GameUrl = "https://www.espn.com/nhl/game/_/gameId/";

        private const string StreamUrl = "https://www.espn.com/watch/player?id=";

        private static readonly Regex AbbrevPattern = new("^[A-Za-z]{3}$", RegexOptions.Compiled);

        private readonly EspnApiClient _espnApiClient;

        public EspnController(EspnApiClient espnApiClient)
        {
            _espnApiClient = espnApiClient;
        }

        /// <summary>
        /// Finds a game on ESPN's scoreboard and returns { espnId, state, onEspnPlus, gameUrl, streamUrl }: the ESPN game
        /// page, and while the game is live on ESPN+, its stream in ESPN's player (null otherwise). Answers 404 when ESPN
        /// has no such game, 400 for a bad date or team, and 502 when ESPN can't be reached. The browser may keep it a
        /// minute.
        /// </summary>
        /// <param name="date">The game day, YYYY-MM-DD in US Eastern time (the NHL's gameDate), within a day of today.</param>
        /// <param name="home">The home team's NHL abbreviation, like "BUF".</param>
        /// <param name="away">The away team's NHL abbreviation, like "ANA".</param>
        [HttpGet("game")]
        public async Task<IActionResult> GetGame(string? date, string? home, string? away,
            CancellationToken cancellationToken)
        {
            if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None,
                    out var day) || !IsNearToday(day) || home == null || away == null || !AbbrevPattern.IsMatch(home) ||
                !AbbrevPattern.IsMatch(away))
            {
                return BadRequest();
            }

            var games = await _espnApiClient.GetGamesAsync(day, cancellationToken);
            if (games == null)
            {
                return StatusCode(StatusCodes.Status502BadGateway);
            }
            var game = games.FirstOrDefault(item =>
                string.Equals(item.HomeAbbrev, home, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(item.AwayAbbrev, away, StringComparison.OrdinalIgnoreCase));
            if (game == null)
            {
                return NotFound();
            }

            string? streamUrl = null;
            if (game is {State: "in", OnEspnPlus: true})
            {
                var streams = await _espnApiClient.GetLiveStreamsAsync(cancellationToken);
                if (streams != null && streams.TryGetValue(game.EspnId, out var streamId))
                {
                    streamUrl = StreamUrl + streamId.ToString("D");
                }
            }

            Response.Headers.CacheControl = "private, max-age=60";
            return Ok(new
            {
                espnId = game.EspnId,
                state = game.State,
                onEspnPlus = game.OnEspnPlus,
                gameUrl = GameUrl + game.EspnId,
                streamUrl
            });
        }

        /// <summary>
        /// Whether a game day is within a day of today in UTC, which covers today in every US and Canadian time zone. It
        /// keeps the scoreboard cache to a few days.
        /// </summary>
        private static bool IsNearToday(DateOnly day)
        {
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            return day >= today.AddDays(-1) && day <= today.AddDays(1);
        }
    }
}
