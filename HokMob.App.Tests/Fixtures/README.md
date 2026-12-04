# Backend test fixtures

Real responses from the NHL APIs, captured on 2026-12-04. Only item counts are trimmed: a schedule week keeps every
day, with the first game of each game type on it. Add a fixture the same way (curl the real response), rather than
writing one by hand.

| File | Request |
|---|---|
| `season-latest-2.json` | Stats API `season?sort=[{"property":"id","direction":"DESC"}]&limit=2`, the query `NhlSeasonService` sends |
| `season-latest-10.json` | The same with `limit=10`: 2017-18 to 2026-27, including 2020-21 without a preseason |
| `schedule-2026-04-17.json` | api-web `schedule/2026-04-17`: the 2025-26 regular season's last day, playoffs from 04-18 |
| `schedule-2027-04-10.json`, `schedule-2027-04-17.json` | api-web `schedule/2027-04-10` and `/2027-04-17`: the 2026-27 regular season's last day and the week after, no playoffs scheduled yet |
| `schedule-2021-05-19.json`, `schedule-2021-05-12.json` | api-web `schedule/2021-05-19` and `/2021-05-12`: 2020-21, whose playoffs started on 05-15, before its last regular season day (05-19) |
| `skater-summary-games-8478402.json` | Stats API `skater/summary?isAggregate=false&isGame=true`, McDavid's last 10 games |
| `team-summary-games-8478402.json` | Stats API `team/summary?isAggregate=false&isGame=true&cayenneExp=gameId in (…)` for those 10 games, with two shootouts (2026020375, 2026020441) |
