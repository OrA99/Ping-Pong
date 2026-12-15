# Ping Pong Score

A ping pong scoreboard for the phone in a single `index.html`. Pick two players, tap a half to score (or say "ping, point red"), and the leaderboard and history update.

## Database

Players, wins and history are stored in a Supabase database, shared by every phone. The project URL and publishable key are set near the end of `index.html` (`window.PP_SUPABASE`); the publishable key is meant to be public. The tables were created by running `supabase.sql` in the Supabase SQL Editor.

- Phones that use the same `PP_CLUB` value share the same data.
- The app keeps an offline copy, so it opens and scores without internet and sends the changes when back online.
- Free Supabase projects pause after about a week without use. If the app can't reach the database after a break, open the Supabase dashboard and restore the project.
- There are no logins: anyone with the app's link can add players and record games.

Open the page over https (for example GitHub Pages) so voice commands work.
