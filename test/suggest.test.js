import assert from "node:assert/strict";
import { test } from "node:test";
import { AREAS, GROUPS } from "../public/checklist.js";
import { fold, suggest, turnOrder } from "../public/suggest.js";

const DAY = 864e5;
const area = (id, extra = {}) => ({ id, crew: "1–2", ...extra });
const row = (a, x = {}) => [a, { crew: [], left: 4, partly: false, finished: false, mine: false, turn: 0, ...x }];
const people = (n) => Array.from({ length: n }, (_, i) => ({ name: "P" + i, mine: false }));
const ids = (result) => result.rows.map(([a]) => a.id);
const star = { priority: 1 };

test("weekly areas come before anything else, even a chance to join someone", () => {
  const r = suggest([row(area("extra"), { crew: people(1) }), row(area("week", star))], 5);
  assert.deepEqual([r.kind, ids(r)], ["weekly", ["week"]]);
});

test("among weekly areas, joining someone comes first, then partly done", () => {
  const r = suggest([row(area("empty", star)), row(area("partly", star), { partly: true }), row(area("join", star), { crew: people(1) })], 5);
  assert.deepEqual(ids(r), ["join", "partly", "empty"]);
});

test("the rest wait until every weekly area has enough people, not until it is finished", () => {
  const extra = row(area("extra"));
  assert.equal(suggest([row(area("week", star), { crew: people(1) }), extra], 5).kind, "weekly");
  const r = suggest([row(area("week", star), { crew: people(2) }), extra], 5);
  assert.deepEqual([r.kind, ids(r)], ["extra", ["extra"]]);
});

test("weekly areas keep the checklist's order, however recently they were done", () => {
  const rows = AREAS.map((a) => row(a, ["main-entry", "chapel", "overflow"].includes(a.id) ? { turn: 9 } : {}));
  const first = fold(suggest(rows, Infinity).rows).slice(0, 5).map((slot) => slot[0][0].id);
  assert.deepEqual(first, ["main-entry", "chapel", "overflow", "relief-society", "womens-large"]);
});

test("the rest take turns, longest ago first and never done before that", () => {
  const now = 1000 * DAY;
  const turns = turnOrder([["last-week", now - 7 * DAY], ["last-month", now - 30 * DAY], ["also-last-week", now - 7 * DAY + 5000]]);
  assert.deepEqual(turns, { "last-week": 2, "last-month": 1, "also-last-week": 2 });
  const r = suggest(["last-week", "also-last-week", "last-month", "never"].map((id) => row(area(id), { turn: turns[id] ?? 0 })), 5);
  assert.deepEqual(ids(r), ["never", "last-month", "last-week", "also-last-week"]);
});

test("your own areas and finished ones are never suggested, and full ones only when nothing else is left", () => {
  const rows = [row(area("mine", star), { mine: true, crew: [{ name: "Me", mine: true }] }), row(area("done", star), { finished: true, left: 0 })];
  assert.deepEqual(ids(suggest(rows, 5)), []);
  const r = suggest([...rows, row(area("full", star), { crew: people(2) })], 5);
  assert.deepEqual([r.kind, ids(r)], ["company", ["full"]]);
});

test("every restroom is weekly", () => {
  for (const a of AREAS) if (/restroom/i.test(a.name)) assert.ok(a.priority, a.id);
});

test("a 1 is suggested before a 2, even one where you could join someone", () => {
  const r = suggest([row(area("two", { priority: 2 }), { crew: people(1) }), row(area("one", star))], 5);
  assert.deepEqual(ids(r), ["one", "two"]);
});

test("restrooms fold into one entry, women's before men's", () => {
  for (const a of AREAS) if (a.group) assert.ok(GROUPS.some((g) => g.id === a.group), a.id);
  const slots = fold(suggest(AREAS.map((a) => row(a)), Infinity).rows).map((slot) => slot.map(([a]) => a.id));
  assert.deepEqual(slots.find((slot) => slot.length > 1),
    ["womens-large", "womens-small", "all-gender", "mens-large", "nursery-restroom"]);
  assert.ok(slots.slice(0, 5).some((slot) => slot.length > 1), "and are among the first suggestions");
});
