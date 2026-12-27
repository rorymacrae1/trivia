# Keeping bots out: set-up and what to do

Why it works this way: [ADR-0024](adr/0024-bot-protection.md). The first two protections are **off until you do the steps below**. League review is always on.

Never put any of these secrets in the repo or in a chat.

## 1. Only let the site call the API (about 5 minutes)

The order matters. If Render gets the secret first, the site stops working until Vercel has it too.

1. Make a secret: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`
2. **Vercel** → the staging project → Settings → Environment Variables: add `ORIGIN_SECRET`. Then redeploy.
3. Check that the site still works, including signing in with Google.
4. **Render** → `trivia-api-staging` → Environment: add `ORIGIN_SECRET` with the same value. Saving redeploys.

**Check it works:** play a round on the site. Then open `https://trivia-api-staging-ru5l.onrender.com/api/v1/features`. It should say "Use the website".

If the site breaks, remove `ORIGIN_SECRET` from Render. To change the secret, remove it from Render, change it in Vercel and redeploy, then add the new one to Render.

## 2. Turn on the bot check (about 5 minutes)

1. Make a free account at [dash.cloudflare.com](https://dash.cloudflare.com). The site doesn't have to move there.
2. **Turnstile** → Add widget. Hostname `trivia-staging-one.vercel.app`, mode **Managed**. Add the real domain at launch.
3. **Render** → `trivia-api-staging` → Environment: add `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` together. Saving redeploys.

**Check it works:** open the site in a private window and start a round. It should start as usual. The first `rounds` request in the browser's network tab is refused with 403 and the next one succeeds.

To turn it off, remove both values from Render.

The alert **"The bot check is not working"** means players are being let in unchecked. The log line `bot check unavailable` says why: `invalid-input-secret` is a wrong key, `TimeoutError` or `TypeError` means Cloudflare didn't answer.

## 3. Review held league scores

**"League scores are waiting for review"** arrives after a season (a calendar month) is settled. In Render, open the service's **Shell**:

```sh
node dist/bin/league-review.mjs                              # who is held, and why
node dist/bin/league-review.mjs clear <player code> <season>   # the score counts
node dist/bin/league-review.mjs uphold <player code> <season>  # it doesn't
```

Locally it is `npm run leagues:review`, with the same words after `--`.

- **Answered faster than a person could** is strong evidence. Very short answers and a bad connection are the honest explanations.
- **Near-perfect day** and **twice their usual average** are weak on their own. Clear them unless there is something else.

If you aren't sure, clear it. Resolve the issue in Sentry afterwards, or you won't hear about the next one.
