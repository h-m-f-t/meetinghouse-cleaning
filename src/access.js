// Who may use the site. Volunteers type a shared code once and get a signed cookie
// that keeps them in. Organizers also give a password, which lasts an hour.
const WINDOW_MS = 15 * 60 * 1000;

// Wrong guesses allowed in 15 minutes. The password is counted per phone, so that
// someone guessing on the building's Wi-Fi can't lock out the organizer. The limit
// for the whole network stops anyone from using many phones, or pretending to.
export const LIMITS = {
  code: { network: 40 },
  password: { phone: 10, network: 100 },
};

const DAY = 24 * 60 * 60;
const VOLUNTEER_SECONDS = 400 * DAY; // the longest browsers allow
const ORGANIZER_SECONDS = 60 * 60;

const encoder = new TextEncoder();
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

async function sign(key, text) {
  const k = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, encoder.encode(text)));
}

// Compares fixed-length digests without stopping at the first difference.
async function same(key, a, b) {
  const [x, y] = await Promise.all([sign(key, a), sign(key, b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// "Bread and Salt", "bread-and-salt" and "BREADANDSALT" are the same code.
export const plainCode = (text) =>
  typeof text === "string" ? text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") : "";

// What's wrong with the secrets this site was set up with, if anything. Someone who
// can guess the code gets in, so a weak one is refused rather than accepted quietly.
export function codeProblem(code) {
  const plain = plainCode(code);
  if (!plain) return "no_code_set";
  return plain.length < 8 || /^\p{N}+$/u.test(plain) ? "weak_code" : null;
}

export function passwordProblem(password, code) {
  if (!password) return "no_password_set";
  return password.length < 12 || /^\p{N}+$/u.test(password) || plainCode(password).includes(plainCode(code)) ? "weak_password" : null;
}

// --- Cookies ---
// The signing key is random and lives in the database, not derived from the code.
// If it were, someone could forge a cookie for each guess and skip the guess limit.
// The secrets are part of what's signed, so changing one signs people out.
const volunteerMac = async (key, code, device) => hex(await sign(key, `cookie:${plainCode(code)}:${device}`));
const organizerMac = async (key, password, device, until) => hex(await sign(key, `organizer:${device}:${until}:${password}`));

const isLocal = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
export const isPlainHttp = (url) => url.protocol === "http:" && !isLocal(url);

const cookie = (name, value, seconds, url) =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Strict${isLocal(url) ? "" : "; Secure"}`;

const readCookie = (request, name) =>
  (request.headers.get("Cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(name + "="))?.slice(name.length + 1) ?? "";

export async function volunteerCookie(key, code, url) {
  const device = crypto.randomUUID();
  return cookie("volunteer", `${device}.${await volunteerMac(key, code, device)}`, VOLUNTEER_SECONDS, url);
}

// The id of the phone asking, or null if it hasn't given the code.
export async function deviceFrom(request, key, code) {
  const value = readCookie(request, "volunteer").match(/^([0-9a-f-]{36})\.([0-9a-f]{64})$/);
  if (!value) return null;
  const [, device, given] = value;
  return (await same(key, given, await volunteerMac(key, code, device))) ? device : null;
}

export async function organizerCookie(key, password, device, url, now) {
  const until = now + ORGANIZER_SECONDS * 1000;
  return cookie("organizer", `${until}.${await organizerMac(key, password, device, until)}`, ORGANIZER_SECONDS, url);
}

export const signOutCookie = (url) => cookie("organizer", "", 0, url);

export async function isOrganizer(request, key, password, device, now) {
  const value = readCookie(request, "organizer").match(/^(\d{13})\.([0-9a-f]{64})$/);
  if (!value || Number(value[1]) < now) return false;
  return same(key, value[2], await organizerMac(key, password, device, value[1]));
}

// --- Guesses ---
// One home or phone usually controls a whole IPv6 /64, so count that as one source.
export function networkOf(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const full = ip.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return full.slice(0, 4).map((h) => parseInt(h, 16).toString(16)).join(":") + "::/64";
}

export const networkFrom = (request) => networkOf(request.headers.get("CF-Connecting-IP") ?? "unknown");

// `kind` is "code" or "password". Returns "ok", "wrong" or "locked".
export async function checkGuess(db, key, { kind, given, secret, request, device, now }) {
  const limits = LIMITS[kind];
  const sources = [
    ["network", networkFrom(request)],
    ...(limits.phone ? [["phone", device]] : []),
  ];
  const whos = await Promise.all(sources.map(async ([type, id]) => [hex((await sign(key, `guess:${kind}:${type}:${id}`)).slice(0, 16)), limits[type]]));
  // Record the attempt before counting, so parallel guesses cannot slip past the limit.
  const results = await db.batch([
    db.prepare("DELETE FROM attempts WHERE at < ?").bind(now - WINDOW_MS),
    ...whos.flatMap(([who, limit]) => [
      db.prepare(`INSERT INTO attempts (who, at) SELECT ?, ?
                  WHERE (SELECT COUNT(*) FROM attempts WHERE who = ?) <= ?`).bind(who, now, who, limit),
      db.prepare("SELECT COUNT(*) AS n FROM attempts WHERE who = ?").bind(who),
    ]),
  ]);
  if (whos.some(([, limit], i) => results[2 + i * 2].results[0].n > limit)) return "locked";
  if (!(await same(key, given, secret))) return "wrong";
  // A right answer clears this source's own count, but not the network's for the
  // password, where someone else may be the one guessing.
  const [own] = whos.at(-1);
  await db.prepare("DELETE FROM attempts WHERE who = ?").bind(own).run();
  return "ok";
}
