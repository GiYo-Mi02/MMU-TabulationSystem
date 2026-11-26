// Disposable same-computer cold-start rehearsal; never uses the imported event.
import { cp, mkdir, readFile, writeFile, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { run } from "../server/backup.js";
const bundle = resolve(process.argv[2] || "");
const manifest = JSON.parse(
  await readFile(join(bundle, "manifest.json"), "utf8"),
);
if (manifest.format !== 1) throw new Error("Select a prepared offline bundle.");
const directory = await mkdtemp(join(tmpdir(), "MMU-bundle-rehearsal-"));
const appDir = join(directory, "app"),
  dataDir = join(directory, "data");
await cp(bundle, appDir, { recursive: true });
const freePort = () =>
  new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolvePromise(port));
    });
  });
const pgPort = await freePort(),
  port = await freePort(),
  node = join(appDir, "runtime", "node.exe"),
  pgBin = join(appDir, "runtime", "postgresql", "bin");
const origin = `http://127.0.0.1:${port}`;
let processHandle,
  log = "";
const start = async () => {
  processHandle = spawn(node, ["server/index.js"], {
    cwd: appDir,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  processHandle.stdout.on("data", (data) => {
    log += data;
  });
  processHandle.stderr.on("data", (data) => {
    log += data;
  });
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(`${origin}/api/health`, {
        signal: AbortSignal.timeout(500),
      });
      if (response.ok) return;
    } catch {
      /* Wait for the isolated local server. */
    }
    if (processHandle.exitCode !== null)
      throw new Error(`Bundle server exited: ${log}`);
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
  }
  throw new Error(`Bundle server did not become healthy: ${log}`);
};
const stop = async () => {
  if (processHandle && processHandle.exitCode === null) {
    const exited = new Promise((resolvePromise) =>
      processHandle.once("exit", resolvePromise),
    );
    processHandle.kill();
    await exited;
  }
};
let cookie, judgeToken;
const api = async (path, body, judge = false) => {
  const response = await fetch(`${origin}/api${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(judge
        ? { Authorization: `Bearer ${judgeToken}` }
        : cookie
          ? { Cookie: cookie }
          : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(`${path}: ${response.status} ${data.error?.message}`);
  if (path === "/admin/login")
    cookie = response.headers.get("set-cookie").split(";")[0];
  return data;
};
try {
  await run(
    node,
    [
      "scripts/offline-setup.js",
      "--data-dir",
      dataDir,
      "--pg-bin",
      pgBin,
      "--pg-port",
      String(pgPort),
    ],
    { cwd: appDir },
  );
  let env = await readFile(join(appDir, ".env.offline"), "utf8");
  env = env
    .replace(/^PORT=.*$/m, `PORT=${port}`)
    .replace(/^HOST=.*$/m, "HOST=127.0.0.1");
  await writeFile(join(appDir, ".env.offline"), env);
  await start();
  const credential = await readFile(join(dataDir, "administrator.txt"), "utf8");
  await api("/admin/login", {
    username: "admin",
    password: credential.match(/^Password: (.+)$/m)[1],
  });
  const insert = async (table, payload) =>
    (
      await api("/query", {
        table,
        action: "insert",
        payload,
        single: "required",
      })
    ).data;
  const round = await insert("rounds", {
    name: "Rehearsal",
    order_index: 1,
    judge_target: 1,
  });
  const contestant = await insert("contestants", {
    name: "Rehearsal candidate",
    number: 1,
    sex: "Female",
  });
  const judge = await insert("judges", { name: "Rehearsal judge" });
  await api("/admin/category", {
    name: "Performance",
    percentage: 100,
    round_id: round.id,
    criteria: [{ name: "Delivery", max_points: 100 }],
  });
  await api("/admin/assignments", {
    kind: "round",
    judge_id: judge.id,
    ids: [round.id],
  });
  await api("/query", {
    table: "settings",
    action: "upsert",
    onConflict: "key",
    payload: { key: "active_round_id", value: round.id },
  });
  await api("/query", {
    table: "settings",
    action: "upsert",
    onConflict: "key",
    payload: { key: "is_locked", value: "false" },
  });
  judgeToken = (await api("/judge/session", { token: judge.url_token })).token;
  const workspace = await api("/judge/workspace", undefined, true);
  const criterion = workspace.categories[0].criteria[0];
  const request = {
    request_id: randomUUID(),
    generation: workspace.state.generation,
    epoch: workspace.state.epoch,
    rubric_revision: workspace.state.rubric_revision,
    round_id: round.id,
    contestant_id: contestant.id,
    expected_revision: 0,
    scores: { [criterion.id]: 87.5 },
  };
  const receipt = await api("/scorecards", request, true);
  await stop();
  await start();
  const after = await api("/standings");
  if (after.scores.length !== 1 || after.scores[0].score !== 87.5)
    throw new Error("Committed score did not survive bundle API restart.");
  const retry = await api("/scorecards", request, true);
  if (
    retry.request_id !== receipt.request_id ||
    retry.revision !== receipt.revision
  )
    throw new Error("Receipt changed after restart.");
  const result = {
    bundle,
    prepared_in: directory,
    bundled_node: await run(node, ["--version"]),
    bundled_postgresql: await run(join(pgBin, "postgres"), ["--version"]),
    cold_setup_without_package_install: true,
    admin_setup_and_scoring: true,
    api_restart_preserves_scores: true,
    retry_after_restart_is_idempotent: true,
    physical_spare_host_rehearsal: false,
  };
  await mkdir(".cache", { recursive: true });
  await writeFile(
    ".cache/bundle-rehearsal.json",
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result, null, 2));
} finally {
  await stop();
  try {
    await run(join(pgBin, "pg_ctl"), [
      "stop",
      "-D",
      join(dataDir, "postgres"),
      "-m",
      "fast",
      "-w",
    ]);
  } catch {
    /* Preserve test files for diagnosis when setup failed. */
  }
}
