// Read-only cloud export; local import is allowed only into an empty event.
import { mkdir, writeFile, readFile, access, copyFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { randomUUID } from "node:crypto";
import { loadConfig } from "../server/config.js";
import { createPool, transaction } from "../server/db.js";
import { tables, columns, snapshot, standings, audit } from "../server/data.js";
import { checksums } from "../server/backup.js";
import { hash } from "../server/auth.js";

const mode = process.argv[2];
if (mode === "export") {
  process.loadEnvFile(".env");
  const origin = new URL(process.env.VITE_SUPABASE_URL);
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  const destination = resolve(
    process.argv[3] || `.cache/source-export-${Date.now()}`,
  );
  await mkdir(join(destination, "uploads"), { recursive: true });
  const data = {};
  for (const table of tables) {
    data[table] = [];
    for (let offset = 0; ; offset += 1000) {
      const url = new URL(`/rest/v1/${table}`, origin);
      url.searchParams.set("select", "*");
      url.searchParams.set("order", table === "settings" ? "key" : "id");
      const response = await fetch(url, {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Range: `${offset}-${offset + 999}`,
          Prefer: "count=exact",
        },
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok)
        throw new Error(
          `Cannot export ${table}: HTTP ${response.status}. Source remains unchanged.`,
        );
      const rows = await response.json();
      data[table].push(...rows);
      const total = Number(
        response.headers.get("content-range")?.split("/")[1],
      );
      if (
        (Number.isFinite(total) && data[table].length >= total) ||
        !rows.length
      )
        break;
      if (rows.length < 1000 && !Number.isFinite(total)) break;
    }
    console.log(`${table}: ${data[table].length}`);
  }
  const photos = {};
  for (const contestant of data.contestants)
    if (contestant.photo_url) {
      if (photos[contestant.photo_url]) continue;
      const url = new URL(contestant.photo_url, origin);
      if (url.origin !== origin.origin || url.protocol !== "https:")
        throw new Error(
          `Contestant ${contestant.id} has an external photo. Supply that photo on offline media before import.`,
        );
      const response = await fetch(url, {
        signal: AbortSignal.timeout(30000),
        redirect: "error",
      });
      if (!response.ok)
        throw new Error(
          `Photo download failed for contestant ${contestant.id}: HTTP ${response.status}`,
        );
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 5 * 1024 * 1024)
        throw new Error("A source photo exceeds the local 5 MB limit.");
      const ext = bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        ? "png"
        : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
          ? "jpg"
          : bytes.toString("ascii", 0, 4) === "RIFF" &&
              bytes.toString("ascii", 8, 12) === "WEBP"
            ? "webp"
            : null;
      if (!ext)
        throw new Error(
          `Unsupported source photo format for contestant ${contestant.id}. Convert the original to PNG/JPEG/WebP before import.`,
        );
      const filename = `${randomUUID()}.${ext}`;
      await writeFile(join(destination, "uploads", filename), bytes);
      photos[contestant.photo_url] = `/uploads/${filename}`;
    }
  await writeFile(
    join(destination, "event.json"),
    JSON.stringify({
      format: 1,
      exported_at: new Date().toISOString(),
      source: origin.origin,
      data,
      photos,
    }),
  );
  await writeFile(
    join(destination, "manifest.json"),
    JSON.stringify({ format: 1, files: await checksums(destination) }, null, 2),
  );
  console.log(
    `Read-only source export saved: ${destination}. Freeze cloud scoring and repeat the export if anyone changes the source before cutover.`,
  );
} else if (mode === "import") {
  const config = loadConfig(),
    directory = resolve(process.argv[3] || "");
  const manifest = JSON.parse(
    await readFile(join(directory, "manifest.json"), "utf8"),
  );
  const actual = await checksums(directory);
  if (
    Object.keys(manifest.files).length !== Object.keys(actual).length ||
    Object.entries(manifest.files).some(
      ([path, digest]) => actual[path] !== digest,
    )
  )
    throw new Error("Source export checksum verification failed.");
  const event = JSON.parse(
    await readFile(join(directory, "event.json"), "utf8"),
  );
  if (
    event.format !== 1 ||
    tables.some((table) => !Array.isArray(event.data[table]))
  )
    throw new Error("Incomplete event export.");
  await mkdir(join(config.dataDir, "uploads"), { recursive: true });
  for (const path of Object.values(event.photos)) {
    const name = path.slice("/uploads/".length);
    await access(join(directory, "uploads", name));
    await copyFile(
      join(directory, "uploads", name),
      join(config.dataDir, "uploads", name),
    );
  }
  const pool = createPool(config.connectionString);
  try {
    const report = await transaction(pool, async (db) => {
      await db.query("SELECT * FROM event_state WHERE id=true FOR UPDATE");
      for (const table of tables.filter((t) => t !== "settings"))
        if ((await db.query(`SELECT 1 FROM ${table} LIMIT 1`)).rowCount)
          throw new Error(
            "Import refused: the local event already contains data. Nothing was replaced.",
          );
      await db.query("DELETE FROM settings");
      const counts = {};
      for (const table of tables) {
        for (const input of event.data[table]) {
          const row = Object.fromEntries(
            Object.entries(input).filter(([key]) =>
              columns[table].split(" ").includes(key),
            ),
          );
          if (table === "contestants" && row.photo_url) {
            if (!event.photos[row.photo_url])
              throw new Error("Photo manifest is incomplete.");
            row.photo_url = event.photos[row.photo_url];
          }
          const keys = Object.keys(row);
          await db.query(
            `INSERT INTO ${table}(${keys.map((key) => `"${key}"`).join(",")}) VALUES(${keys.map((_, index) => `$${index + 1}`).join(",")})`,
            Object.values(row),
          );
        }
        counts[table] = Number(
          (await db.query(`SELECT count(*) FROM ${table}`)).rows[0].count,
        );
        if (counts[table] !== event.data[table].length)
          throw new Error(`Count mismatch: ${table}`);
      }
      await db.query(
        "INSERT INTO settings(key,value) VALUES('is_locked','true') ON CONFLICT(key) DO UPDATE SET value='true'",
      );
      await db.query(
        "INSERT INTO settings(key,value) VALUES('scores_visible','false') ON CONFLICT(key) DO NOTHING",
      );
      await db.query(
        "INSERT INTO scorecards(judge_id,contestant_id,round_id,revision) SELECT s.judge_id,s.contestant_id,c.round_id,1 FROM contestant_scores s JOIN criteria cr ON cr.id=s.criterion_id JOIN categories c ON c.id=cr.category_id GROUP BY s.judge_id,s.contestant_id,c.round_id",
      );
      const rows = (
        await db.query(
          "SELECT id,score::text FROM contestant_scores ORDER BY id",
        )
      ).rows;
      const original = event.data.contestant_scores;
      for (const row of rows)
        if (
          Number(row.score) !==
          Number(original.find((r) => r.id === row.id)?.score)
        )
          throw new Error("Imported score differs from its source.");
      const data = await snapshot(db);
      const localStandings = standings(data);
      await audit(db, "migration", "event.import", {
        source: event.source,
        counts,
        exported_at: event.exported_at,
        digest: hash(JSON.stringify(event.data)),
      });
      return {
        counts,
        scores_verified: rows.length,
        photos: Object.keys(event.photos).length,
        overall: localStandings.overall.rankings.map((r) => ({
          id: r.contestant.id,
          total: r.totalWeightedScore,
        })),
        locked_for_review: true,
      };
    });
    await writeFile(
      join(directory, "import-report.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await pool.end();
  }
} else
  throw new Error(
    "Use: node scripts/migrate-event.js export [directory] OR import <directory>",
  );
