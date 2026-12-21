# Sign-in setup (Supabase dashboard)

The database side (tables, security rules, functions) is in `hubs.sql` and already applied.
These settings live in the Supabase dashboard (project `ping-pong`) and can only be changed there.

## 1. Required: URLs (Authentication › URL Configuration)
- **Site URL**: `https://pingpong-nine-rho.vercel.app`
- **Redirect URLs**: add `https://pingpong-nine-rho.vercel.app/**`

## 2. Email sign-in works with Supabase's standard email (free plan)
Nothing to change. The standard email has a "Log In" (or "Confirm your mail") link. People copy that link
(press and hold › Copy Link) and tap **Paste link** in the app, which works in the Home Screen app on iPhone;
tapping the link instead signs them in in Safari. The app sends these emails through a second supabase-js
client with the implicit flow, so the link carries a plain token that `verifyOtp({token_hash, type})` accepts.

Optional, if template editing is ever available (Supabase asks for a paid plan or custom SMTP): put
`{{ .Token }}` in the Magic Link and Confirm signup templates; the same field in the app also takes a 6-digit code.

## 3. Needed before other people can sign in by email: your own email sender (SMTP)
Supabase's built-in sender only emails the project's team members (that's you), and only a few emails an hour for the whole project.
For everyone else, add a sender in Authentication › Emails › SMTP Settings, for example Resend
(free tier: 3,000 emails a month): create an account, verify a domain (or use their test domain),
make an API key, and enter host `smtp.resend.com`, port `465`, user `resend`, password = the API key.
Until then, friends can sign in with Google (step 4).

## 4. Optional: Google
1. Google Cloud Console › APIs & Services › Credentials › Create OAuth client ID › Web application.
2. Authorized redirect URI: `https://rckddekokaoxlxksnxus.supabase.co/auth/v1/callback`
3. Supabase › Authentication › Providers › Google: paste the Client ID and Client secret, enable.
4. In `app.js`, add `"google"` to `cfg.providers` (the button shows only then).

## 5. Optional: Apple (needs a paid Apple Developer account)
1. Apple Developer › Identifiers: an App ID with Sign in with Apple, and a Services ID
   (its return URL: `https://rckddekokaoxlxksnxus.supabase.co/auth/v1/callback`, domain `rckddekokaoxlxksnxus.supabase.co`).
2. Keys: a key with Sign in with Apple; download the .p8 file.
3. Supabase › Authentication › Providers › Apple: enter the Services ID, and generate the secret from the
   key (the dashboard has a tool). The secret expires after 6 months: renew it before then.
4. In `app.js`, add `"apple"` to `cfg.providers`.

## Notes
- Never put the `service_role` / secret key in the app or this repo. The app only uses the publishable key;
  the database's row level security decides what each signed-in person can see.
- Apple and Google sign-in leave the app for the provider's page. In the Home Screen app on iPhone the
  return may open in Safari instead; the email code always works in place.
