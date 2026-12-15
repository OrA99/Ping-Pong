# Ping Pong Score

Single-file scoreboard for iPhone, built as one `index.html`. Plain HTML, CSS and JavaScript, no build step. The only external code is supabase-js 2.119.2 (UMD build from cdn.jsdelivr.net, added as a script tag at start). The app needs its Supabase database: `window.PP_SUPABASE` ({url, key}, publishable key) and `window.PP_CLUB` are set in the small script near the end of `index.html`.

## How it works
- Tap a player's half to add a point. Games go to 11 (or 21), win by 2.
- Serve switches every 5 points by default (1, 2 or 5 in settings). From one point before the target on both sides (deuce), it switches every point.
- At 0-0 both players show a ball marker. Tap a ball to choose who serves first. After a game ends, tapping a score starts a new game at 0-0 without adding the point.
- Players are chosen from a dropdown (`<select>`) on each half, not typed. Picking the player who is on the other side swaps them. The last option, "+ Add player…", opens settings with the new-player field focused and puts the new player on that side. The dropdowns are locked during a game; changing players after a game ends starts a new game.
- Player management in the settings sheet: add, rename (edit the name inline) and delete (second tap "Sure?"). Names are unique (case-insensitive), max 14 characters. At least two players must remain, and a player in the current game can't be deleted. History keeps the name stored at game time if the player is later deleted.
- The tally in the middle strip is head-to-head: games the two current players have won against each other (either side), counted from the saved games, so it changes with every player switch, win and undo. Clearing history resets it; resetting the leaderboard does not. It uses small flip tiles in each player's color (1px split line).
- Leaderboard of lifetime wins by player, with undo (undoing a winning point removes the win and that game's history entry, by id).
- Voice umpire using the browser speech engine, in English or Hebrew (flag slider), server's score first. Hebrew numbers are spelled out up to 25.
- Voice commands (English, browser SpeechRecognition): say "ping", then within 5 seconds "point red", "point black", "red serves" / "black serves" (only at 0-0, otherwise refused with a spoken note), "undo" or "new game". "ping point red" in one breath also works. Red is the top/left half, black the bottom/right. Commands call the same functions as taps (`point`, `pickServer`, `undo`, `next`). There is no mic button: any tap starts listening (phones need a user gesture; a capture-phase click listener), and it runs while a game is on and for 2 minutes after a win, stops when the page is hidden, and restarts itself when recognition ends. A soft WebAudio beep plays on "ping"; a small mic icon before the status line is dim while listening and orange after "ping"; the status line briefly shows "Heard: …" or "Didn't catch that". Speech heard while the umpire is talking (plus 0.7s) is ignored. Matching accepts soundalikes (pink/bing for ping, block/back for black, un do for undo); interim results skip their last word and each result's words are consumed once, so nothing runs twice. Toggle in settings ("Voice commands", on by default, saved in `ppset.cmd`). Untested on a real iPhone: Safari may not allow the automatic restart without a tap.
- Settings sheet (sliders icon): points per game, serve interval, keep screen on (Wake Lock), game history, restore defaults. Points and serve interval are locked during a game.
- Works in portrait and landscape. In landscape the controls and leaderboard sit in a center column.

## Decisions to keep
- Clean UI, red and charcoal paddle colors, orange ball marker, liquid-glass language slider with a calm bounce.
- Names stay centered; the ball marker sits to the left without shifting them.
- Scores are flip-clock tiles: one rounded tile per digit, a shade darker than the player's color (black overlay on `--c`, top half lighter than bottom), split across the middle by a thin line in the player's color, with white digits. A change flips the tile in about 0.3s (old top folds down, new bottom folds in); with reduced motion it just swaps. A visually hidden `.sr` span carries the score for screen readers.
- The leaderboard has a fixed height so resetting it never moves the layout. Reset and Clear need a second tap ("Sure?").
- Voice uses one plain utterance per call with the default system voice (a voice-picking version was tried and reverted).
- Data lives in Supabase: tables `players` (id, club, name, wins, t) and `games` (id, club, p1, p2, n1, n2, a, b, t), every row tagged with the club, created by `supabase.sql` (open RLS policies for anon, no logins; `add_win(pid, d)` RPC changes wins atomically; tables in the `supabase_realtime` publication). Firebase was used before and was replaced because it needed setup the user didn't want.
- Data flow: `base` is the last copy loaded from the server (also kept on the phone as the offline copy, `ppcache`, chosen by the user); `out` is the queue of changes not yet sent (`ppout`). `DB` = `base` with `out` applied; it is what the app shows. Every change goes through `api` -> `act(op)`: queued, applied to `DB`, then `flush()` sends the queue in order (network error: keep it and retry every 5s and on `online`; other error: drop it, show the message, reload). `fetchAll()` reloads both tables, but waits while changes are queued so nothing is counted twice. Reloads happen on realtime events (debounced), every 20s while visible, and on returning to the page, because live updates can drop.
- Without config the status says "Database not set up"; with no offline copy and no connection it says "Can't reach the database", and scoring and adding players are blocked. With an offline copy the app works and says "Offline…".
- Old on-phone data from earlier versions (`ppdb`, or `pprec`/`pplog`/`ppnames`) is uploaded once after the first server load, as one queued "bulk" change: players merged by name (case-insensitive, wins added via `add_win`), games copied with mapped ids, the phone's selected players kept; those keys are deleted only after the upload succeeds. An empty club with nothing to upload starts with Player 1 and Player 2.
- Tested against the real project (with throwaway `__test_…` clubs, cleaned up after): upload of old data, two phones, wins, undo, add/rename/delete players, offline win queued across a reload and sent when back online. Realtime could not be checked from the sandbox (its proxy carries no WebSockets).
- Per-phone preferences stay in localStorage by choice: selected players (`ppsel`), umpire language, voice on/off, points, serve interval, keep screen on, voice commands (`ppset`).
- The current game in progress is not saved; only finished games are.

## Possible next steps
- Match mode (best of 3, 5 or 7) with a match winner.
- Random first-serve coin flip.
- Host on GitHub Pages (needed for https: voice commands).
