# Ping Pong Score

Single-file scoreboard for iPhone, built as one `index.html`. Plain HTML, CSS and JavaScript, no build step. The only external code is the Firebase SDK (13.5.1), loaded from gstatic.com by dynamic `import()`. The app needs the Firebase database to work: until `window.PP_FIREBASE` is set it shows "Database not set up".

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
- Data lives only in the Firebase database (Firestore, `clubs/{PP_CLUB}/players` and `clubs/{PP_CLUB}/games`, anonymous Auth, rules in `firestore.rules`). Nothing is written to localStorage for players, wins or history; Firestore's persistent offline cache (IndexedDB) is kept on purpose so the app opens offline and queues writes. `DB` is only the in-memory copy filled by live listeners. All changes go through the `api` object, which updates `DB` at once and writes to Firestore (queued until connected). Wins use `increment()`.
- Without a config, or if Firebase can't be reached on first load, the status line and the players list say why ("Database not set up", "Can't reach the database (code)", "Connecting to the database…"), and scoring and adding players are blocked.
- Old on-phone data from earlier versions (`ppdb`, or `pprec`/`pplog`/`ppnames`) is uploaded once, after the server's data has loaded: players are merged by name (case-insensitive, wins added), games are copied with mapped ids, the phone's selected players are kept, and then those keys are deleted. An empty club with nothing to upload starts with Player 1 and Player 2.
- Per-phone preferences stay in localStorage by choice: selected players (`ppsel`), umpire language, voice on/off, points, serve interval, keep screen on, voice commands (`ppset`).
- The current game in progress is not saved; only finished games are.

## Possible next steps
- Match mode (best of 3, 5 or 7) with a match winner.
- Random first-serve coin flip.
- Host on GitHub Pages.
