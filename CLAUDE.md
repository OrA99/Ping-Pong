# Ping Pong Score

Single-file scoreboard for iPhone, built as one `index.html` (the file is currently named `pingpong.html`). Plain HTML, CSS and JavaScript, no build step and no dependencies.

## How it works
- Tap a player's half to add a point. Games go to 11 (or 21), win by 2.
- Serve switches every 5 points by default (1, 2 or 5 in settings). From one point before the target on both sides (deuce), it switches every point.
- At 0-0 both players show a ball marker. Tap a ball to choose who serves first. After a game ends, tapping a score starts a new game at 0-0 without adding the point.
- Leaderboard of lifetime wins by player name, with undo (undoing a winning point removes the win and the history entry).
- Voice umpire using the browser speech engine, in English or Hebrew (flag slider), server's score first. Hebrew numbers are spelled out up to 25.
- Settings sheet (sliders icon): points per game, serve interval, keep screen on (Wake Lock), game history, restore defaults. Points and serve interval are locked during a game.
- Works in portrait and landscape. In landscape the controls and leaderboard sit in a center column.

## Decisions to keep
- Clean UI, red and charcoal paddle colors, orange ball marker, liquid-glass language slider with a calm bounce.
- Names stay centered; the ball marker sits to the left without shifting them.
- The leaderboard has a fixed height so resetting it never moves the layout. Reset and Clear need a second tap ("Sure?").
- Voice uses one plain utterance per call with the default system voice (a voice-picking version was tried and reverted).
- State is saved in localStorage: names, wins, history, language, voice, settings.

## Possible next steps
- Match mode (best of 3, 5 or 7) with a match winner.
- Random first-serve coin flip.
- Rename to `index.html` and host on GitHub Pages.
