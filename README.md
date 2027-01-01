# Meetinghouse Cleaning

A shared cleaning checklist for a church meetinghouse. People open it on
their phone, enter a shared code once, pick an area, and check tasks off as they
go. Everyone sees who has what and what's left. There are no accounts.

It runs on Cloudflare Workers with a small D1 database, and has no runtime
dependencies.

- **Put it online:** see [DEPLOY.md](DEPLOY.md).
- **Change the checklist:** edit [`public/checklist.js`](public/checklist.js).
  Notes at the top explain each field. Reword freely, but keep the ids: the
  dates organizers see are stored against them.

## How it behaves

- **Three steps.** People give a name and pick what to clean, then see only their
  own work. When it's all checked off, the page suggests what to do next: the most
  important areas come first, and among those, ones where they can join someone.
- **Every week, and when we can.** Starred areas are the weekly goal, and the
  progress bar measures only those. The rest are suggested once every starred area
  has enough people, and take turns by which was finished longest ago.
- **By area or by job.** Tasks live in areas, grouped by where they are in the
  building. Tasks that share a tool, such as vacuuming, are also listed by job,
  where someone can sign on for one part of the building. It's the same task in
  both places, so checking it off once is enough.
- **Volunteer code.** One shared code lets people in, and a phone only needs it
  once. Without it, nobody can see names or change anything. The checklist itself
  isn't private: it's in this repository.
- **Organizer tools.** A second password opens a page for removing someone and
  undoing what they checked off, seeing when each task was last done, and starting
  the list over partway through a week. It stays open on that phone for an hour.
- **A new list every week.** At midnight after Saturday, names and checkmarks clear and
  the dates are saved. Nobody has to do anything. People can sign on any time that
  week, or clean on Friday evening, and it all counts toward Saturday. To change the
  day or time zone, edit `cleaningDay` and `timeZone` in `public/checklist.js`.
- **Last done.** Only organizers see dates. Volunteers' phones aren't sent them, just
  the order in which the "when we can" areas are due a turn.
- **Names.** Visible to anyone with the code, and deleted the first time anyone
  opens the site in a new week. Search engines are asked not to list the site.
- **Trust.** Anyone with the code can sign on to areas and check or uncheck tasks.
  That is deliberate, to keep it easy for volunteers.

## Security

- The code and password are Cloudflare secrets, never in this repository. Weak ones
  are refused.
- Wrong codes are limited to 40 per network in 15 minutes. Wrong passwords are limited
  to 10 per phone and 100 per network, so someone guessing on the building's Wi-Fi
  can't easily lock the organizer out. Phones already in aren't affected.
- Changes are limited per phone and per network, so a script can't quickly use up the
  free database allowance.
- Sign-in uses signed, HTTPS-only cookies that scripts can't read. The page loads
  nothing from other sites.
- Found a problem? Please report it privately, using **Security** > **Report a
  vulnerability** on GitHub, rather than in a public issue.

## Run it on your computer

Needs Node 22 or later.

```sh
npm install
cp .dev.vars.example .dev.vars   # local code and password
npm run dev                      # http://localhost:8787
npm test                         # runs the site against a throwaway database
```

## What's where

| Path | Purpose |
| --- | --- |
| `public/checklist.js` | The areas, tasks and tips |
| `public/` | The page, sent to browsers as is (there is no build step) |
| `public/suggest.js` | What gets suggested, and in what order |
| `src/worker.js` | The endpoints the page calls |
| `src/store.js` | The database tables and every query |
| `src/access.js` | The volunteer code, organizer password and guess limits |
| `wrangler.jsonc` | Cloudflare settings |

## License

[MIT](LICENSE). The fonts in `public/fonts` are under the SIL Open Font License;
their licenses sit beside them.
