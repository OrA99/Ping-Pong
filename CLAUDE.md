# Ping Pong Score

Scoreboard for iPhone in three files: `index.html` (markup and the database config), `app.css` and `app.js` (one IIFE). Plain HTML, CSS and JavaScript, no build step. Hosted on Vercel, which deploys every push to `main`. The only external code is supabase-js 2.119.2 (UMD build from cdn.jsdelivr.net, added as a script tag at start). `window.PP_SUPABASE` ({url, key}, publishable key) and `window.PP_CLUB` are set in the small script near the end of `index.html`.

## Screens
- **Court**: two halves (red top/left, charcoal bottom/right) with the name and flip-tile score, an orange ball beside the server's name, and match pips at the bottom (best of 3/5 only). Between them a bar: undo button, status pill (mic icon, main text and a muted sub text such as "Dana serves · 3 left", "Deuce", "Game point · Dana" in orange, "Match point"; an "Offline" badge when the network is down), and a menu button. In landscape the halves sit side by side and the bar is a center column.
- **Menu** (bottom sheet): New game, Stats & players, Settings, Umpire voice switch.
- **New game sheet** (opens at load, from the menu and from "Change players"): player chips per side (tap a chip on the other side to swap; "+ New player" adds and selects on that side), head-to-head card, first serve (red player / coin flip / black player; coin flip is the default), Match (single, best of 3, best of 5), Game to (11/21), Serve every (1/2/5), Start game. The options are local to the sheet until Start; Start saves them as the defaults and starts a new match. Closing it with × keeps the current game.
- **Game-over card** (650 ms after the winning point): match line ("Game 2 · Match tied 1–1"), "Dana wins" / "wins the match", score, head-to-head tiles that flip to the new count, primary button (Play again / Next game / Rematch), Change players, Undo point. Tapping a half while a game is over does the primary action.
- **Stats panel** (full screen) with tabs: Ranking (lifetime wins, then win rate; W–L and rate come from the game history), Versus (pick two players: big tiles, split bar, recent games), History (grouped by day), Players (add, rename inline, delete with a second tap "Sure?").
- **Settings panel**: Theme (Device / Dark / Light), umpire voice and language slider, voice commands switch with the command list, game defaults (game to, serve every, match, locked during a game or match), keep screen on, database status, Reset ranking and Clear history (second tap "Sure?").

## How it works
- Games go to 11 (or 21), win by 2. Serve switches every 5 points by default (1, 2 or 5); from deuce it switches every point. The first server of each next game alternates.
- Match mode: `M={w:[wins red, wins black],done}`; best of N needs (N+1)/2 games. Every finished game is saved and counts for the winner's wins. `hist` holds `{S,M}` snapshots, so undo works across a game end (removes that game's history entry and win, by id); it is cleared when the next game starts.
- Head to head = games the two players won against each other, counted from the saved games. Clearing history resets it; resetting the ranking does not.
- Players: names unique (case-insensitive), max 14 characters, at least two must remain, a player in the current game can't be deleted. History keeps the stored name if a player is deleted.
- Voice umpire (browser speech engine), English or Hebrew, server's score first, says game/match point and the match state. Hebrew numbers spelled out up to 25.
- Voice commands (English, SpeechRecognition): say "ping", then within 5 seconds "point red", "point black", "red serves" / "black serves" (only at 0-0, otherwise refused with a spoken note), "undo" or "new game" (after a game: the primary action; mid-game: restart the game at 0-0). "ping point red" in one breath works. Commands call the same functions as taps. No mic button: any tap starts listening (capture-phase click listener); it runs while a game is on and for 2 minutes after a win, stops when the page is hidden, restarts itself when recognition ends. Soft WebAudio beep on "ping"; the pill's mic icon turns orange after "ping"; the pill briefly shows "Heard: …" or "Didn't catch that". Speech heard while the umpire talks (plus 0.7s) is ignored. Soundalikes accepted (pink/bing, block/back, un do); interim results skip their last word and each result's words are consumed once. Untested on a real iPhone.

## Decisions to keep
- Clean, rounded UI from the mockups: tokens in `app.css` (`--p1` red, `--p2` charcoal, `--ball` orange, surfaces, radii 10/16/28, font ui-rounded / SF Pro Rounded). Dark tokens apply with Theme "Device" when the phone is dark (`prefers-color-scheme`), or always with `data-theme="dark"` on `<html>`; an inline script in `<head>` sets it before first paint, and `theme-color` follows `--bg`.
- Scores are flip-clock tiles: one rounded tile per digit, a shade darker than the side color, split by a thin line in that color, white digits; a change flips in about 0.3s; reduced motion just swaps (and turns off all animations). A hidden `.sr` span carries the value for screen readers. The same tiles are used small for head to head.
- Liquid-glass language slider with a calm bounce. Voice uses one plain utterance per call with the default system voice.
- Two-tap confirm for destructive actions (Reset, Clear, Delete).
- Data lives in Supabase: tables `players` (id, club, name, wins, t) and `games` (id, club, p1, p2, n1, n2, a, b, t), created by `supabase.sql` (open RLS for anon, `add_win(pid, d)` RPC, tables in `supabase_realtime`). Firebase was used before and replaced.
- Data flow (the data layer in `app.js`, kept as is through the redesign): `base` = last server copy (also the offline copy `ppcache`), `out` = queue of unsent changes (`ppout`), `DB` = `base` + `out`. Every change goes through `api` -> `act(op)`: queued, applied, `flush()` sends in order (network error: keep and retry every 5s and on `online`, shows the Offline badge; other error: drop, show message, reload). `fetchAll()` waits while changes are queued. Reloads on realtime events, every 20s while visible, and on return to the page.
- Without config the status says "Database not set up"; with no offline copy and no connection, "Can't reach the database", and scoring and adding players are blocked.
- Old on-phone data (`ppdb`, or `pprec`/`pplog`/`ppnames`) is uploaded once as one "bulk" change, merged by name. An empty club starts with Player 1 and Player 2.
- Per-phone preferences in localStorage: selected players (`ppsel`), umpire language (`pplang`), voice (`ppvoice`), and `ppset` {pts, every, wake, cmd, bo, theme}.
- The game or match in progress is not saved; only finished games are.
- Tested with Playwright against the real project using throwaway `__test_…` clubs (cleaned up after): setup, best-of-3 match, undo across a game end, stats tabs, theme, voice commands with a fake SpeechRecognition, portrait and landscape. Realtime can't be checked from the sandbox (no WebSockets through its proxy).

## Possible next steps
- Resume an unfinished game after a reload.
- Per-match history (group games of one match).
