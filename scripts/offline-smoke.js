import { readFile, writeFile } from "node:fs/promises";
import { loadConfig } from "../server/config.js";
const config = loadConfig(),
  origin = process.env.TABULATION_TEST_ORIGIN || "http://127.0.0.1:3000";
const credentials = await readFile(
  `${config.dataDir}/administrator.txt`,
  "utf8",
);
const password = credentials.match(/^Password: (.+)$/m)?.[1];
const api = async (path, options = {}) => {
  const response = await fetch(`${origin}/api${path}`, options);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return { response, data: await response.json() };
};
const health = await api("/health");
const login = await api("/admin/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "admin", password }),
});
const cookie = login.response.headers.get("set-cookie").split(";")[0];
const headers = { Cookie: cookie };
const local = (await api("/standings", { headers })).data;
const source = JSON.parse(
  await readFile(".cache/cloud-source/event.json", "utf8"),
);
if (local.scores.length !== source.data.contestant_scores.length)
  throw new Error("Live imported score count mismatch.");
const old = new Map(source.data.contestant_scores.map((row) => [row.id, row]));
for (const row of local.scores)
  if (
    Number(row.score) !== Number(old.get(row.id)?.score) ||
    ["judge_id", "contestant_id", "criterion_id"].some(
      (field) => row[field] !== old.get(row.id)?.[field],
    )
  )
    throw new Error("Live score differs from source.");
let photos = 0;
for (const contestant of local.contestants)
  if (contestant.photo_url) {
    const image = await fetch(`${origin}${contestant.photo_url}`);
    if (!image.ok || !image.headers.get("content-type")?.startsWith("image/"))
      throw new Error("Live local photo is unavailable.");
    photos++;
  }
const judgeRows = (
  await api("/query", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ table: "judges" }),
  })
).data.data;
const session = (
  await api("/judge/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: judgeRows[0].url_token }),
  })
).data;
const workspace = (
  await api("/judge/workspace", {
    headers: { Authorization: `Bearer ${session.token}` },
  })
).data;
if (JSON.stringify(workspace).includes("url_token"))
  throw new Error("Judge workspace exposed a link token.");
const publicResult = (await api("/standings?public=true")).data;
if (
  publicResult.settings.scores_visible !== "true" &&
  publicResult.standings.overall.rankings.length
)
  throw new Error("Hidden results leaked.");
const routes = [
  "/admin",
  "/admin/competition",
  "/admin/contestants",
  "/admin/judges",
  "/admin/settings",
  "/admin/assistance",
  "/admin/results",
  "/admin/leaderboard",
  "/leaderboard",
  "/ranking",
  `/judge/${judgeRows[0].url_token}`,
];
for (const path of routes) {
  const page = await fetch(`${origin}${path}`);
  if (!page.ok || !(await page.text()).includes('id="root"'))
    throw new Error("Direct app route failed.");
}
const worker = await (await fetch(`${origin}/sw.js`)).text();
const assets = JSON.parse(worker.match(/const ASSETS=(\[[^;]+\]);/)[1]);
for (const path of assets) {
  if (!path.startsWith("/") || !(await fetch(`${origin}${path}`)).ok)
    throw new Error("An offline shell asset is unavailable.");
}
await api("/admin/logout", { method: "POST", headers });
const result = {
  health: health.data.mode,
  contestants: local.contestants.length,
  judges: judgeRows.length,
  score_values_verified: local.scores.length,
  photos_verified: photos,
  direct_routes: routes.length,
  local_shell_assets: assets.length,
  scoring_locked: local.settings.is_locked === "true",
  public_visibility_enforced: true,
  browser_visual_review: "unavailable",
};
await writeFile(
  ".cache/runtime-validation.json",
  JSON.stringify(result, null, 2),
);
console.log(JSON.stringify(result, null, 2));
