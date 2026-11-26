import { beforeAll, beforeEach, afterAll, describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { readFile, mkdir, writeFile, access } from "node:fs/promises";
import { join, resolve } from "node:path";
import pg from "pg";
import { loadConfig } from "../server/config.js";
import { createPool, migrate, transaction } from "../server/db.js";
import { createApp } from "../server/app.js";
import { passwordHash, issueSession } from "../server/auth.js";
import { snapshot, standings } from "../server/data.js";
import { submitScorecard } from "../server/scores.js";
import { backup, checksums } from "../server/backup.js";

const config = loadConfig(),
  database = `mmu_test_${randomUUID().replaceAll("-", "")}`;
let pool, bootstrap, server, app, origin, cookie, ids, state;
const report = {};
const dataDir = resolve(".cache", database);
const call = async (path, body, options = {}) => {
  const response = await fetch(`${origin}/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...options.headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    body: await response.json(),
    headers: response.headers,
  };
};
const admin = (path, body) => call(path, body, { headers: { Cookie: cookie } });
const setting = (key, value) =>
  admin("/query", {
    table: "settings",
    action: "upsert",
    onConflict: "key",
    payload: { key, value },
  });
function card(overrides = {}) {
  return {
    request_id: randomUUID(),
    generation: state.generation,
    epoch: state.epoch,
    rubric_revision: state.rubric_revision,
    round_id: ids.round,
    contestant_id: ids.contestant,
    expected_revision: 0,
    scores: { [ids.k1]: 0, [ids.k2]: 30 },
    ...overrides,
  };
}
beforeAll(async () => {
  const adminConfig = JSON.parse(
    await readFile(join(config.dataDir, "database-bootstrap.json"), "utf8"),
  );
  bootstrap = new pg.Client(adminConfig);
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE "${database}" OWNER tabulation_app`);
  const connection = new URL(config.connectionString);
  connection.pathname = `/${database}`;
  pool = createPool(connection.toString());
  await migrate(pool);
  await mkdir(join(dataDir, "uploads"), { recursive: true });
  app = createApp({
    ...config,
    connectionString: connection.toString(),
    dataDir,
    pool,
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  app?.locals.close();
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await pool?.end();
  if (bootstrap) {
    await bootstrap.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await bootstrap.end();
  }
  await mkdir(".cache", { recursive: true });
  await writeFile(
    ".cache/server-validation.json",
    JSON.stringify(report, null, 2),
  );
});
beforeEach(async () => {
  await pool.query(
    "TRUNCATE judges,contestants,rounds,settings,assistance_requests,admin_users,audit_log RESTART IDENTITY CASCADE",
  );
  await pool.query(
    "UPDATE event_state SET generation=gen_random_uuid(),epoch=1,rubric_revision=1,revision=1",
  );
  ids = {
    round: randomUUID(),
    category: randomUUID(),
    k1: randomUUID(),
    k2: randomUUID(),
    contestant: randomUUID(),
    judge: randomUUID(),
  };
  await pool.query(
    "INSERT INTO rounds(id,name,order_index,judge_target) VALUES($1,'Round 1',1,1)",
    [ids.round],
  );
  await pool.query(
    "INSERT INTO categories(id,round_id,name,percentage) VALUES($1,$2,'Presentation',100)",
    [ids.category, ids.round],
  );
  await pool.query(
    "INSERT INTO criteria(id,category_id,name,max_points,order_index) VALUES($1,$3,'Presence',10,1),($2,$3,'Poise',30,2)",
    [ids.k1, ids.k2, ids.category],
  );
  await pool.query(
    "INSERT INTO contestants(id,name,number,sex) VALUES($1,'Contestant',1,'Female')",
    [ids.contestant],
  );
  await pool.query(
    "INSERT INTO judges(id,name,url_token) VALUES($1,'Judge','test-only-judge-token')",
    [ids.judge],
  );
  await pool.query(
    "INSERT INTO round_judges(round_id,judge_id) VALUES($1,$2)",
    [ids.round, ids.judge],
  );
  await pool.query(
    "INSERT INTO settings(key,value) VALUES('active_round_id',$1),('is_locked','false'),('scores_visible','false'),('round_name','Round 1')",
    [ids.round],
  );
  const user = (
    await pool.query(
      "INSERT INTO admin_users(username,password_hash) VALUES('admin',$1) RETURNING id",
      [passwordHash("test-only-long-password")],
    )
  ).rows[0];
  cookie = `tab_admin=${await issueSession(pool, "admin", user.id)}`;
  state = (await pool.query("SELECT * FROM event_state")).rows[0];
});
const submit = (body) =>
  transaction(pool, (db) =>
    submitScorecard(db, { role: "judge", judge_id: ids.judge }, body),
  );

describe("Local authentication and API boundaries", () => {
  it("keeps health checks silent until committed data changes, including assistance requests", async () => {
    const before = await call("/health");
    expect((await call("/health")).body).toEqual(before.body);
    const session = await call("/judge/session", {
      token: "test-only-judge-token",
    });
    const assistance = await call(
      "/judge/assistance",
      { cancel: false },
      { headers: { Authorization: `Bearer ${session.body.token}` } },
    );
    expect(assistance.status).toBe(200);
    const after = await call("/health");
    expect(after.body.generation).toBe(before.body.generation);
    expect(BigInt(after.body.revision)).toBe(BigInt(before.body.revision) + 1n);
  });
  it("requires admin login for table reads and mutations", async () => {
    expect((await call("/query", { table: "judges" })).status).toBe(401);
    expect(
      (
        await call("/query", {
          table: "settings",
          action: "upsert",
          payload: { key: "is_locked", value: "false" },
        })
      ).status,
    ).toBe(401);
    const login = await call("/admin/login", {
      username: "admin",
      password: "test-only-long-password",
    });
    expect(login.status).toBe(200);
    expect(login.headers.get("set-cookie")).toContain("HttpOnly");
    expect(
      (await call("/admin/login", { username: "admin", password: "incorrect" }))
        .status,
    ).toBe(401);
  });
  it("rejects cross-origin writes and unknown SQL identifiers", async () => {
    expect(
      (
        await call(
          "/query",
          {},
          { headers: { Origin: "https://untrusted.invalid" } },
        )
      ).status,
    ).toBe(403);
    expect(
      (await admin("/query", { table: "judges;DROP TABLE judges" })).status,
    ).toBe(400);
    expect(
      (
        await admin("/query", {
          table: "judges",
          filters: [["name;DROP TABLE judges", "eq", "x"]],
        })
      ).status,
    ).toBe(400);
  });
  it("gives a judge only their own scores and no access tokens", async () => {
    await submit(card());
    const session = await call("/judge/session", {
      token: "test-only-judge-token",
    });
    const options = {
      headers: { Authorization: `Bearer ${session.body.token}` },
    };
    const workspace = await call("/judge/workspace", undefined, options);
    expect(workspace.status).toBe(200);
    expect(workspace.body.scores).toHaveLength(2);
    expect(JSON.stringify(workspace.body)).not.toContain("url_token");
    expect(
      (await call("/query", { table: "contestant_scores" }, options)).status,
    ).toBe(401);
  });
  it("enforces public score visibility at the API", async () => {
    await submit(card());
    const hidden = await call("/standings?public=true");
    expect(hidden.body.scores).toEqual([]);
    expect(hidden.body.standings.overall.rankings).toEqual([]);
    await setting("scores_visible", "true");
    const visible = await call("/standings?public=true");
    expect(visible.body.standings.overall.rankings).toHaveLength(1);
    expect(visible.body.scores).toEqual([]);
    expect(JSON.stringify(visible.body)).not.toContain("url_token");
  });
});
describe("Atomic scorecard recovery", () => {
  it("autosaves one assigned criterion at a time without erasing other criterion scores", async () => {
    const first = card({ partial: true, scores: { [ids.k1]: 0 } });
    const receipt = await submit(first);
    expect(receipt.revision).toBe(1);
    expect(
      (await pool.query("SELECT count(*) FROM contestant_scores")).rows[0]
        .count,
    ).toBe("1");
    await submit(
      card({
        partial: true,
        expected_revision: 1,
        scores: { [ids.k2]: 18.25 },
      }),
    );
    expect(
      (
        await pool.query(
          "SELECT score FROM contestant_scores WHERE criterion_id=$1",
          [ids.k1],
        )
      ).rows[0].score,
    ).toBe(0);
    expect(
      (await pool.query("SELECT revision FROM scorecards")).rows[0].revision,
    ).toBe(2);
    expect(await submit(first)).toEqual(receipt);
  });
  it("rejects empty and unassigned partial autosaves", async () => {
    await expect(submit(card({ partial: true, scores: {} }))).rejects.toThrow();
    await expect(
      submit(card({ partial: true, scores: { [randomUUID()]: 5 } })),
    ).rejects.toThrow();
    expect(
      (await pool.query("SELECT count(*) FROM contestant_scores")).rows[0]
        .count,
    ).toBe("0");
  });
  it("stores explicit zero, returns an idempotent receipt, and rejects changed reuse", async () => {
    const request = card();
    const first = await submit(request),
      second = await submit(request);
    expect(second).toEqual(first);
    expect(
      (await pool.query("SELECT count(*) FROM contestant_scores")).rows[0]
        .count,
    ).toBe("2");
    expect(
      (
        await pool.query(
          "SELECT score FROM contestant_scores WHERE criterion_id=$1",
          [ids.k1],
        )
      ).rows[0].score,
    ).toBe(0);
    await expect(
      submit({ ...request, scores: { [ids.k1]: 1, [ids.k2]: 30 } }),
    ).rejects.toThrow("different submission");
  });
  it("returns an already committed receipt after locking, with no new write", async () => {
    const request = card(),
      receipt = await submit(request);
    await setting("is_locked", "true");
    expect(await submit(request)).toEqual(receipt);
    await expect(submit(card())).rejects.toThrow("changed");
  });
  it("rejects stale revisions and permits one concurrent winner", async () => {
    const results = await Promise.allSettled([submit(card()), submit(card())]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(
      (await pool.query("SELECT revision FROM scorecards")).rows[0].revision,
    ).toBe(1);
  });
  it("keeps the previous scorecard intact when any criterion fails validation", async () => {
    await submit(card());
    await expect(
      submit(
        card({ expected_revision: 1, scores: { [ids.k1]: 5, [ids.k2]: 31 } }),
      ),
    ).rejects.toThrow("Enter a score");
    expect(
      (
        await pool.query(
          "SELECT score FROM contestant_scores WHERE criterion_id=$1",
          [ids.k1],
        )
      ).rows[0].score,
    ).toBe(0);
    expect(
      (await pool.query("SELECT revision FROM scorecards")).rows[0].revision,
    ).toBe(1);
  });
  it.each(["missing", "extra", "precision", "negative", "spoof"])(
    "rejects %s criterion payloads",
    async (mode) => {
      const scores =
        mode === "missing"
          ? { [ids.k1]: 1 }
          : mode === "extra"
            ? { [ids.k1]: 1, [ids.k2]: 2, [randomUUID()]: 3 }
            : mode === "precision"
              ? { [ids.k1]: 1.234, [ids.k2]: 2 }
              : mode === "negative"
                ? { [ids.k1]: -1, [ids.k2]: 2 }
                : { [randomUUID()]: 1, [ids.k2]: 2 };
      await expect(submit(card({ scores }))).rejects.toThrow();
      expect(
        (await pool.query("SELECT count(*) FROM contestant_scores")).rows[0]
          .count,
      ).toBe("0");
    },
  );
  it("rejects an unassigned or deactivated judge and stale event generation", async () => {
    await pool.query("DELETE FROM round_judges");
    await expect(submit(card())).rejects.toThrow("not assigned");
    await pool.query("UPDATE judges SET active=false");
    await expect(submit(card())).rejects.toThrow("deactivated");
    await expect(submit(card({ generation: randomUUID() }))).rejects.toThrow(
      "changed",
    );
  });
  it("serializes score writes with lock changes", async () => {
    const result = await Promise.allSettled([
      submit(card()),
      setting("is_locked", "true"),
    ]);
    expect(result[1].status).toBe("fulfilled");
    const count = Number(
      (await pool.query("SELECT count(*) FROM contestant_scores")).rows[0]
        .count,
    );
    expect([0, 2]).toContain(count);
    await expect(submit(card({ expected_revision: 1 }))).rejects.toThrow(
      "changed",
    );
  });
  it("never lets an old request through after lock and reopen", async () => {
    const request = card();
    await setting("is_locked", "true");
    await setting("is_locked", "false");
    await expect(submit(request)).rejects.toThrow("changed");
  });
  it("rolls back partially written score rows after a database error", async () => {
    await pool.query(
      `CREATE FUNCTION fail_second_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.criterion_id='${ids.k2}' THEN RAISE EXCEPTION 'test disk failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_test BEFORE INSERT ON contestant_scores FOR EACH ROW EXECUTE FUNCTION fail_second_test()`,
    );
    try {
      await expect(submit(card())).rejects.toThrow("test disk failure");
      expect(
        (await pool.query("SELECT count(*) FROM contestant_scores")).rows[0]
          .count,
      ).toBe("0");
    } finally {
      await pool.query(
        "DROP TRIGGER fail_test ON contestant_scores; DROP FUNCTION fail_second_test()",
      );
    }
  });
});
describe("Administration and recovery", () => {
  it("returns more than 1000 committed scores from a single standings snapshot", async () => {
    await pool.query(
      "INSERT INTO contestants(name,number,sex) SELECT 'Candidate '||n,n+1,'Female' FROM generate_series(1,1205) n",
    );
    await pool.query(
      "INSERT INTO contestant_scores(contestant_id,judge_id,criterion_id,score) SELECT id,$1,$2,5 FROM contestants WHERE number>1",
      [ids.judge, ids.k1],
    );
    const result = await admin("/standings");
    expect(result.status).toBe(200);
    expect(result.body.scores).toHaveLength(1205);
    expect(result.body.standings.overall.rankings).toHaveLength(1205);
  });
  it("blocks definition changes while open and scored rubric deletion", async () => {
    const update = {
      table: "criteria",
      action: "update",
      filters: [["id", "eq", ids.k1]],
      payload: { max_points: 20 },
    };
    expect((await admin("/query", update)).status).toBe(409);
    await submit(card());
    await setting("is_locked", "true");
    expect((await admin("/query", update)).status).toBe(409);
    expect(
      (
        await admin("/query", {
          table: "contestants",
          action: "delete",
          filters: [["id", "eq", ids.contestant]],
        })
      ).status,
    ).toBe(409);
  });
  it("retains standings when a judge is deactivated", async () => {
    await submit(card());
    const before = (await admin("/standings")).body.standings;
    await admin("/query", {
      table: "judges",
      action: "update",
      payload: { active: false },
      filters: [["id", "eq", ids.judge]],
    });
    expect((await admin("/standings")).body.standings).toEqual(before);
  });
  it("keeps the existing per-criterion normalization for unequal maxima", async () => {
    await submit(card({ scores: { [ids.k1]: 10, [ids.k2]: 10 } }));
    const data = await transaction(pool, (db) => snapshot(db), {
      readOnly: true,
    });
    expect(standings(data).overall.rankings[0].totalWeightedScore).toBeCloseTo(
      66.666667,
    );
  });
  it("rolls back an entire multi-operation admin edit", async () => {
    await setting("is_locked", "true");
    const result = await admin("/admin/batch", {
      operations: [
        {
          table: "categories",
          action: "update",
          filters: [["id", "eq", ids.category]],
          payload: { name: "Changed" },
        },
        {
          table: "criteria",
          action: "update",
          filters: [["id", "eq", ids.k1]],
          payload: { max_points: -1 },
        },
      ],
    });
    expect(result.status).toBe(400);
    expect((await pool.query("SELECT name FROM categories")).rows[0].name).toBe(
      "Presentation",
    );
  });
  it("backs up, verifies photos, and restores into another empty database", async () => {
    await submit(card());
    await writeFile(
      join(dataDir, "uploads", "test-photo.png"),
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
    const connection = new URL(config.connectionString);
    connection.pathname = `/${database}`;
    const folder = await backup({
      ...config,
      dataDir,
      connectionString: connection.toString(),
    });
    const manifest = JSON.parse(
      await readFile(join(folder, "manifest.json"), "utf8"),
    );
    expect(await checksums(folder)).toEqual(manifest.files);
    await access(join(folder, "uploads", "test-photo.png"));
    const restored = `mmu_test_restore_${randomUUID().replaceAll("-", "")}`;
    await bootstrap.query(`CREATE DATABASE "${restored}" OWNER tabulation_app`);
    const { run, pgConnection } = await import("../server/backup.js");
    let restoredPool;
    try {
      await run(
        join(config.pgBin, "pg_restore"),
        [
          "--no-owner",
          "--no-acl",
          "--single-transaction",
          "--dbname",
          restored,
          join(folder, "database.dump"),
        ],
        {
          env: {
            ...process.env,
            ...pgConnection(connection.toString()),
            PGDATABASE: restored,
          },
        },
      );
      connection.pathname = `/${restored}`;
      restoredPool = createPool(connection.toString());
      expect(
        (await restoredPool.query("SELECT count(*) FROM contestant_scores"))
          .rows[0].count,
      ).toBe("2");
      expect(
        (await restoredPool.query("SELECT count(*) FROM score_requests"))
          .rows[0].count,
      ).toBe("1");
      expect(
        (await restoredPool.query("SELECT generation FROM event_state")).rows[0]
          .generation,
      ).toBe(state.generation);
      report.backup_restore = "passed";
    } finally {
      await restoredPool?.end();
      await bootstrap.query(`DROP DATABASE "${restored}" WITH (FORCE)`);
    }
  });
  it("serves 50 live streams and commits a 50-judge burst without duplicate scorecards", async () => {
    const judges = [ids.judge];
    for (let i = 1; i < 50; i++) {
      const id = randomUUID();
      judges.push(id);
      await pool.query(
        "INSERT INTO judges(id,name,url_token) VALUES($1,$2,$3)",
        [id, `Judge ${i}`, randomUUID()],
      );
      await pool.query(
        "INSERT INTO round_judges(judge_id,round_id) VALUES($1,$2)",
        [id, ids.round],
      );
    }
    const controllers = judges.map(() => new AbortController());
    const streams = await Promise.all(
      controllers.map((controller) =>
        fetch(`${origin}/api/events`, { signal: controller.signal }),
      ),
    );
    expect(streams.every((r) => r.status === 200)).toBe(true);
    const times = await Promise.all(
      judges.map(async (judge_id) => {
        const token = await issueSession(pool, "judge", judge_id),
          start = performance.now();
        const result = await call("/scorecards", card(), {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect(result.status).toBe(200);
        return performance.now() - start;
      }),
    );
    controllers.forEach((controller) => controller.abort());
    expect(
      (await pool.query("SELECT count(*) FROM scorecards")).rows[0].count,
    ).toBe("50");
    expect(
      (await pool.query("SELECT count(*) FROM contestant_scores")).rows[0]
        .count,
    ).toBe("100");
    times.sort((a, b) => a - b);
    report.burst = {
      clients: 50,
      streams: 50,
      p95_ms: Math.round(times[47]),
      max_ms: Math.round(times[49]),
    };
  });
});
