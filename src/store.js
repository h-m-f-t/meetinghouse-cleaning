import { AREAS } from "../public/checklist.js";
import { turnOrder } from "../public/suggest.js";
import { cleaningDate } from "./week.js";

// state      one row. `round` identifies the current list; `version`
//            goes up when something changes so phones can poll cheaply.
//            `started_at` says which week the list belongs to.
// signups    who is on which area, or which job in a section. Emptied every week.
// ticks      what is checked off now, and by whom. Emptied every week.
// last_done  dates that survive into the next week. Holds no names. Only organizers see them.
// attempts   recent wrong codes and passwords, keyed by a hash of the phone or network.
// settings   the random key that signs cookies.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS state (
     id INTEGER PRIMARY KEY CHECK (id = 1), round INTEGER NOT NULL,
     started_at INTEGER, version INTEGER NOT NULL)`,
  `INSERT INTO state (id, round, started_at, version) VALUES (1, 1, NULL, 1) ON CONFLICT(id) DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS signups (
     place TEXT NOT NULL, device_id TEXT NOT NULL, name TEXT NOT NULL, joined_at INTEGER NOT NULL,
     PRIMARY KEY (place, device_id))`,
  `CREATE TABLE IF NOT EXISTS last_done (key TEXT PRIMARY KEY, done_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS attempts (who TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS attempts_who ON attempts (who, at)`,
  `CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ticks (
     item_id TEXT PRIMARY KEY, device_id TEXT NOT NULL, done_by TEXT NOT NULL, done_at INTEGER NOT NULL)`,
];

// The key that signs cookies. It's read once, then remembered for as long as this
// copy of the Worker runs, so turning away a stranger costs no database reads.
// Creates any missing tables on the way, so setting up a site never involves
// running SQL by hand. It looks at the newest table, so older sites get that too.
let key = null;
export async function signingKey(db) {
  if (key) return key;
  const read = async () =>
    (await db.prepare("SELECT value FROM settings WHERE name = 'cookie_key' AND (SELECT COUNT(*) FROM ticks) >= 0").first())?.value;
  let value;
  try {
    value = await read();
  } catch (e) {
    if (!/no such table/i.test(String(e?.message))) throw e;
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    value = await read();
  }
  if (!value) {
    const fresh = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
    // Two first visitors may race here. Only one insert wins, and both read it back.
    await db.prepare("INSERT INTO settings (name, value) VALUES ('cookie_key', ?) ON CONFLICT(name) DO NOTHING").bind(fresh).run();
    value = await read();
  }
  return (key = value);
}

export async function currentVersion(db) {
  return (await db.prepare("SELECT version FROM state WHERE id = 1").first()).version;
}

// The last full read. While nothing changes, every phone is answered from here,
// at the cost of the one row that says so.
let latest = null;

async function readAll(db) {
  const version = await currentVersion(db);
  if (latest?.state.version === version) return latest;
  const [state, signups, ticks, dates] = await db.batch([
    "SELECT round, started_at, version FROM state WHERE id = 1",
    "SELECT place, device_id, name FROM signups ORDER BY joined_at",
    "SELECT item_id, done_by FROM ticks",
    "SELECT key, done_at FROM last_done WHERE key >= 'area:' AND key < 'area;'",
  ].map((q) => db.prepare(q)));
  return (latest = {
    state: state.results[0], signups: signups.results, ticks: ticks.results,
    turns: turnOrder(dates.results.map((r) => [r.key.slice("area:".length), r.done_at])),
  });
}

// What a volunteer's phone is told. No phone ids, and an order of whose turn it is
// in place of any dates.
export async function readState(db, device) {
  const { state, signups, ticks, turns } = await readAll(db);
  const out = { round: state.round, date: cleaningDate(state.started_at), version: state.version, crew: {}, checks: {}, turns };
  for (const r of signups) (out.crew[r.place] ??= []).push({ name: r.name, mine: r.device_id === device });
  for (const r of ticks) out.checks[r.item_id] = { by: r.done_by };
  return out;
}

// Every write happens only if the phone was looking at the current round, so one
// left open since last week cannot change this week's list. D1 runs a batch as one
// transaction. The version moves only if `changes` holds, so repeating a tap costs
// nobody else a reload.
const IN_ROUND = "(SELECT round FROM state WHERE id = 1) = ?";

async function write(db, device, round, changes, statements) {
  await db.batch([
    db.prepare(`UPDATE state SET version = version + 1 WHERE id = 1 AND round = ? AND ${changes.sql}`).bind(round, ...changes.args),
    ...statements,
  ]);
  const state = await readState(db, device);
  return { ok: state.round === round, state };
}

export function setCheck(db, { round, device, item, done, name, now }) {
  return write(db, device, round,
    { sql: `${done ? "NOT " : ""}EXISTS (SELECT 1 FROM ticks WHERE item_id = ?)`, args: [item] },
    [done
      ? db.prepare(`INSERT INTO ticks (item_id, device_id, done_by, done_at) SELECT ?, ?, ?, ? WHERE ${IN_ROUND}
                    ON CONFLICT(item_id) DO NOTHING`).bind(item, device, name, now, round)
      : db.prepare(`DELETE FROM ticks WHERE item_id = ? AND ${IN_ROUND}`).bind(item, round)]);
}

export const MAX_CREW = 12;

export async function setCrew(db, { round, device, place, on, name, now }) {
  const room = `(SELECT COUNT(*) FROM signups WHERE place = ? AND device_id <> ?) < ${MAX_CREW}`;
  const result = await write(db, device, round,
    on
      ? { sql: `NOT EXISTS (SELECT 1 FROM signups WHERE place = ? AND device_id = ? AND name = ?) AND ${room}`, args: [place, device, name, place, device] }
      : { sql: "EXISTS (SELECT 1 FROM signups WHERE place = ? AND device_id = ?)", args: [place, device] },
    [on
      ? db.prepare(`INSERT INTO signups (place, device_id, name, joined_at) SELECT ?, ?, ?, ? WHERE ${IN_ROUND} AND ${room}
                    ON CONFLICT(place, device_id) DO UPDATE SET name = excluded.name`)
          .bind(place, device, name, now, round, place, device)
      : db.prepare(`DELETE FROM signups WHERE place = ? AND device_id = ? AND ${IN_ROUND}`).bind(place, device, round)]);
  return { ...result, full: on && result.ok && !result.state.crew[place]?.some((c) => c.mine) };
}

// --- For organizers ---------------------------------------------------------

// Everyone who has signed on or checked something off this week, and every date.
export async function readOrganizer(db) {
  const [state, signups, ticks, dates] = await db.batch([
    "SELECT round, started_at FROM state WHERE id = 1",
    "SELECT place, device_id, name FROM signups ORDER BY joined_at",
    "SELECT item_id, device_id, done_by, done_at FROM ticks ORDER BY done_at",
    "SELECT key, done_at FROM last_done",
  ].map((q) => db.prepare(q)));
  const people = new Map();
  const person = (id, name) => {
    if (!people.has(id)) people.set(id, { id, name, places: [], checks: 0 });
    return people.get(id);
  };
  for (const r of signups.results) person(r.device_id, r.name).places.push(r.place);
  for (const r of ticks.results) person(r.device_id, r.done_by).checks++;
  return {
    round: state.results[0].round,
    date: cleaningDate(state.results[0].started_at),
    people: [...people.values()],
    lastDone: Object.fromEntries([
      ...dates.results.map((r) => [r.key, r.done_at]),
      ...ticks.results.map((r) => ["item:" + r.item_id, r.done_at]),
    ]),
  };
}

// Takes people off the list, along with whatever they checked off.
export function removePeople(db, { round, device, people }) {
  const ids = JSON.stringify(people);
  const chosen = "device_id IN (SELECT value FROM json_each(?))";
  return write(db, device, round, { sql: "1", args: [] }, [
    db.prepare(`DELETE FROM signups WHERE ${chosen} AND ${IN_ROUND}`).bind(ids, round),
    db.prepare(`DELETE FROM ticks WHERE ${chosen} AND ${IN_ROUND}`).bind(ids, round),
  ]);
}

const REQUIRED = JSON.stringify(
  AREAS.flatMap((a) => a.items.map(([item]) => ({ area: a.id, item, n: a.items.length }))),
);

// Clears names and checks, first copying the dates into last_done if asked to.
export async function startOver(db, { round, device, keepDates, now }) {
  const results = await db.batch([
    ...(keepDates ? [
      db.prepare(`INSERT INTO last_done (key, done_at) SELECT 'item:' || item_id, done_at FROM ticks WHERE ${IN_ROUND}
                  ON CONFLICT(key) DO UPDATE SET done_at = excluded.done_at`).bind(round),
      db.prepare(`INSERT INTO last_done (key, done_at)
                  SELECT 'area:' || json_extract(r.value, '$.area'), MAX(t.done_at)
                  FROM json_each(?) r JOIN ticks t ON t.item_id = json_extract(r.value, '$.item')
                  WHERE ${IN_ROUND}
                  GROUP BY json_extract(r.value, '$.area') HAVING COUNT(*) = MAX(json_extract(r.value, '$.n'))
                  ON CONFLICT(key) DO UPDATE SET done_at = excluded.done_at`).bind(REQUIRED, round),
    ] : []),
    db.prepare(`DELETE FROM ticks WHERE ${IN_ROUND}`).bind(round),
    db.prepare(`DELETE FROM signups WHERE ${IN_ROUND}`).bind(round),
    db.prepare(`UPDATE state SET round = round + 1, version = version + 1, started_at = ? WHERE id = 1 AND round = ?`)
      .bind(now, round),
  ]);
  return { ok: results.at(-1).meta.changes === 1, state: await readState(db, device) };
}

// --- A new week -------------------------------------------------------------

// Starts a fresh list if the one here belongs to an earlier week, keeping its dates.
// It runs on the first request of the week, so nobody has to do anything and there's
// no schedule to set up. Once this copy of the Worker has seen that the list is
// current, it doesn't look again until the week changes.
let current = null;
export async function keepToThisWeek(db, now) {
  const week = cleaningDate(now);
  if (current === week) return;
  const { round, started_at, earliest } = await db.prepare(`SELECT round, started_at, (SELECT MIN(at) FROM
    (SELECT MIN(joined_at) AS at FROM signups UNION ALL SELECT MIN(done_at) FROM ticks)) AS earliest
    FROM state WHERE id = 1`).first();
  // A list that was never given a start belongs to the week it was first used in.
  const began = started_at ?? earliest ?? now;
  // If several phones get here at once, only the first still matches the round.
  if (cleaningDate(began) < week) await startOver(db, { round, keepDates: true, now });
  else if (!started_at) await db.prepare("UPDATE state SET started_at = ? WHERE id = 1 AND started_at IS NULL").bind(began).run();
  current = week;
}
