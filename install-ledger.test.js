import { describe, expect, it } from "vitest";
import { InstallLedger, authorized, readHeartbeat, readRemoval } from "./install-ledger.js";

const SITE = "https://dawcord.carletti.work";
const KEY = "a-long-random-key";
const ID = "3f2a9c1e-7b4d-4e8a-9c2f-1d5b6a0e8f21";
const beat = (fields) => JSON.stringify({ id: ID, version: "2.2.1", portable: false, ...fields });

describe("check-in bodies", () => {
  it("keeps the three fields of a check-in and drops the rest", () => {
    const text = beat({ project: "my song", user: "someone" });
    expect(readHeartbeat(text)).toEqual({ id: ID, version: "2.2.1", portable: false });
    expect(readRemoval(JSON.stringify({ id: ID, version: "2.2.1" }))).toBe(ID);
  });

  it("accepts a pre-release version and the portable build", () => {
    expect(readHeartbeat(beat({ version: "2.3.0-beta.1", portable: true }))).toEqual({
      id: ID,
      version: "2.3.0-beta.1",
      portable: true,
    });
  });

  it("refuses whatever is not exactly a check-in", () => {
    // Not JSON, not an object, or a body that is too long.
    expect(readHeartbeat("not json")).toBeNull();
    expect(readHeartbeat("[]")).toBeNull();
    expect(readHeartbeat(beat({ padding: "x".repeat(2000) }))).toBeNull();

    // An id that is not a lower-case UUID of version 4.
    for (const id of [ID.toUpperCase(), ID.replace("-4e8a-", "-1e8a-"), "3f2a9c1e7b4d4e8a9c2f1d5b6a0e8f21", "not-an-id", 42]) {
      expect(readHeartbeat(beat({ id }))).toBeNull();
      expect(readRemoval(JSON.stringify({ id }))).toBeNull();
    }

    // A version that is not x.y.z, with at most a pre-release and a build.
    for (const version of ["2.2", "v2.2.1", "2.2.1 with notes", "latest", "", 2.2]) {
      expect(readHeartbeat(beat({ version }))).toBeNull();
    }

    // The portable flag is a boolean or the check-in is not one.
    for (const portable of [0, 1, "false", null]) {
      expect(readHeartbeat(beat({ portable }))).toBeNull();
    }
    expect(readHeartbeat(JSON.stringify({ id: ID, version: "2.2.1" }))).toBeNull();
    expect(readRemoval("{}")).toBeNull();
  });
});

describe("the key that reads the count", () => {
  it("is compared by digest, and nothing is authorized without one configured", async () => {
    expect(await authorized(KEY, KEY)).toBe(true);
    expect(await authorized("x".repeat(KEY.length), KEY)).toBe(false);
    expect(await authorized("", "")).toBe(false);
    expect(await authorized(KEY, undefined)).toBe(false);
    expect(await authorized(null, KEY)).toBe(false);
  });
});

/** Stands in for the Durable Object: notes what reaches it, and answers the count it is told. */
function ledger(count = { total: 0, active7d: 0, active30d: 0, versions: [] }) {
  const reached = [];
  const object = {
    fetch: async (input) => {
      // As the real one, it takes a Request or the address alone.
      const request = input instanceof Request ? input : new Request(input);
      reached.push([request.method, new URL(request.url).pathname, request.method === "POST" ? await request.text() : ""]);
      return request.method === "GET" ? Response.json(count) : new Response(null, { status: 204 });
    },
  };
  const binding = { idFromName: () => "one object", get: () => object };
  return { reached, binding };
}

/** The Worker with a ledger behind it, and a key or none. */
function start({ key, count } = {}) {
  const { reached, binding } = ledger(count);
  const env = { ASSETS: { fetch: async (request) => new Response(`asset ${new URL(request.url).pathname}`) }, INSTALLS: binding };
  if (key) env.INSTALLS_KEY = key;
  const call = (method, path, body, headers) =>
    import("./site-worker.js").then((worker) =>
      worker.default.fetch(new Request(SITE + path, { method, body, headers }), env),
    );
  return { call, reached };
}

describe("the installation count routes", () => {
  it("passes a check-in on as its three fields, and answers 204", async () => {
    const { call, reached } = start();
    const response = await call("POST", "/api/heartbeat", beat({ project: "my song" }));
    expect(response.status).toBe(204);
    expect(reached).toEqual([["POST", "/beat", JSON.stringify({ id: ID, version: "2.2.1", portable: false })]]);
  });

  it("passes a removal on as the id alone", async () => {
    const { call, reached } = start();
    const response = await call("POST", "/api/forget", JSON.stringify({ id: ID, version: "2.2.1" }));
    expect(response.status).toBe(204);
    expect(reached).toEqual([["POST", "/forget", JSON.stringify({ id: ID })]]);
  });

  it("answers 400 to a malformed check-in, and the storage never hears of it", async () => {
    const { call, reached } = start();
    for (const body of ["not json", "{}", beat({ id: "not-an-id" }), beat({ version: "latest" })]) {
      expect((await call("POST", "/api/heartbeat", body)).status).toBe(400);
    }
    expect((await call("POST", "/api/forget", beat({ id: 7 }))).status).toBe(400);
    expect(reached).toEqual([]);
  });

  it("refuses a body that says it is too long before reading it", async () => {
    const { call, reached } = start();
    const long = beat({ padding: "x".repeat(2048) });
    expect((await call("POST", "/api/heartbeat", long, { "content-length": String(long.length) })).status).toBe(413);
    expect(reached).toEqual([]);
  });

  it("takes check-ins by POST only", async () => {
    const { call, reached } = start();
    expect((await call("GET", "/api/heartbeat")).status).toBe(405);
    expect(reached).toEqual([]);
  });

  it("does not exist as an address until a key is configured, and hides from a wrong one", async () => {
    const hidden = start({ count: { total: 3, active7d: 2, active30d: 3, versions: [] } });
    expect((await hidden.call("GET", "/api/installs")).status).toBe(404);
    expect((await hidden.call("GET", "/api/installs?key=anything")).status).toBe(404);

    const { call, reached } = start({ key: KEY, count: { total: 3, active7d: 2, active30d: 3, versions: [{ version: "2.2.1", installations: 3 }] } });
    expect((await call("GET", "/api/installs")).status).toBe(404);
    expect((await call("GET", `/api/installs?key=${"z".repeat(KEY.length)}`)).status).toBe(404);
    expect(reached).toEqual([]);

    const response = await call("GET", `/api/installs?key=${KEY}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ total: 3, active7d: 2, active30d: 3, versions: [{ version: "2.2.1", installations: 3 }] });
    expect(reached).toEqual([["GET", "/count", ""]]);
  });

  it("keeps leaving the rest of the site to the assets", async () => {
    const { call } = start({ key: KEY });
    expect(await (await call("GET", "/guide")).text()).toBe("asset /guide");
  });
});

/** The ledger's storage, recording every statement it is asked and answering what it is told,
 *  by question: the totals, or the versions. Only the real cursor's methods: it executes a
 *  statement when it is read, and has no other way to run one. Anything else writes. */
function storage(answers = {}) {
  const asked = [];
  const sql = {
    exec: (query, ...bindings) => {
      asked.push([query, bindings]);
      const rows = /AS total/.test(query) ? [answers.totals] : /GROUP BY version/.test(query) ? answers.versions ?? [] : [];
      return { one: () => rows[0], toArray: () => rows, next: () => ({ done: true, value: undefined }), close: () => {} };
    },
  };
  return { ctx: { storage: { sql } }, asked };
}

/** One call to the ledger, as the Worker makes it. */
const send = (ctx, path, body) =>
  new InstallLedger(ctx).fetch(new Request(`https://internal${path}`, body === undefined ? undefined : { method: "POST", body }));

describe("the ledger", () => {
  it("keeps one row per id, and moves it forward on a later check-in", async () => {
    const { ctx, asked } = storage();
    const before = Math.floor(Date.now() / 1000);
    const response = await send(ctx, "/beat", beat({ portable: true }));
    expect(response.status).toBe(204);

    const [table, upsert] = asked;
    expect(table[0]).toMatch(/CREATE TABLE IF NOT EXISTS installs/);
    expect(upsert[0]).toMatch(/ON CONFLICT \(id\) DO UPDATE/);
    expect(upsert[0]).toMatch(/excluded\.last_seen/);
    // id, the time it was seen, the version, the portable flag as SQLite holds it.
    const [id, seen, version, portable] = upsert[1];
    expect([id, version, portable]).toEqual([ID, "2.2.1", 1]);
    expect(seen).toBeGreaterThanOrEqual(before);
  });

  it("forgets an id when asked", async () => {
    const { ctx, asked } = storage();
    expect((await send(ctx, "/forget", JSON.stringify({ id: ID }))).status).toBe(204);
    expect(asked[1]).toEqual([expect.stringMatching(/DELETE FROM installs WHERE id = \?1/), [ID]]);
  });

  it("counts the installations, the recent ones and the versions over a month", async () => {
    const { ctx, asked } = storage({
      totals: { total: 3, active7d: 2, active30d: 3 },
      versions: [
        { version: "2.2.1", installations: 2 },
        { version: "2.2.0", installations: 1 },
      ],
    });
    const response = await send(ctx, "/count");
    expect(await response.json()).toEqual({
      total: 3,
      active7d: 2,
      active30d: 3,
      versions: [
        { version: "2.2.1", installations: 2 },
        { version: "2.2.0", installations: 1 },
      ],
    });
    // After the table is made sure of, the totals are asked and then the versions.
    const [totals, versions] = asked.slice(1);
    expect(totals[0]).toMatch(/COALESCE\(SUM\(last_seen >= \?1\), 0\) AS active7d/);
    expect(versions[0]).toMatch(/WHERE last_seen >= \?1\s+GROUP BY version/);
    const now = Math.floor(Date.now() / 1000);
    const day = 24 * 60 * 60;
    // The week and the month are cut at the right moments.
    expect(totals[1][0]).toBeGreaterThanOrEqual(now - 7 * day);
    expect(totals[1][0]).toBeLessThanOrEqual(now - 7 * day + 5);
    expect(totals[1][1]).toBeGreaterThanOrEqual(now - 30 * day);
    expect(versions[1][0]).toBe(totals[1][1]);
  });
});
