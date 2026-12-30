// The installation count. Each installation of the app checks in once a day (POST /api/heartbeat)
// with a random id, its version and whether it is the portable build. InstallLedger keeps one
// row per id and nothing else: no address, no name, no project.

/** A UUID of version 4, as the app writes it: lower case, with dashes. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** A version such as 2.2.1, or 2.3.0-beta.1. */
const VERSION = /^[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}(?:-[0-9A-Za-z.-]{1,40})?(?:\+[0-9A-Za-z.-]{1,40})?$/;
/** A check-in is a few dozen bytes. Anything longer is not one of ours. */
export const MAX_BODY = 1024;

const DAY = 24 * 60 * 60;

/** Runs a statement that returns nothing. The storage executes a statement only once its
 *  cursor is read, so an empty read is what "run it" looks like. */
const run = (cursor) => cursor.toArray();

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The three fields of a check-in, or null when the text is not one. Whatever else the text
 *  holds is dropped here, so it can never reach the storage. */
export function readHeartbeat(text) {
  const body = parse(text);
  const wellFormed =
    typeof text === "string" &&
    text.length <= MAX_BODY &&
    typeof body?.id === "string" &&
    ID.test(body.id) &&
    typeof body?.version === "string" &&
    VERSION.test(body.version) &&
    typeof body?.portable === "boolean";
  return wellFormed ? { id: body.id, version: body.version, portable: body.portable } : null;
}

/** The id a switched-off installation asks to be forgotten under, or null. */
export function readRemoval(text) {
  const body = parse(text);
  const wellFormed = typeof text === "string" && text.length <= MAX_BODY && typeof body?.id === "string" && ID.test(body.id);
  return wellFormed ? body.id : null;
}

/** Whether a key is the right one. Both sides are hashed first, so the time this takes says
 *  nothing about how much of the given key was right. Without a key configured, none is. */
export async function authorized(given, expected) {
  if (!expected || typeof given !== "string") return false;
  const digest = async (text) => {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  return (await digest(given)) === (await digest(expected));
}

/** The count as the private address answers it: how many installations there are, how many
 *  checked in during the last week and the last month, and by version over the month. */
function summary(totals, versions) {
  return {
    total: totals.total,
    active7d: totals.active7d,
    active30d: totals.active30d,
    versions: versions.map(({ version, installations }) => ({ version, installations })),
  };
}

/** One Durable Object with the whole list, in SQLite. Each check-in is one row upsert, so the
 *  object's daily limits are reached only by many times the installations this can get.
 *  A plain class on purpose: the tests load it in Node, where `cloudflare:workers` does not
 *  exist, and only the base class needs it. */
export class InstallLedger {
  constructor(ctx) {
    this.sql = ctx.storage.sql;
  }

  async fetch(request) {
    const { pathname } = new URL(request.url);
    run(
      this.sql.exec(
        `CREATE TABLE IF NOT EXISTS installs (
           id TEXT PRIMARY KEY,
           first_seen INTEGER NOT NULL,
           last_seen INTEGER NOT NULL,
           version TEXT NOT NULL,
           portable INTEGER NOT NULL
         )`,
      ),
    );
    const now = Math.floor(Date.now() / 1000);

    if (pathname === "/beat") {
      const { id, version, portable } = await request.json();
      run(
        this.sql.exec(
          `INSERT INTO installs (id, first_seen, last_seen, version, portable)
           VALUES (?1, ?2, ?2, ?3, ?4)
           ON CONFLICT (id) DO UPDATE
             SET last_seen = excluded.last_seen, version = excluded.version, portable = excluded.portable`,
          id,
          now,
          version,
          portable ? 1 : 0,
        ),
      );
      return new Response(null, { status: 204 });
    }

    if (pathname === "/forget") {
      const { id } = await request.json();
      run(this.sql.exec("DELETE FROM installs WHERE id = ?1", id));
      return new Response(null, { status: 204 });
    }

    const totals = this.sql
      .exec(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(last_seen >= ?1), 0) AS active7d,
                COALESCE(SUM(last_seen >= ?2), 0) AS active30d
         FROM installs`,
        now - 7 * DAY,
        now - 30 * DAY,
      )
      .one();
    const versions = this.sql
      .exec(
        `SELECT version, COUNT(*) AS installations
         FROM installs WHERE last_seen >= ?1
         GROUP BY version ORDER BY installations DESC, version DESC`,
        now - 30 * DAY,
      )
      .toArray();
    return Response.json(summary(totals, versions));
  }
}
