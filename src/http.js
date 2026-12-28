const MAX_BODY = 2048;

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
      "Strict-Transport-Security": "max-age=31536000",
      ...headers,
    },
  });
}

export class BadRequest extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export async function readBody(request, max = MAX_BODY) {
  if (Number(request.headers.get("Content-Length") ?? 0) > max) throw new BadRequest("too_large", 413);
  const text = await request.text();
  if (text.length > max) throw new BadRequest("too_large", 413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new BadRequest("bad_json");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new BadRequest("bad_json");
  return body;
}

export function checkRound(body) {
  if (!Number.isSafeInteger(body.round)) throw new BadRequest("bad_round");
  return body;
}

// Names are shown to everyone, so keep them short and strip control and
// text-direction characters, and stacks of accents that would spill over other
// text. "You" is how the page shows someone their own name. The page escapes names
// when it draws them.
export function cleanName(value) {
  if (typeof value !== "string") throw new BadRequest("bad_name");
  const name = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").replace(/(\p{M}{2})\p{M}+/gu, "$1").replace(/\s+/g, " ").trim();
  if (!name || name.length > 40 || /^you$/i.test(name)) throw new BadRequest("bad_name");
  return name;
}
