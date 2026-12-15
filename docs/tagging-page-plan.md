# Tagging page plan

A page where a person watching a game (live, a few seconds behind live, or a replay days later) tags the plays the
NHL doesn't record: zone entries, zone exits, defensive zone retrievals and more. Each tag gets the exact game clock,
so it joins the NHL's own data (shots, faceoffs, who was on the ice) to the second.

Status: phases 1 (the clock sync engine) and 2 (replay tagging of finished games, at `/tag/{gameId}`, unlisted) are
built; see [Phase 1: what was built](#phase-1-what-was-built) and [Phase 2: what was built](#phase-2-what-was-built).
When the page is done, this becomes its doc, like [`draft-page.md`](draft-page.md).

## Goals, in order

1. **The game clock is right without effort.** A tag lands on the right second of the game clock. The tagger never
   types a time during play, commercials and stoppages need no attention, and a slip (a missed key, a paused stream)
   is caught and repaired instead of quietly shifting everything after it.
2. **Tagging keeps up with live play.** One key marks the moment, and the details follow while play goes on. Nothing
   blocks, and nothing has to be finished before the next play.
3. **Nothing is lost.** Every change is saved in the browser as it happens, survives a reload, a closed tab or a
   restart, and exports as one JSON file that goes into HokMob's data.

## What the NHL data gives us

Checked against the play-by-play fixtures in `src/app/shared/testing/nhl-api-mocks/` (five finished or live games,
47 to 76 faceoffs each):

- **Every whistle is followed by a faceoff at the same clock time.** In all five games, each `stoppage`, `goal` and
  `penalty` is followed by a `faceoff` with the same `periodDescriptor.number` and `timeInPeriod`, and no faceoff lacks
  one (the one exception was a video review at the end of a period, which is followed by `period-end`). So **the
  faceoffs cut the game into stretches of continuous play**, each with a known start and end on the game clock.
- **Those stretches are short.** In game 2025020952 the 76 stretches between faceoffs ran from 3 to 448 seconds of
  play: median 29 seconds, 90% under 108.
- **The play-by-play says why play stopped:** `details.reason` and `secondaryReason` (`icing`, `offside`,
  `puck-frozen`, `goalie-stopped-after-sog`, ...), including **`tv-timeout`**, about 8 a game, which is when the
  broadcast goes to commercial. Each faceoff has its zone, its coordinates and the team that won it.
- **Times are whole seconds:** `timeInPeriod` (elapsed) and `timeRemaining`. That's the precision of the NHL's own
  data, so it's the accuracy to aim for: **within about a second**.
- **No wall-clock time anywhere.** No play says what time of day it happened, so the game clock can't be read from
  the play-by-play alone. It has to come from the tagger.
- **`rosterSpots`** gives every dressed player's `sweaterNumber`, `teamId` and position.
- **The live play-by-play** has the finished-game shape, plus a `clock` object (`timeRemaining`, `running`,
  `inIntermission`). `gamecenter` responses are cached 10 seconds by the backend (see "Caching" in `nhl-api.md`).
- **Shift charts** (stats API `shiftcharts?cayenneExp=gameId=...`) list every shift with `period`, `startTime`,
  `endTime` (elapsed, whole seconds), `playerId` and `teamId`: 752 rows for game 2026020010. So who was on the ice
  for each tag can be filled in. Whether they fill in **during** a game is unchecked.

## How the clock stays in sync

### The idea

The page keeps its own timeline: the tagger's clock, `performance.timeOrigin + performance.now()`, in milliseconds.
Every key press is stored with that time, raw. **The game clock is never stored as the truth: it's worked out from
the raw times**, every time anything changes, using the play-by-play and a few sync points. So a late correction (the
NHL feed catching up, a missed faceoff key fixed in review, the NHL adjusting a time after the game) re-times every tag
it affects, with no special cases.

Inside one stretch of play the game clock runs at exactly the speed of real time. So **one sync point anywhere in a
stretch times every tag in that stretch**, and errors can't carry past the next stretch.

```text
game clock   07:13 ──────────── 07:42 ║ (stopped: icing, TV timeout)  ║ 07:42 ──────── 08:20 ║ ...
tagger       ▲ Space            ▲ whistle (the page stops by itself)  ▲ Space          ▲ whistle
             └ faceoff 23       └ known from the play-by-play         └ faceoff 24
tags            E   X     E                                              X  E   R
```

### The one key: Space at the puck drop

**Space marks the puck drop.** It's the only sync input during a game: no typing. The page knows from the
play-by-play which faceoff comes next and its clock time (the same as the whistle before it), so the drop fixes the
next stretch completely. About 50 to 75 presses a game, one per faceoff, which the tagger is watching anyway.

- **Whistles need nothing.** The page knows when the clock stops (the stoppage's time), so when its clock reaches it,
  it stops by itself and shows why: "Stopped at 12:47, icing (LAK). Faceoff in LAK's zone. Space when the puck drops."
- **Commercials and stoppages need nothing**, however long, because the clock only restarts at the next Space. A TV
  timeout says so ("TV timeout, commercial break"), so the tagger knows they have time.
- **Pausing or skipping during a stoppage costs nothing either.** A replay can skip a commercial break or an
  intermission freely.
- **The first sync of a game is the same key.** Watching from the start: Space at the opening faceoff. Resuming a
  saved game: the page offers "Resume at faceoff P2 12:47 (where you stopped)", and Space at that faceoff.
- **Joining mid-game** takes one clock check (below), or picking the faceoff from a list.

### Clock check: type what the score bug shows

**`K`, then the clock as shown (`1247`), then Enter at the moment the score bug ticks to that time.** It's the
fallback for joining mid-game and for repairs:

- During play, it's a full sync point (Enter is the moment).
- During a stoppage, the clock isn't moving, so it only says which faceoff comes next. The page then waits for Space.

### Why it stays accurate

- **Reaction time cancels out.** The drop and the tags are all human reactions, each about 0.2 to 0.3 seconds late,
  so the lag shifts both the same way. A setting adds a fixed offset if a tagger finds theirs is systematic.
- **Errors stop at the next faceoff.** Buffering, a stream stutter or a slip only affects one stretch: median 29
  seconds of play.
- **Expected accuracy: within about a second**, the NHL data's own resolution, for every tag in a stretch whose drop
  was marked.

### Live and behind live

- **The page polls the play-by-play every 10 seconds** while the game is live (the backend's cache time; 6 requests a
  minute per tagger, well inside the rate limits).
- **Usually the feed should be ahead of the tagger.** Streams run well behind live, so the whistle should be in the
  feed before the tagger sees it, and the page stops on time. How far ahead ESPN+ actually is needs checking during a
  game.
- **When the tagger is ahead of the feed** (watching close to live), the page keeps running past a whistle it doesn't
  know about yet. When the feed catches up, the stop is put in afterwards and the tags are re-timed (they were stored
  raw). A Space pressed before the feed has the faceoff is kept as "the next faceoff" and resolved when it arrives.
- **"You're ~45 s behind live":** comparing the page's synced clock with the live `clock` tells the tagger how far
  behind they are.
- **No spoilers.** The page shows only what the tagger has already seen: NHL events, the score and stoppage reasons
  up to its own clock, never the feed's latest.

### Slips, and how they're caught

| Slip | What the page does |
|---|---|
| **Space missed** at a faceoff | The page is still showing "Stopped" when the tagger starts tagging plays. It asks "Puck dropped? Space marks it now, Shift+Space marks it 3 s ago", and if ignored, puts an estimated drop just before the first tag, so the stretch is marked **estimated** for review. |
| **Space pressed twice** or by mistake | A second drop sooner than the stretch's play could have lasted (from the play-by-play) is refused, with a flash: "Play can't have reached the whistle yet". |
| **Stream paused** during play | `Shift+P` pauses the page's timeline too, and its clock shows that it's paused. Forgetting only affects that stretch: the next Space repairs it. |
| **Stream skipped** 10 s back or ahead (ESPN+'s buttons) | `←` / `→` tell the page the same. Tags made while rewatching are marked so duplicates are easy to spot in review. |
| **Out of sync** for any other reason | The feed shows NHL events (shots, hits, goals) as the page's clock passes them, so a goal that appears in the feed before or after it happens on screen shows the drift. `K` repairs it. |
| **Keyboard focus lost** (the tagger clicked the stream window) | A full-width banner: "Not receiving keys: click here". Keys pressed elsewhere can't be caught, so this is the most important warning on the page. |

Each tag carries a **clock confidence**: `synced` (its stretch has a drop or a clock check), `estimated` (the drop was
guessed), or `unsynced` (no sync point yet). Review lists everything that isn't `synced`.

### Edge cases to test

- **Offside challenges** can reset the clock to the moment of the offside, so the next faceoff is at an *earlier*
  clock than the whistle. A stretch ends at its own stoppage's time, not at the next faceoff's, so this still works.
- **Overtime** is 5 minutes in the regular season and 20 in the playoffs: the length comes from `periodDescriptor`. The
  shootout isn't tagged.
- **Period ends** have no whistle-then-faceoff pair: a stretch ends at the period's length.
- **The NHL corrects times after a game.** Re-timing against the final play-by-play at export picks the corrections
  up.

## Tagging

### Where the page sits

The stream takes most of a screen, so the page works in four layouts:

- **Docked** (about 420-520 px wide) beside a browser window playing the stream. This is the main layout.
- **Compact** (about 360 × 200 px): the clock, the pending tag, the cheat sheet and the last two tags, nothing else.
  It fits in a corner of the screen beside a nearly full-size stream, or as a strip under it. See [Cheat
  sheet](#cheat-sheet) for floating it over the video.
- **Second screen or full window**, beside the TV or the stream on another monitor.
- **Tablet**, with large touch targets, for tagging on an iPad while watching the TV.

```text
┌──────────────────────────────────────────────────┐
│ LAK 1  SJS 2   P2 12:47  ● synced                │  clock, score as of the clock, sync health
│ STOPPED · icing (LAK) · faceoff LAK zone         │  state line, with the next action
│ [Space] puck drop   ~45 s behind live            │
├──────────────────────────────────────────────────┤
│ ▸ ENTRY  SJS  carry  #48 (name)  ⏱ 12:31         │  the pending tag, building as keys come in
├──────────────────────────────────────────────────┤
│ E entry    C carry P pass D dump T chip F fail   │  the cheat sheet: every key, with the ones
│ X exit     C carry P pass L clear F fail         │  that work right now lit and the rest dimmed
│ R retrieve S won F lost                  M mark  │
│ ␣ drop ⇧␣ 3s ago K clock ⇧P pause ←→ ±10s        │
│ 0-9 player ⇥ team ⏎ save Esc ✕ ⌫ undo [ ] ±1s    │
│ #48 #71 #8 #13 #5 #44                            │  likely skaters: recently tagged, on ice
├──────────────────────────────────────────────────┤
│ 12:31 ENTRY carry SJS #48 (name)                 │  feed: tags and NHL events by clock,
│ 12:22 EXIT  pass  SJS #5  (name)                 │  newest first, editable
│ 12:19 shot-on-goal LAK #11 (NHL)                 │
└──────────────────────────────────────────────────┘
```

### Key grammar: the moment first, the details after

1. **The first key stamps the time.** `E` (entry) the moment the puck crosses the blue line. The tag is created then,
   with that time, before anything else is known.
2. **Then the details, in any order, while play continues:** a type letter (`C` carry, `P` pass, `D` dump, ...),
   player number digits, `Tab` to switch teams. The [cheat sheet](#cheat-sheet) lights up the keys that work at each
   step, so nothing has to be memorized.
3. **No Enter needed.** The next event key, or 4 seconds without a key, saves the pending tag as it is. Anything
   missing (type, player) is saved as unknown and listed for review. `Enter` saves at once, `Esc` throws the pending
   tag away.
4. **Fixing:** `Backspace` removes the last digit, then undoes the last tag. `[` / `]` move the last tag a second
   earlier or later. Any tag in the feed can be edited.

Event keys and type keys never share a letter, so a key always means one thing.

| Key | Event | Types |
|---|---|---|
| `E` | Zone entry | `C` carry, `P` pass, `D` dump-in, `T` chip-in (uncontrolled), `F` failed (denied at the line) |
| `X` | Zone exit | `C` carry, `P` pass, `L` clear (glass, boards), `F` failed (turned over in the zone) |
| `R` | Defensive zone retrieval | `S` won, `F` lost |
| `M` | Mark for review | (a note can be added later) |

| Key | Sync and control |
|---|---|
| `Space` | Puck dropped (`Shift+Space`: it dropped 3 s ago) |
| `K` | Clock check: type the clock, Enter when it ticks to it |
| `Shift+P` | My stream is paused / resumed |
| `←` / `→` | My stream skipped 10 s back / ahead |
| `Tab` | Switch the pending tag's team |
| `0`-`9` | Player number |

Later, once the basics are proven: entry defender (`/` then the defender's number), the lane (left, middle, right) by
clicking a blue line diagram, and passes into shots (`A`: slot, behind the net, cross-slot), linked to the NHL's shot.
Icings, shots, hits, giveaways and takeaways are already in the NHL data, so they're never tagged.

### Cheat sheet

Every key, always on screen, in about 80 px of height: five lines of key caps in a small monospace font, each line
under 50 characters, so it fits the docked and compact layouts without wrapping.

```text
E entry    C carry P pass D dump T chip F fail
X exit     C carry P pass L clear F fail
R retrieve S won F lost                  M mark
␣ drop ⇧␣ 3s ago K clock ⇧P pause ←→ ±10s
0-9 player ⇥ team ⏎ save Esc ✕ ⌫ undo [ ] ±1s
```

- **It's also the "what next" prompt.** The keys that do something right now are lit and the rest dimmed: with an
  entry pending, the entry row's types light up; while the clock is stopped, `␣ drop` pulses. So there's no separate
  hint row, and the sheet teaches the keys by being used.
- **Two sizes, `?` switches them:** the full five lines, or one line with only the keys that work right now (about 20
  px), for a tagger who knows the keys. The choice is remembered.
- **Clicking a key does what pressing it does**, so the sheet is also the mouse and touch controls (on a tablet the key
  caps grow to touch size).
- **Longer help is one click away** (the `?` icon): a dialog with what each event and type means, when to use a chip-in
  rather than a dump-in, and the sync keys explained. It never covers the tagging controls while a tag is pending.

**Floating over the video.** Chrome and Edge can open a page's own always-on-top window (the Document
Picture-in-Picture API, `documentPictureInPicture.requestWindow`). A "Pop out" button would move the compact layout
into one, so the stream can play at full size with the clock, the pending tag and the cheat sheet floating in a corner
above it. Two things to check before relying on it: whether it stays above a stream in full screen on Windows, and
whether keys reach it reliably (the focus banner applies there too). Other browsers keep the compact layout in the
page.

### The team is guessed, and usually right

The page follows where the puck is from the tags and the faceoffs, and picks the team each event most likely belongs
to:

- **After a faceoff**, from its zone and winner (in the play-by-play): won in a team's own zone, its exit is next.
- **An exit** is by the team whose defensive zone the puck is in.
- **An entry** is by the team that last exited, or last had the puck in the neutral zone.
- **A retrieval** is by the team defending the zone after a dump-in.

The pending tag shows the team in its color, so a wrong guess is obvious, and `Tab` flips it.

### Players by number

Digits are matched to the team's `rosterSpots`, and the pending tag shows the player's name next to the number as a check. The
likely skaters show as quick picks: the players tagged in that team's last minute of play, so most likely still on
the ice, then the rest of the roster by position. Two digits save the number at once, one digit waits a moment for a
second.

After the game, the shift charts check every tagged player was on the ice at that second. One who wasn't means a
wrong number or team, and is listed for review.

### Review

A review view, usable in any intermission or after the game, lists the tags that need attention: no type, no player,
an `estimated` or `unsynced` clock, a player who wasn't on the ice, a possible duplicate from a rewind. Each is fixed in
place. This is also where the shift charts and the final play-by-play are joined in.

## Saving and export

### In the browser: localStorage, not sessionStorage

sessionStorage belongs to one tab and is deleted when the tab closes. A crashed tab or a closed laptop three hours into
a game would lose everything, and a replay tagged over several days couldn't be resumed. **localStorage** keeps it
until it's deleted, and is plenty: a game is a few hundred tags and anchors, under 100 KB, against about 5 MB per
site.

- **One key per game** (`hokmob.tagging.{gameId}`) plus a small index of the tagged games.
- **Saved on every change** (debounced about 300 ms), and once more on `pagehide`.
- **Two tabs on the same game** are detected (`BroadcastChannel`), and the second becomes read-only, so they can't
  overwrite each other.
- **Storage is per site**: tags made on `localhost:4200` aren't on the live site and the other way round. Export and
  import move them.
- If the browser refuses to save (storage full), a banner says so and offers the export right away.

### The export file

One JSON file per game (`hokmob-tags-2026020518.json`), downloaded from the page, which can also import it to resume on
another computer. It holds the raw record (so it can always be re-timed) and the resolved tags (so it's usable as is):

```json
{
  "format": "hokmob-tagging",
  "version": 1,
  "gameId": 2026020518,
  "season": 20262027,
  "awayTeamId": 26,
  "homeTeamId": 28,
  "exportedAt": "2026-12-14T21:30:00Z",
  "sync": {
    "anchors": [{"id": "a12", "at": 1765746123456, "kind": "drop", "faceoffEventId": 53}],
    "timeline": [{"kind": "pause", "at": 1765746200000, "until": 1765746230000}]
  },
  "tags": [{
    "id": "t42",
    "at": 1765746150321,
    "event": "entry",
    "type": "carry",
    "teamId": 28,
    "playerId": 8484801,
    "sweater": 48,
    "period": 2,
    "elapsed": 453,
    "clock": "synced",
    "situationCode": "1551",
    "onIce": [8484801, 8478099],
    "note": null
  }]
}
```

### Into HokMob's files

`npm run import-tags -- <file>` from `HokMob.App/ClientApp` checks the file against the schema, re-times it against
the final play-by-play, fills in who was on the ice from the shift charts, and writes the game's file. Where it's
written is an open question (below).

## How it's built

**Route:** `/tag/:gameId`, loaded only when opened (like `trends`), and `/tag` to pick a game from today's or recent
scoreboards. It's linked from the game page once it works, and unlisted until then.

**Data:** `NhlGameService.getGameBundle` already loads the play-by-play through the existing `gamecenter` proxy, so
the first version needs nothing new on the backend. Later, `/api/nhl-stats/shifts?gameId=` (`NhlStatsController`,
built by `NhlStatsApiClient`) for the on-ice check, with a backend test.

| Piece | What it does |
|---|---|
| `shared/utils/game-clock-sync-utils.ts` | Pure: builds the stretches of play from the play-by-play, resolves every raw time to a game clock and a confidence, refuses impossible drops. The heart of the page, and the most tested. |
| `shared/utils/tag-grammar-utils.ts` | Pure: the key state machine (pending tag, type keys, digits, auto-save). |
| `shared/utils/possession-utils.ts` | Pure: where the puck is and which team each event most likely belongs to. |
| `shared/models/tagging/` | The session, tag, anchor and export types. |
| `tagging/tagging-session.service.ts` | localStorage, the game index, two-tab detection, export and import. |
| `tagging/tagging.component` | The page: loads the game, polls while live, handles keys, focus loss. |
| `tagging/sync-bar`, `tag-pad`, `tag-feed`, `tag-review` | The clock and state, the pending tag, the feed, the review list. |
| `tagging/cheat-sheet` | The cheat sheet: lit from the grammar's current step, clickable, two sizes. Also used inside the pop-out window. |
| `ClientApp/import-tags.js` | The import script. |

### Testing

- **A simulated tagger** for the sync utils: from a real play-by-play fixture, generate a session (drops at each
  faceoff with random stoppage lengths, reaction delays of 0.1 to 0.4 s, tags inside the stretches), then add slips: a
  missed drop, a double press, a pause during play, a skip. Assert every `synced` tag lands within a second of its
  true clock, and that each slip is flagged rather than carried forward.
- **Live:** the live fixtures (`gamecenter-2026010001-play-by-play-live.json`, `...2026020144...`) for a feed that
  grows during a session, where stops are put in afterwards.
- **A whole season:** run the stretch builder over every game of a stored season (`data/nhl-play-by-play/`) to find
  every odd case (video reviews, challenges, penalty shots, overtime). The seasons are on the laptop and would need
  copying into this checkout first.
- **The grammar, the possession guess and the service** with the usual unit tests, and the page in the Browser pane.

## Phases

1. **Sync engine (done):** `GameClockSyncUtils` and the simulated tagger, with no page. Done when slips are caught and
   `synced` tags are within a second.
2. **Replay tagging (built):** the page for finished games: Space and clock check, auto-stop, the key grammar for
   entries, exits and retrievals, the cheat sheet, the docked and compact layouts, the feed, undo, localStorage, export
   and import. Done when a full period can be tagged from an ESPN+ replay without touching the mouse, with the stream
   taking most of the screen: every step works from the keyboard, but a real replay hasn't been tagged with it yet.
3. **Live:** polling, late stops and drops, how far behind live, no spoilers.
4. **Review and checks:** the review view, the shifts endpoint and the on-ice check, the tablet layout, and the
   pop-out window over the video.
5. **Into HokMob:** the import script, this doc rewritten as the page's doc, and whatever the game page shows from it.

## Phase 1: what was built

- **`shared/models/tagging/game-clock-sync.model.ts`**: stretches, anchors (`drop`, `clock`, `locate`), the stream's
  pauses and skips, and the resolution (each mark's period, elapsed seconds, confidence and review reasons).
- **`shared/utils/game-clock-sync-utils.ts`**: `buildStretches`, `toStreamTime`, `resolve` and `getClockState`.
- **`shared/testing/tagging-simulator.ts`**: the simulated tagger, seeded, with every slip from the table above, plus
  stoppages scrubbed to 2 seconds and replays with the commercial breaks cut.

What changed from the plan, and what the simulator showed:

- **Drops aren't numbered in order.** Giving each Space the next faceoff means one missed press shifts every faceoff
  after it. `resolve` aligns the whole sequence of drops to the stretches at once (dynamic programming), picking the
  match with the lowest cost. Costs: a stretch played without a drop (2), a tag after a whistle with no drop to explain
  it (1.5), a refused drop (1.5), a stoppage under 4 seconds (1), a TV timeout followed by under 45 seconds (1.5), and
  an ordinary whistle followed by over 150 seconds (0.75; challenges, reviews and injuries are exempt). The TV timeout
  and long stoppage costs are what catch a shifted match in the middle of a game.
- **An uncertain match is flagged.** A backward pass works out the cost of every other faceoff each drop could be. When
  one is within 1.5 of the best, that stretch's tags are `estimated` with `uncertain-faceoff`, rather than `synced` and
  possibly wrong.
- **A tag up to a second before Space** belongs to the new stretch (the tag key was quicker than Space). So does a tag
  up to 2 seconds before a clock check, and tags earlier in the same stretch as a first clock check.
- **"Rewatch"** marks every tag made after a skip back until the stream passes where it was skipped from.

Results over 100 simulated sessions per slip type (4 real games, 25 seeds each, about 11,800 tags):

| Session | Tags synced | Synced but over a second off |
|---|---|---|
| Clean | 100% | 0 (worst 0.29 s) |
| 3 missed drops | 93.6% | 0 |
| 4 double presses | 99.7% | 0 |
| Pauses marked with Shift+P, 10 s rewinds | 100% | 0 |
| 10 stoppages scrubbed to 2 s | 99.0% | 0 |
| Commercial breaks cut, 2 missed drops | 94.5% | 0 |
| All of those at once | 95.1% | 0 |
| 2 unmarked pauses | 97.7% | 52, all inside the paused stretch |
| 2 missed drops in stretches with no tags | 95.2% | 30 |

Two limits remain, both because the data can't show them:

- **An unmarked pause** shifts the tags after it in its own stretch. The next drop repairs the clock, as planned.
- **A missed drop in a stretch with no tags** leaves no trace. A single one mid-game is matched right (239 of 240
  simulated), but two close together, or one in the last few stretches, can shift a stretch or two. The page's clock
  will show the wrong faceoff time against the score bug, and `K` repairs it.

## Phase 2: what was built

The page at `/tag/{gameId}` (lazy `TaggingModule`, like `trends`) and its picker at `/tag`: the games tagged in this
browser, the finished games of today and the two days before, and a field for any game ID. Unlisted.

- **`shared/utils/tag-grammar-utils.ts`**: the key grammar as a pure state machine. `handleKey` returns the new state
  (the pending tag, or a clock check being typed) and the actions for the page to apply (save, undo, nudge, drop,
  clock check, pause, skip); `tick` does the 4 second auto-save; `getValidKeys` lights the cheat sheet.
- **`shared/utils/possession-utils.ts`**: the team guess. It follows the puck from the stretch's faceoff (zone and
  winner) through the stretch's tags so far.
- **`shared/utils/tagging-clock-utils.ts`**: period lengths, the score bug's time remaining both ways (typed in a clock
  check, shown on the page), and the play-by-play up to the page's clock (the score, the situation code, the feed).
- **`shared/models/tagging/tagging-session.model.ts`**: the tag, the session, the index entry and the export file.
- **`tagging/tagging-session.service.ts`**: localStorage (`hokmob.tagging.{gameId}` and `hokmob.tagging.index`), saved
  300 ms after a change and on `pagehide`; the two-tab guard; the export and import.
- **`tagging/tagging.component`** with `sync-bar`, `tag-pad`, `tag-feed`, `cheat-sheet` and `tag-picker`. The page
  ticks every 100 ms: it works out the clock with `getClockState`, runs the auto-save, and resolves the whole session
  again after every change.

What changed from the plan, and what came up while building it:

- **The page shows time remaining everywhere**, as the score bug does (rounded up, so it ticks when the bug does),
  feed included, so the tagger compares like with like.
- **Clock check digits:** the last two are seconds and the ones before minutes (`1247` is 12:47, `45` is 0:45, which is
  what the score bug's last minute shows without its tenths). Five digits start with the period (`21247`). Without
  one, the period is the page's (the next faceoff's while stopped, the first before any sync). **Before any sync a
  check counts as during play** (a `clock` anchor), since the tagger presses Enter as the score bug ticks. Joining in
  a stoppage is the faceoff list.
- **Resume at faceoff arms the next Space:** picking a faceoff in the list stores nothing yet. The next Space stores a
  `drop` pinned to it with `faceoffEventId`. The list opens at the faceoff after where the tagger stopped.
- **A double Space isn't always the second press refused.** The sync engine keeps whichever press fits the stretches
  best, which can be the second (an early press, then the real drop). The page flashes either way.
- **Grammar details:** K, like an event key, saves the pending tag first. Space and the stream keys leave it pending.
  An event key or Space ends a clock check being typed, since play doesn't wait. A third digit starts a new number.
  Backspace with a pending tag and no digit left throws the pending tag away (it's the last tag). `[` and `]` move
  the pending tag while there is one, else the last saved. Held keys don't repeat, except Backspace. Tab never moves
  the focus.
- **A number with no team** is given the team when only one roster has that number.
- **Quick picks** are only the team's players tagged in the last minute, not the rest of the roster.
- **The feed can delete a tag**; editing one waits for the review view (phase 4). While the clock is stopped at a
  whistle, the next faceoff (at the same second) is left out of the feed, since it would tell who won it.
- **The page hides the site's header, footer and menu**, so the docked layout gets the whole window. A full window
  (900 px and wider) puts the feed in a second column. The compact layout is a media query, under 300 px high: the
  sync bar's hint line shows only while it flashes, and the feed keeps its newest two lines (tags or the NHL's events).
- **Not built yet:** the longer help dialog (`?` only switches the cheat sheet's sizes), the tablet layout and the
  pop-out window (phase 4), a tagger's reaction offset setting, and the likely skaters from the roster by position.
- **Export:** as planned, plus `gameType`, `gameDate` and each tag's `reasons`. `elapsed` is to a tenth of a second.
  `onIce` is `null` until the shift charts are joined (phase 4).
- **Two tabs:** the read-only tab shows the other tab's saves as they happen (the `storage` event), and takes over
  when the tab that has the game closes. Tabs are ordered by when they opened the game, to a fraction of a
  millisecond.
- **Reset** (not in the plan), in the header: starts the game over, deleting its tags, Space presses, clock checks,
  pauses and skips after a confirm. For practice runs while learning the keys.
- **Live and future games are refused** with a message until phase 3.

## Open questions

- **Where tagged games live in the repo:** `src/assets/tagging/` (public with the site, so the game page can show
  them) or `data/tagging/` (gitignored, for research only)?
- **The first event set:** entries, exits and retrievals, or also entry defenders and passes into shots from the
  start?
- **Lanes:** worth an extra click per entry?
- **Shift charts during a live game:** do they fill in as the game goes? To check during a game, which decides
  whether the on-ice quick picks can use them live.
