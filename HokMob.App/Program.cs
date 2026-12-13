using HokMob.App.Services;

var builder = WebApplication.CreateBuilder(args);

// Add services to the container.

builder.Services.AddControllersWithViews();
builder.Services.AddApiRateLimits();
builder.Services.AddHsts(options =>
{
    options.MaxAge = TimeSpan.FromDays(365);
});
// Every cache entry sets a Size (see NhlApiClient, NhlStatsApiClient, NhlSearchApiClient); this bounds the total to
// about 150 MB, safe for both the 1 GB (F1) and 1.75 GB (B1) Azure App Service quotas the app runs on.
builder.Services.AddMemoryCache(options =>
{
    options.SizeLimit = 150 * 1024 * 1024;
});
builder.Services.AddScoped<NhlSeasonService>();
builder.Services.AddScoped<NhlPlayerSearchIndexService>();
builder.Services.AddHttpClient<NhlApiClient>(client =>
{
    client.BaseAddress = new Uri(NhlApiClient.BaseUrl);
    // Longer than the other two: api-web serves the current day's score/{date} from its origin with no-store, and
    // a struggling origin takes anywhere from 3 to 20 seconds. At 10s a good chunk of those became 502s with
    // nothing cached to fall back on yet (see "Surviving an api-web outage" in docs/nhl-api.md). Callers sharing an
    // in-flight request wait this long before the last known good copy is served, so it is a ceiling, not a target.
    client.Timeout = TimeSpan.FromSeconds(20);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("HokMob/1.0");
});
builder.Services.AddHttpClient<NhlStatsApiClient>(client =>
{
    client.BaseAddress = new Uri(NhlStatsApiClient.BaseUrl);
    client.Timeout = TimeSpan.FromSeconds(10);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("HokMob/1.0");
});
builder.Services.AddHttpClient<NhlSearchApiClient>(client =>
{
    client.BaseAddress = new Uri(NhlSearchApiClient.BaseUrl);
    client.Timeout = TimeSpan.FromSeconds(10);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("HokMob/1.0");
});
// ESPN's scoreboard and Watch pages, for the game page's ESPN+ links. It has two hosts, so no BaseAddress.
builder.Services.AddHttpClient<EspnApiClient>(client =>
{
    client.Timeout = TimeSpan.FromSeconds(10);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("HokMob/1.0");
});
// A game page is about 5 MB of HTML, so it's asked for compressed and given longer than the NHL APIs.
builder.Services.AddHttpClient<NaturalStatTrickClient>(client =>
{
    client.BaseAddress = new Uri(NaturalStatTrickClient.BaseUrl);
    client.Timeout = TimeSpan.FromSeconds(30);
    client.DefaultRequestHeaders.UserAgent.ParseAdd("HokMob/1.0");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler
{
    AutomaticDecompression = System.Net.DecompressionMethods.All
});

var app = builder.Build();

// The visitor's address, for the rate limits (see RateLimits.AddApiRateLimits)
app.UseForwardedHeaders();

// Configure the HTTP request pipeline.
if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
}

app.UseHttpsRedirection();
app.Use(async (context, next) =>
{
    // The site isn't meant to be framed (no clickjacking), and a response is only ever read as the type it's sent as.
    // A full Content-Security-Policy would need the Angular build's inline styles and handlers allowed first.
    var headers = context.Response.Headers;
    headers["X-Content-Type-Options"] = "nosniff";
    headers["X-Frame-Options"] = "DENY";
    headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    headers["Content-Security-Policy"] = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'";
    await next();
});
app.UseStaticFiles();
app.UseRouting();
app.UseRateLimiter();


app.MapControllerRoute(
    name: "default",
    pattern: "{controller}/{action=Index}/{id?}");

app.MapFallbackToFile("index.html");

app.Run();
