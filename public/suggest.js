// Decides what to suggest. Rows are [area, summary] pairs, where the summary says
// who is on an area and how much of it is done.
//
// The goal each week is the starred areas, "Every week". The rest are "When we
// can": nobody is asked to look at them until every starred area has the people it
// needs, and after that they take turns by how long ago they were last finished.

// Is this somewhere to work alongside someone? Not if it has all the people it
// asks for (two, where it doesn't say), or is down to its last task.
export function joinable(area, x) {
  const enough = Number(area.crew?.match(/\d+$/)?.[0] ?? 2);
  return x.crew.length > 0 && x.crew.length < enough && x.left > 1;
}

const wantsPeople = ([a, x]) => !x.finished && !x.mine && (!x.crew.length || joinable(a, x));

// Every week, most important first, then When we can. Within each, places to join
// someone, then ones left partly done. After that, weekly areas keep the order of
// the checklist, since they're all due again however recently they were done. The
// rest go by the longest since finished.
export function byNeed(p, q) {
  const rank = (row) => {
    const [a, x] = row;
    return [!wantsPeople(row), a.priority ?? 9, !joinable(a, x), !x.partly, a.priority ? 0 : x.turn];
  };
  const m = rank(p), n = rank(q), i = m.findIndex((v, k) => v !== n[k]);
  return i < 0 ? 0 : m[i] - n[i];
}

// kind is "weekly", "extra", or "company" when everything left already has enough
// people on it. rows is empty when there is nothing left to do.
export function suggest(rows, count) {
  const wanted = rows.filter(wantsPeople);
  const groups = {
    weekly: wanted.filter(([a]) => a.priority),
    extra: wanted.filter(([a]) => !a.priority),
    company: rows.filter(([, x]) => !x.finished && !x.mine),
  };
  const kind = Object.keys(groups).find((k) => groups[k].length) ?? "company";
  return { kind, rows: groups[kind].sort(byNeed).slice(0, count) };
}

// Folds areas that share a group into one entry, where the first of them stood.
// Returns lists of rows, most holding a single row.
export function fold(rows) {
  const slots = new Map();
  for (const row of rows) {
    const key = row[0].group ?? row[0].id;
    if (!slots.has(key)) slots.set(key, []);
    slots.get(key).push(row);
  }
  return [...slots.values()];
}

// Turns [id, date] pairs into {id: place in line}, longest ago first, counting
// anything done on the same day as equal. Areas with no date aren't listed, which
// puts them at 0, ahead of the rest. The server sends this to phones, not dates.
export function turnOrder(dates) {
  const day = (ms) => Math.floor(ms / 864e5);
  const days = [...new Set(dates.map(([, at]) => day(at)))].sort((a, b) => a - b);
  return Object.fromEntries(dates.map(([id, at]) => [id, days.indexOf(day(at)) + 1]));
}
