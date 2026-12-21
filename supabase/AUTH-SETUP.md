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

## 4. Google (free)
The Google button appears in the app by itself once Google is turned on in Supabase (the app reads
`/auth/v1/settings`); no code change. With Google or Apple on, email moves behind "Use email instead".
1. https://console.cloud.google.com › create a project (any name, e.g. "Whats the Score").
2. Menu › Google Auth Platform › Get started: app name "What's the Score?", your email as support and
   contact email, Audience **External**, finish.
3. Google Auth Platform › Audience › **Publish app** (otherwise only listed test users can sign in;
   the app asks only for name and email, which needs no Google review).
4. Google Auth Platform › Clients › Create client › Web application.
   - Authorized JavaScript origins: `https://pingpong-nine-rho.vercel.app`
   - Authorized redirect URIs: `https://rckddekokaoxlxksnxus.supabase.co/auth/v1/callback`
   - Create, then copy the Client ID and the Client secret.
5. Supabase › Authentication › Sign In / Providers › Google: turn it on, paste the Client ID (into
   "Client IDs") and the Client secret, Save.

## 5. Apple (needs the paid Apple Developer Program, $99 a year)
1. Apple Developer › Identifiers: an App ID with Sign in with Apple, and a Services ID
   (its return URL: `https://rckddekokaoxlxksnxus.supabase.co/auth/v1/callback`, domain `rckddekokaoxlxksnxus.supabase.co`).
2. Keys: a key with Sign in with Apple; download the .p8 file.
3. Supabase › Authentication › Providers › Apple: enter the Services ID, and generate the secret from the
   key (the dashboard has a tool). The secret expires after 6 months: renew it before then.
   The Apple button then appears by itself.

## Notes
- Never put the `service_role` / secret key in the app or this repo. The app only uses the publishable key;
  the database's row level security decides what each signed-in person can see.
- Apple and Google sign-in leave the app for the provider's page and come back to it. Not yet tried in
  the Home Screen app on a real iPhone; email stays available behind "Use email instead".
