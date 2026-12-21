# Sign-in setup (Supabase dashboard)

The database side (tables, security rules, functions) is in `hubs.sql` and already applied.
These settings live in the Supabase dashboard (project `ping-pong`) and can only be changed there.

## 1. Required: URLs (Authentication › URL Configuration)
- **Site URL**: `https://pingpong-nine-rho.vercel.app`
- **Redirect URLs**: add `https://pingpong-nine-rho.vercel.app/**`

## 2. Required: the email code (Authentication › Emails › Templates)
The app signs in with a 6-digit code typed into the app (a link would open Safari instead of the
Home Screen app). Put the code in both the **Magic Link** and the **Confirm signup** templates
(new people get "Confirm signup" the first time). Subject: `Your What’s the Score? code`. Body:

```html
<h2>Your sign-in code</h2>
<p>Enter this code in What’s the Score?:</p>
<p style="font-size:30px;font-weight:700;letter-spacing:6px">{{ .Token }}</p>
<p>It works once and expires soon. If you didn’t ask for it, ignore this email: nobody can sign in without the code.</p>
```
No link in the email: nothing to click means nothing to phish.

Recommended in Authentication › Providers › Email: Email OTP Expiration `600` (10 minutes), OTP length 6.

## 3. Needed before other people can use email codes: your own email sender (SMTP)
Supabase's built-in sender only emails the project's team members (that's you), a few per hour.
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
