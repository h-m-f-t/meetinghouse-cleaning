import { api } from "./api.js";
import { AREAS, GROUPS, JOBS, SECTIONS, SITE, allItems, jobPlace, jobTasks } from "./checklist.js";
import { byNeed, fold as foldGroups, joinable, suggest } from "./suggest.js";

// The server refuses codes and passwords sent over a connection others could read.
if (location.protocol === "http:" && !["localhost", "127.0.0.1"].includes(location.hostname)) {
  location.replace("https:" + location.href.slice("http:".length));
}

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");

// --- Remembered on this phone only -----------------------------------------
const saved = {
  get(key) { try { return localStorage.getItem("cleaning." + key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem("cleaning." + key, value); } catch { /* private window */ } },
};
let myName = saved.get("name") ?? "";
let filter = saved.get("filter") ?? "mine";
let mode = saved.get("mode") === "job" ? "job" : "area";
// Areas that span the building, such as trash, work as jobs too.
const JOB_AREAS = AREAS.filter((a) => SECTIONS.find((s) => s.id === a.section)?.jobs);
let jobId = saved.get("job");
if (![...JOBS, ...JOB_AREAS].some((j) => j.id === jobId)) jobId = JOBS[0].id;
const expanded = new Set();

// Choosing what to clean. `begun` is the list this phone last got past the
// start screen on, so each new week begins there again.
let begun = Number(saved.get("begun"));
let picking = false; // back on the start screen to add more
let kidsOnly = false;
let suggested = null; // kept still while someone is choosing
const picked = new Set();
const unfolded = new Set();

// --- Shared state -----------------------------------------------------------
// `server` is the last thing the server said. `pending` holds taps it has not
// confirmed yet. The page shows one laid over the other, so a tap shows at once
// and disappears again if the server refuses it.
let server = null;
let pending = [];
let sending = false;
let shownStage = null;

function view() {
  const s = structuredClone(server);
  for (const op of pending) {
    if (op.path === "check") {
      const { item, done, name } = op.body;
      if (!done) delete s.checks[item];
      else s.checks[item] ??= { by: name };
    } else {
      const { place, on, name } = op.body;
      const others = (s.crew[place] ?? []).filter((c) => !c.mine);
      s.crew[place] = on ? [...others, { name, mine: true }] : others;
    }
  }
  return s;
}

function accept(state) {
  // Replies can arrive out of order; versions only go up.
  if (server && state.version < server.version) return;
  if (server && state.round !== server.round) { // left open into a new week
    suggested = null;
    picked.clear();
    picking = false;
  }
  server = state;
}

// --- Messages ---------------------------------------------------------------
const MESSAGES = {
  slow_down: "Saving is a little behind. Your taps are kept, so keep this page open.",
  place_full: "That one has as many people as it can take. Please pick another.",
  weak_code: "This site's volunteer code is too easy to guess, so it's switched off. It needs 8 or more letters, such as three short words. See the deployment guide.",
  new_list: "A new list has started, so yours has been refreshed. Please try again.",
  no_code_set: "No volunteer code has been set up for this site yet. See the deployment guide.",
  no_database: "This site isn't connected to its database yet. See the deployment guide.",
  offline: "No connection. Your taps are kept and will save once you're back online. Keep this page open.",
  server: "The list couldn't be reached. Trying again shortly.",
};
let bannerCode = null;
function banner(code) {
  bannerCode = code;
  $("banner").hidden = !code;
  $("banner").textContent = code ? (MESSAGES[code] ?? "That change didn't save. Please try again.") : "";
}

// --- Getting in -------------------------------------------------------------
// The server asks for the volunteer code once, then remembers this phone. A link
// or QR code ending in #code=... fills it in. The part after # is never sent to
// the server, and it's removed from the address bar straight away.
let locked = false;
let linkCode = null;
const fragment = location.hash.match(/^#code=(.+)$/);
if (fragment) {
  try { linkCode = decodeURIComponent(fragment[1]); } catch { /* a mangled link */ }
  history.replaceState(null, "", location.pathname);
}

const GATE_ERRORS = {
  wrong_code: "That code isn't right. Check it and try again.",
  locked: "Too many wrong codes from this network. Wait 15 minutes and try again.",
};
const gateError = (text) => { $("gateError").textContent = text; $("gateError").hidden = !text; };

async function join(code) {
  $("gateGo").disabled = true;
  gateError("");
  try {
    const { ok, data } = await api("join", { code });
    if (ok) {
      locked = false;
      $("codeInput").value = "";
      $("loading").hidden = false;
      $("gate").hidden = true;
      flush();
      await poll();
    } else gateError(GATE_ERRORS[data.error] ?? "That didn't work. Please try again.");
  } catch {
    gateError("No connection. Please try again.");
  }
  $("gateGo").disabled = false;
}

function askForCode() {
  locked = true;
  if ($("resetDialog").open) $("resetDialog").close();
  for (const id of ["loading", "pick", "work", "organizer"]) $(id).hidden = true;
  $("gate").hidden = false;
  shownStage = null;
  if (linkCode) {
    const code = linkCode;
    linkCode = null;
    join(code);
  }
}

$("gate").addEventListener("submit", (e) => {
  e.preventDefault();
  if ($("codeInput").value.trim()) join($("codeInput").value);
});

// --- Talking to the server --------------------------------------------------
function send(path, body) {
  pending.push({ path, body: { round: server.round, ...body } });
  render();
  flush();
}

async function flush() {
  if (sending || locked) return;
  sending = true;
  while (pending.length) {
    const op = pending[0];
    let reply;
    try {
      reply = await api(op.path, op.body);
    } catch {
      banner("offline");
      setTimeout(flush, 5000); // Repeating a tap is harmless, so keep trying.
      break;
    }
    if (reply.data.error === "need_code") { // keep the tap until they're back in
      askForCode();
      break;
    }
    if (reply.data.error === "slow_down") {
      banner("slow_down");
      setTimeout(flush, 10000);
      break;
    }
    pending.shift();
    if (reply.ok) {
      accept(reply.data);
      if (bannerCode) banner(null);
    } else {
      if (reply.data.state) accept(reply.data.state);
      if (reply.data.error === "new_list") pending = [];
      banner(reply.data.error);
    }
    render();
  }
  sending = false;
}

let lastTouch = Date.now();
let timer;
async function poll() {
  clearTimeout(timer);
  if (document.hidden || locked) return; // visibilitychange or join() starts it again
  if (!pending.length) {
    try {
      const { ok, data } = await api("state" + (server ? "?version=" + server.version : ""));
      if (data.error === "need_code") return askForCode();
      if (!ok) banner(data.error);
      else {
        if (["offline", "server", "no_database", "no_code_set", "weak_code"].includes(bannerCode)) banner(null);
        if (!data.unchanged) { accept(data); render(); }
      }
    } catch {
      banner("server");
    }
  }
  clearTimeout(timer);
  timer = setTimeout(poll, Date.now() - lastTouch < 120000 ? 6000 : 20000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
addEventListener("online", () => { flush(); poll(); });
addEventListener("pointerdown", () => { lastTouch = Date.now(); }, { passive: true });

// --- Drawing ----------------------------------------------------------------
function day(ms) {
  const d = new Date(ms), now = new Date();
  if (d.toDateString() === now.toDateString()) return "today";
  const year = d.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year });
}

// "Saturday, January 2", from the "2027-01-02" the server sends.
const cleaningDay = ({ date }) =>
  new Date(date + "T12:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

function summarize(s, a) {
  const crew = s.crew[a.id] ?? [];
  const checks = a.items.map(([id]) => s.checks[id]).filter(Boolean);
  const finished = checks.length === a.items.length;
  return {
    crew, finished,
    done: checks.length,
    left: a.items.length - checks.length,
    partly: checks.length > 0 && !finished,
    mine: crew.some((c) => c.mine),
    status: finished ? "done" : crew.length ? "taken" : "open",
    turn: s.turns[a.id] ?? 0,
  };
}

const FILTERS = [
  ["mine", "Mine", (x) => x.mine],
  ["open", "Needs people", (x) => x.status === "open"],
  ["done", "Done so far", (x) => x.done > 0],
  ["all", "All areas", () => true],
  ["weekly", "★ Every week", (x, a) => a.priority],
  ["extra", "When we can", (x, a) => !a.priority],
  ["kids", "Young kids", (x, a) => a.kids],
];
if (!FILTERS.some(([key]) => key === filter)) filter = "mine";

const KEY = '<span class="key">🔑 Key needed</span>';

// "Jo is vacuuming here", "You and Sam are vacuuming here"
function whoIs(crew, doing) {
  const names = crew.map((c) => (c.mine ? "You" : esc(c.name)));
  return `${names.join(" and ")} ${names.length === 1 && !crew[0].mine ? "is" : "are"} ${esc(doing)}`;
}

// `where` is set in the job view, which mixes tasks from several areas.
function itemRow(s, area, [id, text, job], where) {
  // Say when someone else has this covered from the other view.
  const doing = where ? "cleaning this area" : JOBS.find((j) => j.id === job)?.doing;
  const crew = s.crew[where ? area.id : jobPlace(job, area.section)] ?? [];
  const check = s.checks[id];
  const when = check ? `✓ ${esc(check.by)}` : "";
  const covered = !check && doing && crew.length ? `<span class="when covered">${whoIs(crew, doing)}</span>` : "";
  return `<li><label for="i-${id}"><input type="checkbox" id="i-${id}" data-item="${id}"${check ? " checked" : ""}>
    <span>${where ? `<span class="where">${esc(where)}${area.priority ? ' <span class="star" role="img" aria-label="most important">★</span>' : ""}${area.key ? ` ${KEY}` : ""}</span>` : ""}<span class="txt">${rich(text)}</span>${covered}${when && `<span class="when${check ? " now" : ""}">${when}</span>`}</span></label></li>`;
}

const pills = (x, nobody = "Needs someone") => `<span class="pills"><span class="pill ${x.status}">${
  x.finished ? "Finished" : x.crew.length ? x.crew.map((c) => (c.mine ? "You" : esc(c.name))).join(", ") : nobody
}</span>${x.partly ? `<span class="pill left">${x.left} left</span>` : ""}</span>`;

const takeButton = (place, text, style) =>
  `<button class="btn small${style}" type="button" id="t-${place}" data-take="${place}">${esc(text)}</button>`;

// Signing on goes above the tasks. Backing out goes below them, out of the way of
// the work. Once something's done, its wording is about handing over what's left.
const signOn = (x, place, label) => (x.finished || x.mine ? "" : takeButton(place, label, ""));
const giveBack = (x, place) =>
  (x.finished || !x.mine ? "" : takeButton(place, x.done ? "I can't finish this" : "Give this task back", " ghost"));

function areaCard(s, a, x, alwaysOpen = false) {
  const open = alwaysOpen || expanded.has(a.id);
  return `<article class="area${x.finished ? " is-done" : ""}">
    <h3><button class="head" type="button" id="h-${a.id}" data-toggle="${a.id}" aria-expanded="${open}">
      <span class="icon" aria-hidden="true">${a.icon}</span>
      <span class="title">${esc(a.name)}${a.priority ? ' <span class="star" role="img" aria-label="most important">★</span>' : ""}
        <span class="meta">${a.crew ? `<span>${esc(a.crew)} ${a.crew === "1" ? "person" : "people"}</span>` : ""}${a.key ? KEY : ""}</span></span>
      <span class="count" aria-label="${x.done} of ${a.items.length} done">${x.done}/${a.items.length}</span>
      ${pills(x, a.priority ? "Needs someone" : "When we can")}
    </button></h3>
    ${open ? `<div class="body">
      ${a.equipment ? `<p class="equip"><b>Equipment:</b> ${esc(a.equipment)}</p>` : ""}
      ${a.note ? `<p class="note">${esc(a.note)}</p>` : ""}
      ${signOn(x, a.id, "I'll clean this")}
      <ul class="items">${a.items.map((i) => itemRow(s, a, i)).join("")}</ul>
      ${(a.optional ?? []).map((g) => `<h4 class="grp">${esc(g.label)}</h4><ul class="items">${g.items.map((i) => itemRow(s, a, i)).join("")}</ul>`).join("")}
      ${giveBack(x, a.id)}
    </div>` : ""}
  </article>`;
}

const cards = (s, rows) => rows.map(([a, x]) => areaCard(s, a, x)).join("");

// Weekly areas first, then the rest, each in the order they're most needed.
function byImportance(s, rows) {
  const part = (title, list, about = "") => list.length ? `<h2 class="section">${title}</h2>${about}${cards(s, list.sort(byNeed))}` : "";
  return part("★ Every week", rows.filter(([a]) => a.priority)) + part("When we can", rows.filter(([a]) => !a.priority), `<p class="lead">${WHEN_WE_CAN}</p>`);
}

// `rows` is what the filter shows. The tally counts the section's weekly areas,
// whatever the filter, and leaves the rest out so it never reads as falling short.
function bySection(s, rows, all) {
  return SECTIONS.map(({ id, name }) => {
    const here = rows.filter(([a]) => a.section === id);
    if (!here.length) return "";
    const every = all.filter(([a]) => a.section === id);
    const weekly = every.filter(([a]) => a.priority);
    const finished = weekly.filter(([, x]) => x.finished).length;
    const tally = weekly.length ? `<span class="tally">★ ${finished} of ${weekly.length} done</span>` : "";
    return `<h2 class="section">${esc(name)} ${tally}</h2>${cards(s, here)}`;
  }).join("");
}

// "Done so far" exists to answer "what can I help with next?", so unfinished
// areas come first, in the same order as the suggestions.
function doneSoFar(s, rows) {
  const partly = rows.filter(([, x]) => x.partly).sort(byNeed);
  const finished = rows.filter(([, x]) => x.finished);
  return (partly.length ? `<h2 class="section">Partly done, could use help</h2>${cards(s, partly)}` : "")
    + (finished.length ? `<h2 class="section">Finished</h2>${cards(s, finished)}` : "");
}

// One job in one part of the building, such as vacuuming the main hall.
function summarizeJob(s, job, section) {
  const tasks = jobTasks(job.id, section.id);
  const needed = tasks.filter((t) => !t.optional);
  const done = needed.filter((t) => s.checks[t.item[0]]).length;
  const crew = s.crew[jobPlace(job.id, section.id)] ?? [];
  const finished = done === needed.length;
  return {
    job, section, tasks, crew, finished, done,
    needed: needed.length,
    left: needed.length - done,
    partly: done > 0 && !finished,
    mine: crew.some((c) => c.mine),
    status: finished ? "done" : crew.length ? "taken" : "open",
  };
}

const jobRows = (s, job) =>
  SECTIONS.filter((sec) => jobTasks(job.id, sec.id).length).map((sec) => summarizeJob(s, job, sec));

function jobCard(s, x, title) {
  return `<article class="area${x.finished ? " is-done" : ""}">
    <div class="jobhead"><h3 class="title">${esc(title)}</h3>
      <span class="count" aria-label="${x.done} of ${x.needed} done">${x.done}/${x.needed}</span>${pills(x)}</div>
    <div class="body">
      ${signOn(x, jobPlace(x.job.id, x.section.id), x.job.button)}
      <ul class="items">${x.tasks.map((t) => itemRow(s, t.area, t.item, t.area.name + (t.optional ? ` (${t.optional.toLowerCase()})` : ""))).join("")}</ul>
      ${giveBack(x, jobPlace(x.job.id, x.section.id))}
    </div>
  </article>`;
}

function byJob(s) {
  const area = JOB_AREAS.find((a) => a.id === jobId);
  if (area) return areaCard(s, area, summarize(s, area), true);
  const job = JOBS.find((j) => j.id === jobId);
  return `<p class="jobnote">${esc(job.note)}</p>${jobRows(s, job).map((x) => jobCard(s, x, x.section.name)).join("")}`;
}

const plural = (n, one) => `${n} ${n === 1 ? one : one + "s"}`;
const size = (a, x) => [
  a.crew && `${a.crew} ${a.crew === "1" ? "person" : "people"}`,
  x.partly ? `${x.left} of ${plural(a.items.length, "task")} left` : plural(a.items.length, "task"),
].filter(Boolean).join(", ");

const about = (a, x) => `<span class="when">${size(a, x)}${a.key ? ` ${KEY}` : ""}</span>`;

// --- 1. Choosing what to clean ---
// "Join Sam" where there's room, "Sam is on this" where there isn't.
function company(crew, join) {
  if (!crew.length) return "";
  return join ? `<span class="when join">Join ${crew.map((c) => esc(c.name)).join(" and ")}</span>`
    : `<span class="when covered">${whoIs(crew, "on this")}</span>`;
}

function tile(id, place, x, name, details, { star, join } = {}) {
  const note = x.finished ? `<span class="when now">Finished</span>`
    : x.mine ? `<span class="when covered">You're on this</span>` : company(x.crew, join);
  const fixed = x.finished || x.mine;
  return `<label class="tile" for="${id}"><input type="checkbox" id="${id}" data-pick="${place}"${x.mine || (picked.has(place) && !x.finished) ? " checked" : ""}${fixed ? " disabled" : ""}>
    <span><b>${name}</b>${star ? ' <span class="star" role="img" aria-label="most important">★</span>' : ""}
    ${details}${note}</span></label>`;
}

const areaTile = (prefix, [a, x]) => tile(`${prefix}-${a.id}`, a.id, x, `${a.icon} ${esc(a.name)}`, about(a, x), { star: a.priority, join: joinable(a, x) });

// `free` is how many still need someone. Picks made inside are counted on the
// outside, so folding it up doesn't hide them.
function fold(id, name, free, places, tiles, details = "") {
  const chosen = places.filter((p) => picked.has(p)).length;
  const tally = chosen ? `<span class="tally chosen">${chosen} picked</span>`
    : `<span class="tally">${free ? `${free} open` : "covered"}</span>`;
  return `<details class="fold" data-fold="${id}"${unfolded.has(id) ? " open" : ""}>
    <summary><span>${esc(name)}${details}</span>${tally}</summary>${tiles}</details>`;
}

// A whole group of folds under a heading that itself opens and closes.
function shelf(id, title, holds, html) {
  const chosen = [...picked].filter(holds).length;
  return `<details class="shelf" data-fold="${id}"${unfolded.has(id) ? " open" : ""}>
    <summary><h3 class="section">${title}</h3>${chosen ? `<span class="tally chosen">${chosen} picked</span>` : ""}</summary>
    <div class="list">${html}</div></details>`;
}

function groupTile(slot) {
  const { id, icon, name } = GROUPS.find((g) => g.id === slot[0][0].group);
  const crews = slot.filter(([a, x]) => joinable(a, x)).flatMap(([, x]) => x.crew);
  return fold("group-" + id, `${icon} ${name}`, slot.filter(([, x]) => x.status === "open").length, slot.map(([a]) => a.id),
    slot.map((r) => areaTile("s", r)).join(""), ' <span class="star" role="img" aria-label="most important">★</span>' + (crews.length ? company(crews, true) : ""));
}

function choices(s, rows) {
  const open = (list) => list.filter((x) => x.status === "open").length;
  const available = rows.filter(([a, x]) => (!kidsOnly || a.kids) && !x.finished && !x.mine);
  if (!suggested) {
    const { kind, rows: best } = suggest(available, Infinity);
    // A group keeps its members that already have enough people, so it's complete.
    const top = foldGroups(best).slice(0, 5).map((slot) => {
      const { group } = slot[0][0];
      return slot.length < 2 ? slot : [...slot, ...available.filter((r) => r[0].group === group && !slot.includes(r))];
    });
    const others = available.filter((r) => !top.flat().includes(r)).sort(byNeed);
    const ids = (list) => list.map(([a]) => a.id);
    suggested = { kind, top: top.map(ids), others: ids(others) };
  }
  const find = (ids) => ids.map((id) => rows.find(([a]) => a.id === id));
  const top = suggested.top.map(find), others = find(suggested.others);
  const lead = {
    weekly: "",
    extra: `${rows.every(([a, x]) => !a.priority || x.finished) ? MORE : "The most important areas all have people."} ${ABLE}`,
    company: "Everything left has someone on it, but they might like company.",
  }[suggested.kind];
  const start = !top.length
    ? `<p class="empty">${kidsOnly ? "Nothing left that's a good fit with young kids." : "Everything is done! Thank you for helping."}</p>`
    : `<h3 class="section">${kidsOnly ? "Good with young kids" : "Good places to start"}</h3>${lead && `<p class="lead">${lead}</p>`}${
      top.map((slot) => slot.length > 1 ? groupTile(slot) : areaTile("s", slot[0])).join("")}${
      others.length ? fold("others", "📋 Others", open(others.map(([, x]) => x)), suggested.others, others.map((r) => areaTile("e", r)).join("")) : ""}`;

  const places = SECTIONS.filter((sec) => !sec.jobs);
  const areasIn = (sec) => rows.filter(([a]) => a.section === sec.id);
  const areaFold = (sec, name) => fold(sec.id, `${sec.icon} ${name}`, open(areasIn(sec).map(([, x]) => x)),
    areasIn(sec).map(([a]) => a.id), areasIn(sec).map((r) => areaTile("p", r)).join(""));

  const jobs = JOBS.map((job) => {
    const here = jobRows(s, job), ids = here.map((x) => jobPlace(job.id, x.section.id));
    return fold("job-" + job.id, `${job.icon} ${job.name}`, open(here), ids, here.map((x, i) => {
      const keys = x.tasks.filter((t) => t.area.key).length;
      return tile("p-" + ids[i], ids[i], x, `${x.section.icon} ${esc(x.section.name)}`,
        `<span class="when">${plural(x.left || x.needed, "task")}${keys ? ` ${keys < x.tasks.length ? KEY.replace("needed", "needed for some") : KEY}` : ""}</span>`);
    }).join(""));
  }).join("") + SECTIONS.filter((sec) => sec.jobs).map((sec) => areaFold(sec, sec.jobs)).join("");

  return start
    + shelf("jobs", "Or do one job in several rooms", (p) => p.includes("/") || JOB_AREAS.some((a) => a.id === p), jobs)
    + shelf("locations", "Or choose by location", (p) => places.some((sec) => areasIn(sec).some(([a]) => a.id === p)), places.map((sec) => areaFold(sec, sec.name)).join(""));
}

// --- 2 and 3. Your work, then what to help with ---
function mineView(s, rows) {
  const all = [
    ...rows.filter(([, x]) => x.mine).map(([a, x]) => [x, areaCard(s, a, x)]),
    ...JOBS.flatMap((j) => jobRows(s, j)).filter((x) => x.mine).map((x) => [x, jobCard(s, x, `${x.job.name}: ${x.section.name}`)]),
  ];
  const group = (finished) => all.filter(([x]) => x.finished === finished).map(([, html]) => html).join("");
  const todo = group(false), finished = group(true);
  const more = (label) => `<button class="btn ghost" type="button" id="pickMore">${label}</button>`;
  if (!all.length) return `<p class="empty">You're not signed on to anything right now.</p>${more("Pick something to clean")}`;
  return (todo ? todo + more("Pick something else too") : helpNext(rows, more))
    + (finished && `<h2 class="section">You finished</h2>${finished}`);
}

const MORE = "The most important tasks are done!";
const WHEN_WE_CAN = "Worth doing when there's time, but not needed every week.";
const ABLE = "Able to check out a few more?";

function helpNext(rows, more) {
  const { kind, rows: next } = suggest(rows, 4);
  const weeklyDone = rows.every(([a, x]) => !a.priority || x.finished);
  const title = !next.length ? "Everything is done!" : weeklyDone ? MORE : "That's everything you picked. Thank you!";
  const text = !next.length ? "Thank you for helping."
    : kind === "weekly" ? "Have time for more? These need doing every week:"
    : kind === "company" ? "Everything left has someone on it, but they might like company:"
    : weeklyDone ? ABLE
    : `The most important areas all have people. ${ABLE}`;
  return `<div class="help" id="help"><h2>${title}</h2><p>${text}</p>
    ${next.length ? `<ul>${next.map(([a, x]) => `<li><span><b>${a.icon} ${esc(a.name)}</b>${about(a, x)}${company(x.crew, joinable(a, x))}</span>
      <button class="btn small" type="button" id="n-${a.id}" data-help="${a.id}" aria-label="I'll help with ${esc(a.name)}">I'll help</button></li>`).join("")}</ul>
    ${more("See other choices")}` : ""}</div>`;
}

// Redrawing replaces the buttons, so put keyboard focus back where it was.
function draw(el, html) {
  if (el.drawn === html) return;
  const focused = el.contains(document.activeElement) ? document.activeElement.id : null;
  el.innerHTML = el.drawn = html;
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

const isMine = (s) => Object.values(s.crew).some((crew) => crew.some((c) => c.mine));

function render() {
  if (!server || locked) return;
  const s = view();
  const rows = AREAS.map((a) => [a, summarize(s, a)]);
  const stage = organizing ? "organizer" : picking || (begun !== s.round && !isMine(s)) ? "pick" : "work";
  $("loading").hidden = true;
  $("pick").hidden = stage !== "pick";
  $("work").hidden = stage !== "work";
  $("organizer").hidden = stage !== "organizer";
  if (stage === "organizer") renderOrganizer();
  else if (stage === "pick") renderPick(s, rows);
  else renderWork(s, rows);
  if (shownStage && shownStage !== stage) scrollTo(0, 0);
  shownStage = stage;
}

function renderPick(s, rows) {
  $("dayLabel").textContent = `For ${cleaningDay(s)}. Thanks for helping!`;
  $("nameStep").hidden = picking && !!myName;
  $("pickTitle").textContent = picking && isMine(s) ? "What else will you clean?" : "What will you clean?";
  $("pickBack").hidden = !picking;
  $("justLooking").hidden = picking;
  draw($("choices"), choices(s, rows));
  $("pickGo").textContent = "Start cleaning" + (picked.size ? ` (${picked.size} picked)` : "");
}

function renderWork(s, rows) {
  // Only the weekly areas have a finish line. The rest are counted as they're
  // done, never as how many are left.
  const weekly = rows.filter(([a]) => a.priority);
  const sum = (key) => weekly.reduce((n, [a, x]) => n + (key === "done" ? x.done : a.items.length), 0);
  const finished = weekly.filter(([, x]) => x.finished).length;
  const extras = rows.filter(([a, x]) => !a.priority && x.finished).length;
  const open = weekly.filter(([, x]) => x.status === "open").length;
  const percent = Math.floor((sum("done") / sum("all")) * 100);
  $("bar").firstElementChild.style.width = percent + "%";
  $("bar").setAttribute("aria-valuenow", percent);
  draw($("stats"), `<span>★ Every week: <b>${finished} of ${weekly.length}</b> areas done</span>`
    + (open ? `<span><b>${open}</b> ${open === 1 ? "needs" : "need"} someone</span>` : "")
    + (extras ? `<span>When we can: <b>${extras}</b> done</span>` : ""));
  $("dayLabel").textContent = `For ${cleaningDay(s)}.`;
  $("youName").textContent = myName ? `Cleaning as ${myName}.` : "";
  $("you").hidden = !myName || !$("renameForm").hidden;

  for (const m of ["area", "job"]) $("m-" + m).setAttribute("aria-pressed", mode === m);
  $("chips").setAttribute("aria-label", mode === "job" ? "Choose a job" : "Filter areas");
  draw($("chips"), mode === "job" ? [...JOBS, ...JOB_AREAS].map((j) =>
    `<button class="chip" type="button" id="j-${j.id}" data-job="${j.id}" aria-pressed="${jobId === j.id}">${esc(j.name)}</button>`).join("")
  : FILTERS.map(([key, label]) =>
    `<button class="chip" type="button" id="f-${key}" data-filter="${key}" aria-pressed="${filter === key}">${label}</button>`).join(""));

  draw($("list"), listFor(s, rows));

  // Tell everyone when the weekly goal is met, unless their own list just did.
  const reached = finished === weekly.length && !$("help");
  const everything = rows.every(([, x]) => x.finished);
  draw($("reached"), !reached ? "" : everything ? "<b>Everything is done!</b> Thank you for helping."
    : `<b>${MORE}</b> ${ABLE}${mode === "area" && filter === "extra" ? "" : ' <button class="linkbtn" type="button" id="showExtras">Show me</button>'}`);
  $("reached").hidden = !reached;
}

function listFor(s, rows) {
  if (mode === "job") return byJob(s);
  if (filter === "mine") return mineView(s, rows);
  const test = FILTERS.find(([key]) => key === filter)[2];
  const shown = rows.filter(([a, x]) => test(x, a));
  return shown.length
    ? filter === "done" ? doneSoFar(s, shown) : ["open", "weekly", "extra"].includes(filter) ? byImportance(s, shown) : bySection(s, shown, rows)
    : `<p class="empty">${filter === "done" ? "Nothing is checked off yet." : "Nothing here right now."}</p>`;
}

// --- Taps -------------------------------------------------------------------
function saveName(input) {
  const name = input.value.replace(/\s+/g, " ").trim();
  if (!name || /^you$/i.test(name)) return false;
  const changed = name !== myName;
  myName = name;
  saved.set("name", name);
  $("nameInput").value = name;
  if (changed && server) {
    const crew = view().crew;
    for (const place in crew) if (crew[place].some((c) => c.mine)) send("crew", { place, on: true, name });
  }
  return true;
}

function rename(open) {
  $("renameForm").hidden = !open;
  if (open) {
    $("renameInput").value = myName;
    $("renameForm").scrollIntoView({ block: "center" });
    $("renameInput").focus({ preventScroll: true });
  }
  render();
}

// People who skipped the start screen are asked for a name when they need one.
function haveName() {
  if (!myName) rename(true);
  return !!myName;
}

$("renameOpen").addEventListener("click", () => rename(true));
$("renameForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (saveName($("renameInput"))) rename(false);
});

// --- The start screen ---
function begin(showing) {
  saved.set("begun", (begun = server.round));
  saved.set("mode", (mode = "area"));
  saved.set("filter", (filter = showing));
  picking = false;
  suggested = null;
  picked.clear();
  unfolded.clear();
  pickError("");
  $("chips").scrollLeft = 0;
}

function pickMore() {
  picking = true;
  suggested = null;
  render();
  $("pickTitle").focus({ preventScroll: true });
}

const pickError = (text) => { $("pickError").textContent = text; $("pickError").hidden = !text; };

$("choices").addEventListener("change", (e) => {
  const { pick } = e.target.dataset;
  if (!pick) return;
  if (e.target.checked) picked.add(pick);
  else picked.delete(pick);
  pickError("");
  render();
});
// "toggle" doesn't bubble, so listen on the way down.
$("choices").addEventListener("toggle", (e) => {
  const { fold } = e.target.dataset;
  if (e.target.open) unfolded.add(fold);
  else unfolded.delete(fold);
}, true);
$("kidsOnly").addEventListener("change", (e) => {
  kidsOnly = e.target.checked;
  suggested = null;
  render();
});
$("pickBack").addEventListener("click", () => { begin("mine"); render(); });
$("justLooking").addEventListener("click", () => { begin("all"); render(); });
$("pick").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!server) return;
  if (!saveName($("nameInput")) && !myName) {
    pickError("Add your name first.");
    $("nameStep").scrollIntoView({ block: "center" });
    $("nameInput").focus({ preventScroll: true });
    return;
  }
  if (!picked.size) return pickError("Pick at least one thing to clean.");
  const places = [...picked];
  begin("mine");
  for (const place of places) {
    expanded.add(place); // open what they chose, so the tasks are right there
    send("crew", { place, on: true, name: myName });
  }
});

$("chips").addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  if (chip.dataset.job) saved.set("job", (jobId = chip.dataset.job));
  else saved.set("filter", (filter = chip.dataset.filter));
  render();
});

$("reached").addEventListener("click", (e) => {
  if (e.target.id !== "showExtras") return;
  saved.set("mode", (mode = "area"));
  saved.set("filter", (filter = "extra"));
  render();
  $("f-extra").scrollIntoView({ block: "nearest", inline: "center" });
});

$("modes").addEventListener("click", (e) => {
  const button = e.target.closest("[data-mode]");
  if (!button) return;
  saved.set("mode", (mode = button.dataset.mode));
  $("chips").scrollLeft = 0;
  render();
});

$("list").addEventListener("click", (e) => {
  if (e.target.id === "pickMore") return pickMore();
  const button = e.target.closest("[data-toggle],[data-take],[data-help]");
  if (!button) return;
  const { help } = button.dataset;
  if (help) {
    expanded.add(help);
    send("crew", { place: help, on: true, name: myName });
    return scrollTo(0, 0);
  }
  const { toggle, take } = button.dataset;
  if (toggle) {
    if (!expanded.delete(toggle)) expanded.add(toggle);
    render();
  } else {
    const mine = (view().crew[take] ?? []).some((c) => c.mine);
    if (mine) send("crew", { place: take, on: false });
    else if (haveName()) send("crew", { place: take, on: true, name: myName });
  }
});

$("list").addEventListener("change", (e) => {
  const { item } = e.target.dataset;
  if (!item) return;
  const done = e.target.checked;
  if (done && !haveName()) e.target.checked = false;
  else {
    const before = !!$("help");
    send("check", { item, done, ...(done && { name: myName }) });
    if (!before) $("help")?.scrollIntoView({ block: "center" }); // that was their last task
  }
});

// --- Organizer tools ----------------------------------------------------------
// Who's on the list, starting it over, and when things were last done.
// Volunteers' phones are never sent any of the dates.
let organizer = null; // what the server last told an organizer
let organizing = false;
const chosen = new Set(); // people ticked for removal

const ORGANIZER_ERRORS = {
  wrong_password: "That password isn't right.",
  locked: "Too many wrong passwords. Wait 15 minutes and try again.",
  no_password_set: "No organizer password has been set up for this site yet. See the deployment guide.",
  weak_password: "This site's organizer password is too easy to guess, so it's switched off. It needs 12 or more characters, and can't contain the volunteer code.",
  need_password: "You've been signed out. Enter the password again.",
  new_list: "A new list just started, so nothing was changed.",
  slow_down: "That was a lot of changes at once. Wait a few seconds and try again.",
};
const organizerError = (code) => {
  $("organizerError").textContent = code ? ORGANIZER_ERRORS[code] ?? "That didn't work. Please try again." : "";
  $("organizerError").hidden = !code;
};

// Runs one request for the organizer screen. Returns the answer, or null.
async function ask(path, body) {
  organizerError("");
  try {
    const { ok, data } = await api(path, body);
    if (data.error === "need_code") {
      organizing = false;
      askForCode();
      return null;
    }
    if (data.state) accept(data.state);
    if (ok) return data;
    if (data.error === "need_password") organizer = null;
    organizerError(data.error);
  } catch {
    organizerError("offline");
  }
  render();
  return null;
}

async function openOrganizer() {
  organizing = true;
  organizer = null;
  chosen.clear();
  organizerError("");
  render();
  // Still signed in from earlier? Then skip the password.
  const { ok, data } = await api("organizer").catch(() => ({}));
  if (ok) organizer = data;
  render();
  if (!organizer) $("organizerPassword").focus();
}

function closeOrganizer() {
  organizing = false;
  organizer = null;
  $("organizerPassword").value = "";
  render();
}

for (const id of ["organizerOpen", "organizerOpenToo"]) $(id).addEventListener("click", openOrganizer);
$("organizerBack").addEventListener("click", closeOrganizer);
$("organizerOut").addEventListener("click", async () => {
  if (await ask("organizer-out", {})) closeOrganizer();
});

$("organizerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("organizerGo").disabled = true;
  const data = await ask("organizer", { password: $("organizerPassword").value });
  $("organizerGo").disabled = false;
  if (!data) return;
  $("organizerPassword").value = "";
  organizer = data;
  render();
});

const placeName = (place) => {
  const [job, section] = place.split("/");
  return section ? `${JOBS.find((j) => j.id === job)?.name}: ${SECTIONS.find((s) => s.id === section)?.name}`
    : AREAS.find((a) => a.id === place)?.name ?? place;
};

function renderOrganizer() {
  $("organizerForm").hidden = !!organizer;
  $("organizerTools").hidden = !organizer;
  if (!organizer) return;
  const { people, lastDone } = organizer;
  $("organizerDay").textContent = `This is for ${cleaningDay(organizer)}.`;
  $("peopleRemove").hidden = !people.length;
  $("peopleRemove").disabled = !chosen.size;
  $("peopleRemove").textContent = chosen.size ? `Remove ${chosen.size === 1 ? "this person" : `these ${chosen.size} people`}` : "Remove";
  draw($("people"), people.length ? people.map((p, i) => `<label class="tile" for="who-${i}">
    <input type="checkbox" id="who-${i}" data-person="${esc(p.id)}"${chosen.has(p.id) ? " checked" : ""}>
    <span><b>${esc(p.name)}</b><span class="when">${[...p.places.map((x) => esc(placeName(x))), p.checks && `${plural(p.checks, "task")} checked off`].filter(Boolean).join(", ")}</span></span></label>`).join("")
    : `<p class="when">Nobody yet.</p>`);

  // Longest ago first, since that's what needs attention. No record goes last.
  const when = (key) => (lastDone[key] ? day(lastDone[key]) : "No record");
  const areaAt = (a) => {
    const now = a.items.map(([id]) => server?.checks[id] && lastDone["item:" + id]);
    return now.every(Boolean) ? Math.max(...now) : lastDone["area:" + a.id];
  };
  const rows = AREAS.map((a) => [a, areaAt(a)]).sort(([, p], [, q]) => (p ?? Infinity) - (q ?? Infinity) || 0);
  draw($("dates"), rows.map(([a, at]) => `<details class="fold" data-fold="dates-${a.id}"${unfolded.has("dates-" + a.id) ? " open" : ""}>
    <summary><span>${a.icon} ${esc(a.name)}</span><span class="tally">${at ? day(at) : "No record"}</span></summary>
    <ul class="datelist">${allItems(a).map(([id, text]) => `<li><span>${rich(text)}</span><span class="when">${when("item:" + id)}</span></li>`).join("")}</ul></details>`).join(""));
}

$("people").addEventListener("change", (e) => {
  const { person } = e.target.dataset;
  if (e.target.checked) chosen.add(person);
  else chosen.delete(person);
  render();
});
$("dates").addEventListener("toggle", (e) => {
  if (e.target.open) unfolded.add(e.target.dataset.fold);
  else unfolded.delete(e.target.dataset.fold);
}, true);

$("peopleRemove").addEventListener("click", async () => {
  $("peopleRemove").disabled = true;
  const state = await ask("remove", { round: organizer.round, people: [...chosen] });
  if (state) {
    accept(state);
    chosen.clear();
    organizer = (await ask("organizer")) ?? organizer;
  }
  render();
});

$("resetOpen").addEventListener("click", () => {
  const { people } = organizer;
  const checks = people.reduce((n, p) => n + p.checks, 0);
  $("resetSummary").textContent = `This clears ${plural(checks, "checkmark")} and everyone who signed on, on every phone. It can't be undone.`;
  $("keepDates").checked = true;
  $("resetDialog").showModal();
});
$("resetCancel").addEventListener("click", () => $("resetDialog").close());
$("resetForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("resetGo").disabled = true;
  const state = await ask("start-over", { round: organizer.round, keepDates: $("keepDates").checked });
  $("resetGo").disabled = false;
  $("resetDialog").close();
  if (!state) return;
  accept(state);
  pending = [];
  suggested = null;
  chosen.clear();
  organizer = (await ask("organizer")) ?? organizer;
  render();
});

// --- Start ------------------------------------------------------------------
document.title = $("siteTitle").textContent = SITE.title;
const tips = (list) => list.map((t) => `<li>${rich(t)}</li>`).join("");
$("codeHint").textContent = SITE.codeHint;
$("startTips").innerHTML = tips(SITE.start);
$("startSupplies").innerHTML = rich(SITE.supplies);
$("tips").innerHTML = tips([...SITE.tips, SITE.supplies]);
$("nameInput").value = myName;
poll();
