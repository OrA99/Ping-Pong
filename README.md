# What’s the Score?

A ping pong scoreboard for the phone: `index.html`, `app.css` and `app.js`, no build step. Pick two players and the match length, tap a half to score (or say "ping, point red"), and the rankings, head-to-head records and history update. Single games or best of 3 or 5, light or dark theme.

## Database

Players, wins and history are stored in a Supabase database, shared by every phone. The project URL and publishable key are set near the end of `index.html` (`window.PP_SUPABASE`); the publishable key is meant to be public. The tables were created by running `supabase.sql` in the Supabase SQL Editor.

- Phones that use the same `PP_CLUB` value share the same data.
- The app keeps an offline copy, so it opens and scores without internet and sends the changes when back online.
- Free Supabase projects pause after about a week without use. If the app can't reach the database after a break, open the Supabase dashboard and restore the project.
- There are no logins: anyone with the app's link can add players and record games.

It is hosted on Vercel, which deploys every push to `main`. Voice commands need https, which Vercel provides.
