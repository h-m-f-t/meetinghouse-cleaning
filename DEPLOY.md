# Putting the site online

This assumes a Cloudflare account that already holds your domain, bought through
Cloudflare Registrar. Everything here fits in Cloudflare's free plan. Dashboard
labels move around from time to time, so look for the nearest match.

You'll need to choose two secrets. Use a few random words for each, and make them
different from each other and from anything else you use.

- **Volunteer code.** Everyone who cleans gets this, so make it easy to say and
  type, such as three short words. Capitals, spaces and hyphens don't matter. It
  needs at least 8 letters or digits, and can't be only digits.
- **Organizer password.** Only for people who run cleaning days. It needs at least
  12 characters, and can't contain the volunteer code.

The site refuses to run on secrets weaker than that, and says so.

## 1. Put the code on GitHub

Create an empty repository at <https://github.com/new>, with no README or
license. Then, in this folder:

```sh
git init -b main
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR-NAME/YOUR-REPO.git
git push -u origin main
```

## 2. Create the Worker

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), go to
   **Workers & Pages** > **Create application** > **GitHub**.
2. Connect GitHub, and give Cloudflare access to **only this repository**.
3. Select the repository. Set the name to `meetinghouse-cleaning`. It must match
   `name` in `wrangler.jsonc`, or the build fails.
4. Leave the build command empty and the deploy command as `npx wrangler deploy`.
5. **Save and Deploy**.

The first deploy also creates the database. There's no SQL to run: the site makes
its own tables the first time it's used. It has no address yet. That's step 4.

## 3. Add the two secrets

In the Worker, go to **Settings** > **Variables and Secrets** > **Add**. Choose the
type **Secret** for both, then **Deploy**:

| Name | Value |
| --- | --- |
| `VOLUNTEER_CODE` | your volunteer code |
| `ADMIN_PASSWORD` | your organizer password |

Until `VOLUNTEER_CODE` is set, nobody can get in.

## 4. Connect the domain

In the Worker, go to **Settings** > **Domains & Routes** > **Add** > **Custom
Domain**. Enter your domain, such as `example.org`, or a subdomain, such as
`cleaning.example.org`. Cloudflare adds the DNS record and certificate.

If it refuses, check **DNS** for an existing CNAME record on that name and remove it.

## 5. Always use HTTPS

Open your domain in the dashboard, then **SSL/TLS** > **Edge Certificates**, and
turn on **Always Use HTTPS**. The site already refuses codes and passwords sent
without encryption. This also covers the page itself.

## 6. Build only from `main`

In the Worker, go to **Settings** > **Build** > **Branch control** and uncheck
**Enable Preview Builds**. Then only code merged to `main` is ever built.

## 7. Limit floods (recommended)

The site limits how fast any phone or network can make changes, using the limits in
`wrangler.jsonc`. Strangers can't change anything without the code, but they could
still use up your free daily requests. The free plan includes one rate limiting rule.

1. Open your domain in the dashboard, then **Security** > **Security rules** >
   **Create rule** > **Rate limiting rules**.
2. Select **Edit expression** and paste:

   ```
   (starts_with(http.request.uri.path, "/api/"))
   ```

3. Set 200 requests per 10 seconds by IP, action **Block**, duration 10 seconds.

Don't set it much lower. Everyone on the building's Wi-Fi counts as one address,
and each open phone checks for news every few seconds.

## 8. Check it

- Open the site. It should ask for the volunteer code, refuse a wrong one, and
  accept the right one.
- On a second phone, pick an area and see it appear on the first within a few
  seconds.
- Open **Organizer tools** at the bottom of the page. Try a wrong password, which
  should fail, and then the right one. Start a new cleaning day.
- Type your address with `http://` in front. It should switch to `https://`.

## Sharing it with volunteers

Give people the address and the code, or make a QR code of this link, which fills
the code in for them:

```
https://YOUR-DOMAIN/#code=your-volunteer-code
```

Anyone who has that link has the code, so post it inside the building, not online.
Browsers never send the part after `#` to a server, so it stays out of logs.

## Later on

- **If a deploy fails over rate limits:** Cloudflare's docs don't say whether its rate
  limiting binding is included in the free plan. If a deploy is refused because of it,
  delete the `ratelimits` section from `wrangler.jsonc`. Everything else still works,
  but step 7 then matters more.
- **Updates:** push to `main` and Cloudflare redeploys. Names, checkmarks, dates and
  secrets are untouched.
- **New volunteer code:** edit the `VOLUNTEER_CODE` secret. Every phone is signed out
  and asked for the new one. Do this if the code gets around. Best between cleaning
  days: people who re-enter are treated as new phones, so they'd have to pick their
  areas again.
- **New organizer password:** edit the `ADMIN_PASSWORD` secret. Organizers are signed
  out straight away.
- **Someone is messing about:** in **Organizer tools**, remove them, which also undoes
  what they checked off. If they come back, change the volunteer code. If the list is
  beyond saving, start a new cleaning day with **Save today's dates** unticked.
- **Reset by mistake?** D1 keeps 7 days of history on the free plan. Find your
  database's name under **D1** in the dashboard (it starts with
  `meetinghouse-cleaning`) and the time just before the reset, then run:

  ```sh
  npx wrangler d1 time-travel restore DATABASE-NAME --timestamp=2026-12-27T15:00:00Z
  ```

  This rolls back the whole database, including anything done since.
- **Security reports:** in the repository's **Settings** > **Security**, turn on
  **Private vulnerability reporting** so people can tell you about problems privately.
- **Pull requests from strangers:** merging is what makes code live, so review before
  merging, and consider requiring a review and passing tests on `main`.
