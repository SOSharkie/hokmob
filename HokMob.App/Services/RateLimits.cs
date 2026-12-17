using System.Globalization;
using System.Net;
using System.Net.Sockets;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;

namespace HokMob.App.Services
{
    /// <summary>
    /// Per visitor request limits for /api, so one client can't make the backend flood the NHL's APIs or spend Natural
    /// Stat Trick's tokens (see "Rate limits" in docs/nhl-api.md). Every /api request takes a token from the visitor's
    /// bucket; the endpoints that cost the most upstream also take one from the Expensive policy's window. Past either,
    /// the backend answers 429 with a Retry-After, which the Angular services treat like any failed request.
    /// </summary>
    public static class RateLimits
    {
        /// <summary>
        /// The policy for endpoints that fan out to many upstream requests or cost NST tokens: /api/nst/*, and the stats
        /// API's player, season players, league players, team games and draft endpoints.
        /// </summary>
        public const string Expensive = "expensive";

        /// <summary>
        /// The most /api requests a visitor can make at once. A page loads up to about 25, and the scoreboard refreshes
        /// every 10 seconds, so this leaves room for opening several pages quickly.
        /// </summary>
        private const int ApiBurst = 120;

        /// <summary>How many /api requests a visitor gets back every ApiReplenishmentPeriod: 240 a minute.</summary>
        private const int ApiTokensPerPeriod = 20;

        private static readonly TimeSpan ApiReplenishmentPeriod = TimeSpan.FromSeconds(5);

        /// <summary>
        /// How many Expensive requests a visitor can make a minute. A player page makes 3 and a live game page asks NST
        /// once a minute, so this is several pages a minute.
        /// </summary>
        private const int ExpensivePerMinute = 30;

        /// <summary>
        /// Adds the /api limits, and reads the visitor's address from X-Forwarded-For. Azure App Service's front end
        /// appends the address it saw to that header, so only the last value (ForwardLimit 1) is trusted: a client can
        /// put anything before it. A CDN in front of App Service would be that last value instead, and this would then
        /// need its own client IP header.
        /// </summary>
        public static IServiceCollection AddApiRateLimits(this IServiceCollection services)
        {
            services.Configure<ForwardedHeadersOptions>(options =>
            {
                options.ForwardedHeaders = ForwardedHeaders.XForwardedFor;
                options.ForwardLimit = 1;
                // App Service's front end isn't at a fixed address, and the app can only be reached through it
                options.KnownNetworks.Clear();
                options.KnownProxies.Clear();
            });

            return services.AddRateLimiter(options =>
            {
                options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
                options.OnRejected = (context, _) =>
                {
                    if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
                    {
                        context.HttpContext.Response.Headers["Retry-After"] =
                            Math.Ceiling(retryAfter.TotalSeconds).ToString(CultureInfo.InvariantCulture);
                    }
                    return ValueTask.CompletedTask;
                };

                // Static files and the Angular app aren't limited: they never reach an upstream API.
                options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(context =>
                    context.Request.Path.StartsWithSegments("/api")
                        ? RateLimitPartition.GetTokenBucketLimiter(GetClientKey(context), _ => new TokenBucketRateLimiterOptions
                        {
                            TokenLimit = ApiBurst,
                            TokensPerPeriod = ApiTokensPerPeriod,
                            ReplenishmentPeriod = ApiReplenishmentPeriod,
                            QueueLimit = 0,
                            AutoReplenishment = true
                        })
                        : RateLimitPartition.GetNoLimiter(""));

                options.AddPolicy(Expensive, context =>
                    RateLimitPartition.GetFixedWindowLimiter(GetClientKey(context), _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = ExpensivePerMinute,
                        Window = TimeSpan.FromMinutes(1),
                        QueueLimit = 0,
                        AutoReplenishment = true
                    }));
            });
        }

        /// <summary>
        /// The visitor a request counts against: its IPv4 address, or its IPv6 address's /64 network, since one
        /// connection is usually given a whole /64 and could otherwise pick a new address per request.
        /// </summary>
        public static string GetClientKey(HttpContext context)
        {
            var address = context.Connection.RemoteIpAddress;
            if (address == null)
            {
                return "unknown";
            }
            if (address.IsIPv4MappedToIPv6)
            {
                address = address.MapToIPv4();
            }
            if (address.AddressFamily == AddressFamily.InterNetworkV6)
            {
                var bytes = address.GetAddressBytes();
                Array.Clear(bytes, 8, 8);
                return new IPAddress(bytes) + "/64";
            }
            return address.ToString();
        }
    }
}
