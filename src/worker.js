import { AREAS, JOBS, SECTIONS, allItems, jobPlace, jobTasks } from "../public/checklist.js";
import {
  checkGuess, codeProblem, deviceFrom, isOrganizer, isPlainHttp, networkFrom, organizerCookie, passwordProblem, plainCode,
  signOutCookie, volunteerCookie,
} from "./access.js";
import { BadRequest, checkRound, cleanName, json, readBody } from "./http.js";
import { currentVersion, keepToThisWeek, readOrganizer, readState, removePeople, setCheck, setCrew, signingKey, startOver } from "./store.js";

const ITEMS = new Set(AREAS.flatMap(allItems).map(([id]) => id));
const PLACES = new Set([
  ...AREAS.map((a) => a.id),
  ...JOBS.flatMap((j) => SECTIONS.filter((s) => jobTasks(j.id, s.id).length).map((s) => jobPlace(j.id, s.id))),
]);

// A phone that was looking at last week's list gets this week's back instead.
const answer = ({ ok, state, full }) =>
  full ? json({ error: "place_full", state }, 409) : json(ok ? state : { error: "new_list", state }, ok ? 200 : 409);
const refuse = (result, wrong) =>
  result === "locked" ? json({ error: "locked" }, 429, { "Retry-After": "900" }) : json({ error: wrong }, 401);

// Each route says who may use it: "anyone", a "volunteer" with the code, or an
// "organizer" with the password as well.
const ROUTES = {
  // {code}
  "POST /api/join": { for: "anyone", run: async ({ request, env, url, key, now }) => {
    const { code } = await readBody(request);
    const result = await checkGuess(env.DB, key,
      { kind: "code", given: plainCode(code), secret: plainCode(env.VOLUNTEER_CODE), request, now });
    if (result !== "ok") return refuse(result, "wrong_code");
    return json({ joined: true }, 200, { "Set-Cookie": await volunteerCookie(key, env.VOLUNTEER_CODE, url) });
  } },

  // ?version=N answers {unchanged: true} when nothing is new.
  "GET /api/state": { for: "volunteer", run: async ({ env, url, device }) => {
    const known = Number(url.searchParams.get("version"));
    if (known && known === (await currentVersion(env.DB))) return json({ unchanged: true });
    return json(await readState(env.DB, device));
  } },

  // {round, item, done, name}
  "POST /api/check": { for: "volunteer", run: async ({ request, env, device, now }) => {
    const body = checkRound(await readBody(request));
    if (!ITEMS.has(body.item)) throw new BadRequest("bad_item");
    if (typeof body.done !== "boolean") throw new BadRequest("bad_done");
    const name = body.done ? cleanName(body.name) : null;
    return answer(await setCheck(env.DB, { round: body.round, device, item: body.item, done: body.done, name, now }));
  } },

  // {round, place, on, name}. A place is an area, or a job in one section.
  "POST /api/crew": { for: "volunteer", run: async ({ request, env, device, now }) => {
    const body = checkRound(await readBody(request));
    if (!PLACES.has(body.place)) throw new BadRequest("bad_place");
    if (typeof body.on !== "boolean") throw new BadRequest("bad_on");
    const name = body.on ? cleanName(body.name) : null;
    return answer(await setCrew(env.DB, { round: body.round, device, place: body.place, on: body.on, name, now }));
  } },

  // {password}
  "POST /api/organizer": { for: "volunteer", run: async ({ request, env, url, key, device, now }) => {
    const { password } = await readBody(request);
    const problem = passwordProblem(env.ADMIN_PASSWORD, env.VOLUNTEER_CODE);
    if (problem) return json({ error: problem }, 503);
    const given = typeof password === "string" ? password : "";
    const result = await checkGuess(env.DB, key, { kind: "password", given, secret: env.ADMIN_PASSWORD, request, device, now });
    if (result !== "ok") return refuse(result, "wrong_password");
    return json(await readOrganizer(env.DB), 200, { "Set-Cookie": await organizerCookie(key, env.ADMIN_PASSWORD, device, url, now) });
  } },

  "GET /api/organizer": { for: "organizer", run: async ({ env }) => json(await readOrganizer(env.DB)) },

  "POST /api/organizer-out": { for: "volunteer", run: async ({ url }) => json({ out: true }, 200, { "Set-Cookie": signOutCookie(url) }) },

  // {round, people: [id]}
  "POST /api/remove": { for: "organizer", run: async ({ request, env, device }) => {
    const body = checkRound(await readBody(request, 16384));
    if (!Array.isArray(body.people) || !body.people.every((id) => typeof id === "string")) throw new BadRequest("bad_people");
    return answer(await removePeople(env.DB, { round: body.round, device, people: body.people }));
  } },

  // {round, keepDates}
  "POST /api/start-over": { for: "organizer", run: async ({ request, env, device, now }) => {
    const body = checkRound(await readBody(request));
    if (typeof body.keepDates !== "boolean") throw new BadRequest("bad_keep_dates");
    return answer(await startOver(env.DB, { round: body.round, device, keepDates: body.keepDates, now }));
  } },
};

// Limits from wrangler.jsonc. They're approximate, and there to stop a script from
// using up the day's free database allowance, not to be exact.
const over = async (limiter, key) => !!limiter && !(await limiter.limit({ key })).success;

async function tooFast(request, env, name, device) {
  if (request.method !== "POST") return false;
  if (name === "POST /api/join") return over(env.JOINS_PER_NETWORK, networkFrom(request));
  return (await over(env.CHANGES_PER_PHONE, device)) || (await over(env.CHANGES_PER_NETWORK, networkFrom(request)));
}

async function handle(request, env) {
  const url = new URL(request.url);
  const name = `${request.method} ${url.pathname}`;
  const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : null;
  if (!route) return json({ error: "not_found" }, 404);

  // Never take a code, a password or a cookie over a connection others can read.
  if (isPlainHttp(url)) return json({ error: "https_only" }, 403);

  if (request.method === "POST") {
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return json({ error: "wrong_origin" }, 403);
    if (!(request.headers.get("Content-Type") ?? "").startsWith("application/json")) return json({ error: "bad_type" }, 415);
  }

  if (!env.DB) return json({ error: "no_database" }, 503);
  // With no code set up, or a weak one, nobody gets in. It never falls open.
  const problem = codeProblem(env.VOLUNTEER_CODE);
  if (problem) return json({ error: problem }, 503);

  const now = Date.now();
  const key = await signingKey(env.DB);
  const device = await deviceFrom(request, key, env.VOLUNTEER_CODE);
  if (route.for !== "anyone" && !device) return json({ error: "need_code" }, 401);
  if (route.for === "organizer" && (passwordProblem(env.ADMIN_PASSWORD, env.VOLUNTEER_CODE)
    || !(await isOrganizer(request, key, env.ADMIN_PASSWORD, device, now)))) return json({ error: "need_password" }, 401);
  if (await tooFast(request, env, name, device)) return json({ error: "slow_down" }, 429, { "Retry-After": "10" });
  if (device) await keepToThisWeek(env.DB, now);
  return route.run({ request, env, url, key, device, now });
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (e) {
      if (e instanceof BadRequest) return json({ error: e.code }, e.status);
      console.error(e);
      return json({ error: "server" }, 500);
    }
  },
};
