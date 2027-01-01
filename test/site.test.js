// Runs the real site locally (wrangler + a throwaway D1 database) and talks to it over HTTP.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { AREAS, JOBS, SECTIONS, SITE, allItems, jobTasks } from "../public/checklist.js";
import { cleaningDate } from "../src/week.js";
import { codeProblem, isPlainHttp, networkOf, passwordProblem, plainCode, volunteerCookie } from "../src/access.js";

const PORT = 8799, ORIGIN = `http://127.0.0.1:${PORT}`;
const PASSWORD = "correct horse battery";
const CODE = "Bread and Salt";
const root = new URL("..", import.meta.url).pathname;
let A, B; // two phones' cookies
let ORGANIZER; // phone A, with the organizer cookie too
const sites = [];

// Starts the site from the real wrangler.jsonc. `limit` raises the speed limits, so
// that tests can go faster than any person would. `dir` starts one again with the same data.
async function start(port, { code = CODE, password = PASSWORD, limit, dir = mkdtempSync(join(tmpdir(), "cleaning-")) } = {}) {
  const config = JSON.parse(readFileSync(join(root, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, ""));
  config.main = join(root, config.main);
  config.assets.directory = join(root, config.assets.directory);
  if (limit) for (const r of config.ratelimits) r.simple.limit = limit;
  writeFileSync(join(dir, "wrangler.json"), JSON.stringify(config));
  writeFileSync(join(dir, "secrets"), `VOLUNTEER_CODE="${code}"\nADMIN_PASSWORD="${password}"\n`);
  const proc = spawn("npx", ["wrangler", "dev", "--config", join(dir, "wrangler.json"), "--port", port, "--inspector-port", port + 100,
    "--ip", "127.0.0.1", "--persist-to", join(dir, "data"), "--env-file", join(dir, "secrets")],
  { cwd: root, detached: true, stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" } });
  sites.push({ proc, dir });
  for (let i = 0; i < 120; i++) {
    try { if ([401, 503].includes((await fetch(`http://127.0.0.1:${port}/api/state`)).status)) return `http://127.0.0.1:${port}`; } catch { /* still starting */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("the local site did not start");
}

before(async () => {
  await start(PORT, { limit: 100000 });
  A = await joinAs(CODE);
  B = await joinAs(CODE);
  ORGANIZER = await organize(A);
}, { timeout: 70000 });
after(() => {
  for (const { proc, dir } of sites) {
    try { process.kill(-proc.pid); } catch { /* already gone */ }
    rmSync(dir, { recursive: true, force: true });
  }
});

async function joinAs(code, origin = ORIGIN) {
  const res = await fetch(`${origin}/api/join`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }),
  });
  return res.headers.get("Set-Cookie")?.split(";")[0] ?? res.status;
}

async function organize(device, password = PASSWORD, origin = ORIGIN) {
  const res = await fetch(`${origin}/api/organizer`, {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: device }, body: JSON.stringify({ password }),
  });
  const cookie = res.headers.get("Set-Cookie")?.split(";")[0];
  return cookie ? `${device}; ${cookie}` : res.status;
}

async function call(path, body, { device = A, headers = {}, origin = ORIGIN } = {}) {
  const res = await fetch(`${origin}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Cookie: device, ...(body && { "Content-Type": "application/json" }), ...headers },
    body: body && (typeof body === "string" ? body : JSON.stringify(body)),
  });
  return { status: res.status, data: await res.json() };
}
const state = async (device) => (await call("state", null, { device })).data;
const reset = async (keepDates = true) => call("start-over", { round: (await state()).round, keepDates }, { device: ORGANIZER });
const tools = async () => (await call("organizer", null, { device: ORGANIZER })).data;

test("checklist ids are unique and well formed", () => {
  const ids = AREAS.flatMap((a) => [a.id, ...allItems(a).map(([id]) => id)]);
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/);
  assert.equal(new Set(AREAS.map((a) => a.id)).size, AREAS.length);
  for (const a of AREAS) assert.ok(SECTIONS.some((s) => s.id === a.section), `${a.id} needs a section, or it will not appear`);
  const items = AREAS.flatMap(allItems).map(([id]) => id);
  assert.equal(new Set(items).size, items.length);
});

test("jobs are spelled right and appear in full under By job", () => {
  const tagged = AREAS.flatMap(allItems).filter(([, , job]) => job);
  for (const [id, , job] of tagged) assert.ok(JOBS.some((j) => j.id === job), `${id} has an unknown job`);
  const listed = JOBS.flatMap((j) => SECTIONS.flatMap((s) => jobTasks(j.id, s.id)));
  assert.equal(listed.length, tagged.length);
});

test("a job is claimed for one section, separately from its areas", async () => {
  const { round } = await state();
  assert.equal((await call("crew", { round, place: "vacuum/main-hall", on: true, name: "Jo" })).status, 200);
  const { crew } = await state(B);
  assert.deepEqual(crew["vacuum/main-hall"], [{ name: "Jo", mine: false }]);
  assert.equal(crew["vacuum/side-hall"], undefined);
  assert.equal(crew["main-classrooms"], undefined);
  for (const place of ["vacuum", "vacuum/attic", "vacuum/whole-building", "nope/main-hall"]) {
    assert.equal((await call("crew", { round, place, on: true, name: "Jo" })).status, 400, place);
  }
  await reset();
  assert.deepEqual((await state()).crew, {});
});

test("nothing works without the volunteer code, not even reading names", async () => {
  const forged = A.replace(/.$/, (c) => (c === "0" ? "1" : "0"));
  const swapped = A.split(".")[0] + "." + B.split(".")[1];
  for (const device of ["", "volunteer=", "volunteer=x.y", forged, swapped]) {
    assert.deepEqual(await call("state", null, { device }), { status: 401, data: { error: "need_code" } });
    for (const path of ["check", "crew", "start-over", "remove", "organizer", "organizer-out"]) {
      assert.equal((await call(path, { round: 1, password: PASSWORD, keepDates: true, people: [], item: "gym-sweep", place: "gym", done: true, on: true, name: "X" }, { device })).status, 401);
    }
  }
});

test("a cookie made from the code alone is refused, so guesses can't skip the limit", async () => {
  const device = "aaaaaaaa-1111-4111-8111-111111111111";
  for (const key of [CODE, plainCode(CODE)]) {
    const mac = createHmac("sha256", key).update(`cookie:${plainCode(CODE)}:${device}`).digest("hex");
    assert.equal((await call("state", null, { device: `volunteer=${device}.${mac}` })).status, 401);
  }
});

test("the code forgives capitals, spaces and hyphens, and nothing else", async () => {
  for (const code of ["bread-and-salt", " BREAD AND  SALT ", "breadandsalt"]) assert.match(String(await joinAs(code)), /^volunteer=/, code);
  for (const code of ["bread and", "", null, ["bread and salt"], "bread and salt 1"]) assert.equal(await joinAs(code), 401);
  const res = await fetch(`${ORIGIN}/api/join`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: CODE }) });
  assert.match(res.headers.get("Set-Cookie"), /HttpOnly; SameSite=Strict/);
});

test("the page is served with its security headers, and only /api/ is an api", async () => {
  const page = await fetch(ORIGIN + "/");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("Content-Security-Policy"), /default-src 'none'/);
  assert.equal((await fetch(ORIGIN + "/wp-login.php")).status, 404);
  assert.equal((await call("nope")).status, 404);
  for (const secret of ["/wrangler.jsonc", "/src/worker.js", "/.dev.vars"]) assert.equal((await fetch(ORIGIN + secret)).status, 404);
});

test("two phones share crew and checks, and device ids are not exposed", async () => {
  const { round } = await state();
  await call("crew", { round, place: "kitchen", on: true, name: "Jo" });
  await call("crew", { round, place: "kitchen", on: true, name: "Sam" }, { device: B });
  await call("check", { round, item: "kitchen-sweep", done: true, name: "Jo" });
  const seen = await state(B);
  assert.deepEqual(seen.crew.kitchen, [{ name: "Jo", mine: false }, { name: "Sam", mine: true }]);
  assert.equal(seen.checks["kitchen-sweep"].by, "Jo");
  assert.ok(!JSON.stringify(seen).includes(A.match(/=([^.]+)/)[1]));
  await call("crew", { round, place: "kitchen", on: false }, { device: B });
  assert.deepEqual((await state()).crew.kitchen, [{ name: "Jo", mine: true }], "leaving only removes yourself");
});

test("polling is cheap until something changes", async () => {
  const { version, round } = await state();
  assert.deepEqual((await call("state?version=" + version)).data, { unchanged: true });
  await call("check", { round, item: "gym-sweep", done: true, name: "Jo" });
  assert.ok((await call("state?version=" + version)).data.version > version);
});

test("simultaneous checks all land, and the first person keeps the credit", async () => {
  await reset();
  const { round } = await state();
  const items = AREAS.flatMap(allItems).map(([id]) => id);
  await Promise.all(items.map((item, i) => call("check", { round, item, done: true, name: "P" + i })));
  await call("check", { round, item: items[0], done: true, name: "Late" });
  const s = await state();
  assert.equal(Object.keys(s.checks).length, items.length);
  assert.equal(s.checks[items[0]].by, "P0");
});

test("organizer tools need the password, on that phone, within the hour", async () => {
  await reset();
  const { round } = await state();
  await call("check", { round, item: "gym-sweep", done: true, name: "Jo" });
  const [, mac] = ORGANIZER.match(/organizer=\d+\.(\w+)/);
  const until = Date.now() + 9e6;
  for (const device of [A, `${B}; ${ORGANIZER.split("; ")[1]}`, `${A}; organizer=${until}.${mac}`, `${A}; organizer=`]) {
    assert.deepEqual(await call("organizer", null, { device }), { status: 401, data: { error: "need_password" } });
    assert.equal((await call("start-over", { round, keepDates: true }, { device })).status, 401);
    assert.equal((await call("remove", { round, people: [] }, { device })).status, 401);
  }
  for (const password of ["", "wrong", null, 5, { a: 1 }, PASSWORD + " "]) assert.equal(await organize(B, password), 401);
  assert.ok((await state()).checks["gym-sweep"]);
  assert.equal((await reset()).status, 200);
});

test("volunteers are told an order, never a date; organizers see the dates", async () => {
  await reset();
  let { round } = await state();
  const started = Date.now();
  for (const [item] of AREAS.find((a) => a.id === "kitchen").items) await call("check", { round, item, done: true, name: "Priscilla" });
  await call("check", { round, item: "gym-sweep", done: true, name: "Priscilla" });
  await call("crew", { round, place: "gym", on: true, name: "Priscilla" });
  const first = (await tools()).lastDone["item:gym-sweep"];
  assert.ok(first >= started);
  assert.deepEqual((await state()).checks["gym-sweep"], { by: "Priscilla" });
  await reset();

  const s = await state();
  assert.deepEqual(Object.keys(s).sort(), ["checks", "crew", "date", "round", "turns", "version"]);
  assert.ok(Object.values(s.turns).every((n) => n < 1000));
  assert.ok("kitchen" in s.turns);
  let o = await tools();
  assert.ok(!JSON.stringify([s, o]).includes("Priscilla"), "names go with the list");
  assert.equal(o.lastDone["item:gym-sweep"], first);
  assert.ok(o.lastDone["area:kitchen"] >= started);

  await reset(); // a day when nobody did it must not erase the date
  ({ round } = await state());
  await call("check", { round, item: "gym-sweep", done: true, name: "Jo" });
  await call("check", { round, item: "gym-sweep", done: false });
  await reset();
  assert.equal((await tools()).lastDone["item:gym-sweep"], first);
});

test("starting over can throw away the dates", async () => {
  const before = (await tools()).lastDone;
  const { round } = await state();
  for (const [item] of AREAS.flatMap(allItems)) await call("check", { round, item, done: true, name: "Troll" }, { device: B });
  assert.equal((await reset(false)).status, 200);
  assert.deepEqual((await tools()).lastDone, before);
  assert.deepEqual((await state()).checks, {});
});

test("an organizer can remove people along with what they checked off", async () => {
  await reset();
  const { round } = await state();
  await call("crew", { round, place: "chapel", on: true, name: "Rude" }, { device: B });
  await call("crew", { round, place: "vacuum/gym-offices", on: true, name: "Rude" }, { device: B });
  await call("check", { round, item: "gym-sweep", done: true, name: "Rude" }, { device: B });
  await call("crew", { round, place: "chapel", on: true, name: "Jo" });
  await call("check", { round, item: "chapel-pews", done: true, name: "Jo" });
  const { people } = await tools();
  const rude = people.find((p) => p.name === "Rude");
  assert.deepEqual([rude.places, rude.checks], [["chapel", "vacuum/gym-offices"], 1]);
  assert.equal((await call("remove", { round, people: [rude.id] }, { device: ORGANIZER })).status, 200);
  const s = await state();
  assert.deepEqual(s.crew, { chapel: [{ name: "Jo", mine: true }] });
  assert.deepEqual(s.checks, { "chapel-pews": { by: "Jo" } });
  assert.equal((await call("remove", { round, people: "all" }, { device: ORGANIZER })).status, 400);
});

test("a full area says so", async () => {
  await reset();
  const { round } = await state();
  for (let i = 0; i < 12; i++) await call("crew", { round, place: "gym", on: true, name: "P" + i }, { device: await joinAs(CODE) });
  const late = await call("crew", { round, place: "gym", on: true, name: "Late" });
  assert.deepEqual([late.status, late.data.error, late.data.state.crew.gym.length], [409, "place_full", 12]);
  await reset();
});

test("a partly finished area gets no finish date", async () => {
  const before = (await tools()).lastDone["area:offices"];
  const { round } = await state();
  await call("check", { round, item: "offices-vacuum", done: true, name: "Jo" });
  await reset();
  const { lastDone } = await tools();
  assert.ok(lastDone["item:offices-vacuum"]);
  assert.equal(lastDone["area:offices"], before);
});

test("repeating a tap doesn't make every phone reload", async () => {
  const { round } = await state();
  await call("check", { round, item: "gym-sweep", done: true, name: "Jo" });
  await call("crew", { round, place: "gym", on: true, name: "Jo" });
  const { version } = await state();
  for (let i = 0; i < 3; i++) {
    await call("check", { round, item: "gym-sweep", done: true, name: "Jo" });
    await call("crew", { round, place: "gym", on: true, name: "Jo" });
    await call("crew", { round, place: "chapel", on: false });
  }
  assert.equal((await state()).version, version);
  await call("crew", { round, place: "gym", on: true, name: "Joanna" });
  assert.equal((await state()).crew.gym[0].name, "Joanna");
});

test("a phone still showing last week cannot change this week", async () => {
  const { round } = await state();
  await reset();
  const late = await call("check", { round, item: "gym-sweep", done: true, name: "Jo" });
  assert.equal(late.status, 409);
  assert.equal(late.data.state.round, round + 1);
  assert.equal((await call("crew", { round, place: "gym", on: true, name: "Jo" })).status, 409);
  assert.equal((await call("start-over", { round, keepDates: true }, { device: ORGANIZER })).status, 409, "a double tap resets once");
  const s = await state();
  assert.deepEqual([s.round, s.checks, s.crew], [round + 1, {}, {}]);
});

test("bad input is refused", async () => {
  const { round } = await state();
  const ok = { round, item: "gym-sweep", done: true, name: "Jo" };
  for (const [body, status] of [
    [{ ...ok, item: "nope" }, 400], [{ ...ok, item: "__proto__" }, 400], [{ ...ok, done: "yes" }, 400],
    [{ ...ok, name: "" }, 400], [{ ...ok, name: "x".repeat(41) }, 400], [{ ...ok, name: ["a"] }, 400], [{ ...ok, name: " YOU " }, 400],
    [{ ...ok, round: "1" }, 400], ["[]", 400], ["{", 400], [{ ...ok, pad: "x".repeat(3000) }, 413],
  ]) assert.equal((await call("check", body)).status, status, JSON.stringify(body).slice(0, 80));
  assert.equal((await call("check", ok, { headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await call("check", ok, { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.deepEqual((await state()).checks, {});
});

test("accents can't pile up over other people's names", async () => {
  const { round } = await state();
  const { data } = await call("crew", { round, place: "trash", on: true, name: "Zoe\u0308" + "\u0335".repeat(20) });
  assert.equal(data.crew.trash[0].name, "Zoe\u0308\u0335");
});

test("someone guessing passwords locks out their own phone, not the organizer's", async () => {
  const phone = await joinAs(CODE);
  const tries = await Promise.all(Array.from({ length: 25 }, () => organize(phone, "guess")));
  assert.equal(tries.filter((t) => t === 401).length, 10);
  assert.equal(tries.filter((t) => t === 429).length, 15);
  assert.equal(await organize(phone), 429, "locked means locked");
  assert.match(String(await organize(A)), /organizer=/);
});

test("switching phones doesn't get around the password limit for long", async () => {
  let wrong = 0;
  for (let i = 0; i < 12; i++) {
    const phone = await joinAs(CODE);
    wrong += (await Promise.all(Array.from({ length: 10 }, () => organize(phone, "guess")))).filter((t) => t === 401).length;
  }
  assert.ok(wrong <= 100, `${wrong} guesses got through`);
  assert.equal(await organize(await joinAs(CODE)), 429);
});

test("wrong codes lock out new phones on that network, not ones already in", async () => {
  const tries = await Promise.all(Array.from({ length: 60 }, () => joinAs("guess")));
  assert.equal(tries.filter((t) => t === 401).length, 40);
  assert.equal(await joinAs(CODE), 429);
  assert.equal((await call("state")).status, 200);
});

test("IPv6 addresses are grouped by /64", () => {
  assert.equal(networkOf("203.0.113.9"), "203.0.113.9");
  assert.equal(networkOf("2001:db8:1:2:3:4:5:6"), networkOf("2001:0db8:1:2::9"));
  assert.notEqual(networkOf("2001:db8:1:2::1"), networkOf("2001:db8:1:3::1"));
});

test("weak or missing secrets are refused", () => {
  for (const code of [undefined, "", "- -", "1", "short", "12345678901"]) assert.ok(codeProblem(code), String(code));
  assert.equal(codeProblem(CODE), null);
  for (const pw of [undefined, "", "short", "123456789012345", CODE, "bread and salt!!"]) assert.ok(passwordProblem(pw, CODE), String(pw));
  assert.equal(passwordProblem(PASSWORD, CODE), null);
});

test("a site set up with a weak code lets nobody in", async () => {
  const origin = await start(PORT + 1, { code: "1", password: "1" });
  assert.equal(await joinAs("1", origin), 503);
});

test("cookies are marked Secure everywhere but on your own computer, and plain http is refused", async () => {
  assert.match(await volunteerCookie("key", CODE, new URL("https://example.org/")), /; Secure$/);
  assert.match(await volunteerCookie("key", CODE, new URL("http://example.org/")), /; Secure$/);
  assert.equal(isPlainHttp(new URL("http://example.org/")), true);
  assert.equal(isPlainHttp(new URL("https://example.org/")), false);
  assert.match((await fetch(ORIGIN + "/")).headers.get("Strict-Transport-Security"), /max-age/);
});

test("one phone can't flood the site with changes", async () => {
  const origin = await start(PORT + 2);
  const [device, other] = [await joinAs(CODE, origin), await joinAs(CODE, origin)];
  const flood = await Promise.all(Array.from({ length: 150 }, (_, i) =>
    call("check", { round: 1, item: "gym-sweep", done: i % 2 === 0, name: "T" }, { device, origin })));
  const slowed = flood.filter((r) => r.status === 429);
  assert.ok(slowed.length >= 80, `only ${slowed.length} of 150 were slowed`);
  assert.equal(slowed[0].data.error, "slow_down");
  assert.equal((await call("crew", { round: 1, place: "gym", on: true, name: "Jo" }, { device: other, origin })).status, 200);
});

test("a week runs through Saturday, in the building's own time", () => {
  const site = { cleaningDay: "Saturday", timeZone: "America/New_York" };
  for (const [at, date] of [
    ["2027-01-01T23:00:00Z", "2027-01-02"], // Friday evening
    ["2027-01-03T04:59:59Z", "2027-01-02"], // the last second of Saturday
    ["2027-01-03T05:00:00Z", "2027-01-09"], // midnight
    ["2027-03-14T04:59:59Z", "2027-03-13"], // the night the clocks go forward
    ["2027-03-14T05:00:00Z", "2027-03-20"],
    ["2027-03-21T03:59:59Z", "2027-03-20"], // summer time, so midnight is 04:00Z
    ["2027-03-21T04:00:00Z", "2027-03-27"],
    ["2026-12-31T12:00:00Z", "2027-01-02"], // across a new year
  ]) assert.equal(cleaningDate(Date.parse(at), site), date, at);
  assert.equal(cleaningDate(Date.parse("2027-01-01T23:00:00Z"), { ...site, cleaningDay: "Friday" }), "2027-01-01");
  assert.ok(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].includes(SITE.cleaningDay));
  assert.match(cleaningDate(Date.now()), /^\d{4}-\d\d-\d\d$/, "SITE.timeZone is spelled right");
});

// Stops the newest site, changes its database, and starts it again, as a deploy would.
async function restart(origin, sql) {
  const { proc, dir } = sites.at(-1);
  process.kill(-proc.pid);
  await new Promise((done) => proc.once("exit", done));
  execFileSync("npx", ["wrangler", "d1", "execute", "DB", "--local", "--config", join(dir, "wrangler.json"),
    "--persist-to", join(dir, "data"), "--command", sql],
  { cwd: root, stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" } });
  return start(Number(new URL(origin).port), { limit: 100000, dir });
}
const WEEK = 7 * 24 * 60 * 60 * 1000;
const AGE_A_WEEK = `UPDATE signups SET joined_at = joined_at - ${WEEK}; UPDATE ticks SET done_at = done_at - ${WEEK};`;
const NO_START = "UPDATE state SET started_at = NULL;"; // how a list from before this feature looks

test("a new week starts a fresh list by itself, once, and keeps the dates", async () => {
  let origin = await start(PORT + 3, { limit: 100000 });
  const device = await joinAs(CODE, origin);
  const look = async () => (await call("state", null, { device, origin })).data;
  const first = await look();
  assert.equal(first.date, cleaningDate(Date.now()));
  await call("crew", { round: first.round, place: "gym", on: true, name: "Jo" }, { device, origin });
  for (const [item] of AREAS.find((a) => a.id === "kitchen").items) await call("check", { round: first.round, item, done: true, name: "Jo" }, { device, origin });

  origin = await restart(origin, AGE_A_WEEK + `UPDATE state SET started_at = started_at - ${WEEK};`);
  // Everyone opens the page at once, and one phone still shows last week.
  const late = call("check", { round: first.round, item: "gym-sweep", done: true, name: "Late" }, { device, origin });
  const seen = await Promise.all(Array.from({ length: 20 }, look));
  assert.deepEqual([(await late).status, (await late).data.error], [409, "new_list"]);
  for (const s of seen) assert.deepEqual([s.round, s.date, s.crew, s.checks], [first.round + 1, first.date, {}, {}]);
  assert.ok("kitchen" in seen[0].turns);
  const { lastDone } = (await call("organizer", null, { device: await organize(device, PASSWORD, origin), origin })).data;
  assert.equal(cleaningDate(lastDone["area:kitchen"] + WEEK), first.date, "dated when it was done, not when the list cleared");

  await call("crew", { round: first.round + 1, place: "gym", on: true, name: "Jo" }, { device, origin });
  origin = await restart(origin, AGE_A_WEEK + NO_START);
  assert.deepEqual([(await look()).round, (await look()).crew], [first.round + 2, {}]);
});

test("updating a site mid-week leaves the list alone", async () => {
  let origin = await start(PORT + 4, { limit: 100000 });
  const device = await joinAs(CODE, origin);
  const { round } = (await call("state", null, { device, origin })).data;
  await call("crew", { round, place: "gym", on: true, name: "Jo" }, { device, origin });
  origin = await restart(origin, NO_START);
  const s = (await call("state", null, { device, origin })).data;
  assert.deepEqual([s.round, s.crew.gym], [round, [{ name: "Jo", mine: true }]]);
});
