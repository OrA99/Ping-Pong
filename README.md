# Ping Pong Score

A ping pong scoreboard for the phone in a single `index.html`. Pick two players, tap a half to score, and the leaderboard and history update.

## Cloud sync (optional)

Without setup, all data stays on the device. To share players, wins and history between phones:

1. Create a project at https://console.firebase.google.com.
2. **Authentication** → Get started → Sign-in method → enable **Anonymous**.
3. **Firestore Database** → Create database.
4. Firestore → **Rules** → paste the contents of `firestore.rules` → Publish.
5. Project settings → Your apps → add a **Web** app → copy the `firebaseConfig` object.
6. In `index.html`, set `window.PP_FIREBASE = { ...that config... };`

Every device that uses the same `PP_CLUB` value shares the same data. Open the page over https (for example GitHub Pages), not as a local file.
