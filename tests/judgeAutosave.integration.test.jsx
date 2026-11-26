import {
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
  describe,
  it,
  expect,
} from "vitest";
import { act, renderHook, waitFor, cleanup } from "@testing-library/react";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { loadConfig } from "../server/config.js";
import { createPool } from "../server/db.js";
import { createApp } from "../server/app.js";
import useJudgeWorkspace from "@/hooks/useJudgeWorkspace";

const config = loadConfig(),
  database = `mmu_autosave_test_${randomUUID().replaceAll("-", "")}`;
const nativeFetch = globalThis.fetch;
let pool,
  bootstrap,
  server,
  app,
  origin,
  token,
  ids,
  dropResponse,
  scoreRequests,
  offline,
  holdResponse;
const passed = [];
beforeAll(async () => {
  bootstrap = new pg.Client(
    JSON.parse(
      await readFile(join(config.dataDir, "database-bootstrap.json"), "utf8"),
    ),
  );
  await bootstrap.connect();
  await bootstrap.query(`CREATE DATABASE "${database}" OWNER tabulation_app`);
  const connection = new URL(config.connectionString);
  connection.pathname = `/${database}`;
  pool = createPool(connection.toString());
  // Apply the real schema by filesystem path: jsdom's Vite transform treats
  // new URL(..., import.meta.url) in the production migration loader as an asset.
  await pool.query(
    await readFile(resolve("database/local/001_initial.sql"), "utf8"),
  );
  const dataDir = resolve(".cache", database);
  await mkdir(join(dataDir, "uploads"), { recursive: true });
  app = createApp({
    ...config,
    connectionString: connection.toString(),
    dataDir,
    pool,
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  origin = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => {
  await pool.query(
    "TRUNCATE judges,contestants,rounds,settings RESTART IDENTITY CASCADE",
  );
  await pool.query(
    "UPDATE event_state SET generation=gen_random_uuid(),epoch=1,rubric_revision=1,revision=1",
  );
  ids = {
    judge: randomUUID(),
    round: randomUUID(),
    category: randomUUID(),
    k1: randomUUID(),
    k2: randomUUID(),
    c1: randomUUID(),
    c2: randomUUID(),
  };
  token = randomUUID();
  dropResponse = false;
  offline = false;
  holdResponse = null;
  scoreRequests = 0;
  await pool.query(
    "INSERT INTO judges(id,name,url_token) VALUES($1,'Autosave test judge',$2)",
    [ids.judge, token],
  );
  await pool.query(
    "INSERT INTO contestants(id,name,number,sex) VALUES($1,'Male One',1,'Male'),($2,'Male Two',2,'Male')",
    [ids.c1, ids.c2],
  );
  await pool.query(
    "INSERT INTO rounds(id,name,order_index,judge_target) VALUES($1,'Test round',1,1)",
    [ids.round],
  );
  await pool.query(
    "INSERT INTO categories(id,round_id,name,percentage) VALUES($1,$2,'Test category',100)",
    [ids.category, ids.round],
  );
  await pool.query(
    "INSERT INTO criteria(id,category_id,name,max_points,order_index) VALUES($1,$3,'First criterion',40,1),($2,$3,'Second criterion',60,2)",
    [ids.k1, ids.k2, ids.category],
  );
  await pool.query(
    "INSERT INTO round_judges(judge_id,round_id) VALUES($1,$2)",
    [ids.judge, ids.round],
  );
  await pool.query(
    "INSERT INTO settings(key,value) VALUES('active_round_id',$1),('is_locked','false'),('scores_visible','false')",
    [ids.round],
  );
  globalThis.EventSource = class {
    close() {}
  };
  globalThis.fetch = async (path, options) => {
    if (!String(path).startsWith("/api/"))
      throw new Error(
        "Integration traffic must stay on the isolated test server.",
      );
    if (offline) throw new TypeError("Simulated disconnected judge device");
    if (path === "/api/scorecards") scoreRequests++;
    const response = await nativeFetch(`${origin}${path}`, options);
    if (path === "/api/scorecards" && response.ok && holdResponse) {
      const pause = holdResponse;
      holdResponse = null;
      await pause;
    }
    if (path === "/api/scorecards" && response.ok && dropResponse) {
      dropResponse = false;
      throw new TypeError(
        "Simulated lost acknowledgment after PostgreSQL commit",
      );
    }
    return response;
  };
});
afterEach(() => {
  cleanup();
  globalThis.fetch = nativeFetch;
});
afterAll(async () => {
  cleanup();
  app?.locals.close();
  server?.closeAllConnections();
  if (server) await new Promise((done) => server.close(done));
  await pool?.end();
  if (bootstrap) {
    await bootstrap.query(`DROP DATABASE "${database}" WITH (FORCE)`);
    await bootstrap.end();
  }
  await writeFile(
    ".cache/judge-autosave-integration.json",
    JSON.stringify(
      { database: "isolated disposable PostgreSQL", checks: passed },
      null,
      2,
    ),
  );
});
const ready = async () => {
  const hook = renderHook(() => useJudgeWorkspace(token));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  expect(hook.result.current.judge?.id).toBe(ids.judge);
  return hook;
};
const rows = async () =>
  (await pool.query("SELECT * FROM contestant_scores ORDER BY criterion_id"))
    .rows;
describe("Judge autosave through the real API and PostgreSQL", () => {
  it("never sends the previous judge's remaining drafts under a newly selected judge", async () => {
    const secondJudge = randomUUID(),
      secondToken = randomUUID();
    await pool.query(
      "INSERT INTO judges(id,name,url_token) VALUES($1,'Second judge',$2)",
      [secondJudge, secondToken],
    );
    await pool.query(
      "INSERT INTO round_judges(judge_id,round_id) VALUES($1,$2)",
      [secondJudge, ids.round],
    );
    const hook = renderHook(({ link }) => useJudgeWorkspace(link), {
      initialProps: { link: token },
    });
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    act(() => hook.result.current.setValue(ids.k1, "7"));
    act(() => hook.result.current.setSelectedId(ids.c2));
    act(() => hook.result.current.setValue(ids.k1, "11"));
    let resume;
    holdResponse = new Promise((resolve) => {
      resume = resolve;
    });
    try {
      await waitFor(async () => expect(await rows()).toHaveLength(1), {
        timeout: 6000,
      });
      hook.rerender({ link: secondToken });
      await waitFor(() =>
        expect(hook.result.current.judge?.id).toBe(secondJudge),
      );
      await act(async () => resume());
      expect((await rows()).every((row) => row.judge_id === ids.judge)).toBe(
        true,
      );
      hook.rerender({ link: token });
      await waitFor(() =>
        expect(hook.result.current.judge?.id).toBe(ids.judge),
      );
      await waitFor(async () => expect(await rows()).toHaveLength(2), {
        timeout: 6000,
      });
      expect((await rows()).every((row) => row.judge_id === ids.judge)).toBe(
        true,
      );
      passed.push("judge switching preserves submission ownership");
    } finally {
      resume?.();
    }
  });
  it("keeps previous confirmed criteria through successive automatic edits", async () => {
    const hook = await ready();
    act(() => hook.result.current.setValue(ids.k1, "11.5"));
    await waitFor(
      () => expect(hook.result.current.criterionStates[ids.k1]).toBe("saved"),
      { timeout: 6000 },
    );
    act(() => hook.result.current.setValue(ids.k2, "42"));
    await waitFor(
      () => expect(hook.result.current.criterionStates[ids.k2]).toBe("saved"),
      { timeout: 6000 },
    );
    expect(
      (await rows()).find((row) => row.criterion_id === ids.k1).score,
    ).toBe(11.5);
    act(() => hook.result.current.setValue(ids.k1, "12.25"));
    await waitFor(
      () => expect(hook.result.current.criterionStates[ids.k1]).toBe("saved"),
      { timeout: 6000 },
    );
    expect(
      (await rows()).find((row) => row.criterion_id === ids.k2).score,
    ).toBe(42);
    expect(
      (await pool.query("SELECT revision FROM scorecards")).rows[0].revision,
    ).toBe(3);
    passed.push("successive autosaves preserve other criteria");
  });
  it("retains a disconnected submission through remount and sends it on reconnection", async () => {
    const hook = await ready();
    offline = true;
    act(() => hook.result.current.setValue(ids.k1, "21"));
    await waitFor(() => expect(hook.result.current.pending).toBe(true), {
      timeout: 6000,
    });
    await waitFor(() => expect(hook.result.current.saveError).toBeTruthy());
    expect(await rows()).toHaveLength(0);
    hook.unmount();
    offline = false;
    const reloaded = await ready();
    await waitFor(
      () =>
        expect(reloaded.result.current.criterionStates[ids.k1]).toBe("saved"),
      { timeout: 6000 },
    );
    expect((await rows())[0].score).toBe(21);
    expect(
      (await pool.query("SELECT count(*) FROM score_requests")).rows[0].count,
    ).toBe("1");
    passed.push("disconnected outbox survives reload and reconnects");
  });
  it("commits an explicit zero before the other criterion is entered and survives a page remount", async () => {
    const hook = await ready();
    act(() => hook.result.current.setValue(ids.k1, "0"));
    await waitFor(async () => expect(await rows()).toHaveLength(1), {
      timeout: 6000,
    });
    await waitFor(() =>
      expect(hook.result.current.criterionStates[ids.k1]).toBe("saved"),
    );
    expect((await rows())[0].score).toBe(0);
    expect(hook.result.current.complete).toBe(false);
    hook.unmount();
    const reloaded = await ready();
    expect(reloaded.result.current.values[ids.k1]).toBe("0");
    expect(
      (await pool.query("SELECT count(*) FROM score_requests")).rows[0].count,
    ).toBe("1");
    passed.push("partial zero autosave and reload");
  });
  it("saves the latest edit to its original contestant even after selection changes", async () => {
    const hook = await ready();
    act(() => {
      hook.result.current.setValue(ids.k1, "12");
      hook.result.current.setValue(ids.k1, "17.25");
      hook.result.current.setSelectedId(ids.c2);
    });
    await waitFor(async () => expect(await rows()).toHaveLength(1), {
      timeout: 6000,
    });
    expect((await rows())[0].contestant_id).toBe(ids.c1);
    expect((await rows())[0].score).toBe(17.25);
    expect(hook.result.current.contestant.id).toBe(ids.c2);
    await waitFor(() => expect(hook.result.current.saving).toBe(false));
    passed.push("rapid edit and contestant change isolation");
  });
  it("reconciles a lost acknowledgment without duplicating a committed score request", async () => {
    const hook = await ready();
    dropResponse = true;
    act(() => hook.result.current.setValue(ids.k1, "9.5"));
    await waitFor(() => expect(scoreRequests).toBeGreaterThanOrEqual(2), {
      timeout: 8000,
    });
    await waitFor(() =>
      expect(hook.result.current.criterionStates[ids.k1]).toBe("saved"),
    );
    expect((await rows())[0].score).toBe(9.5);
    expect(
      (await pool.query("SELECT count(*) FROM score_requests")).rows[0].count,
    ).toBe("1");
    expect(
      (await pool.query("SELECT revision FROM scorecards")).rows[0].revision,
    ).toBe(1);
    passed.push("lost acknowledgment idempotent recovery");
  });
  it("retains a draft for review if scoring locks before the automatic save", async () => {
    const hook = await ready();
    act(() => hook.result.current.setValue(ids.k1, "15"));
    await pool.query("UPDATE settings SET value='true' WHERE key='is_locked'");
    await waitFor(() => expect(hook.result.current.needsReview).toBe(true), {
      timeout: 6000,
    });
    expect(await rows()).toHaveLength(0);
    expect(hook.result.current.values[ids.k1]).toBe("15");
    passed.push("lock rejection preserves device draft");
  });
});
