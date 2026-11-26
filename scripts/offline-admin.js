import { readFile, access, cp } from "node:fs/promises";
import { join, resolve } from "node:path";
import pg from "pg";
import { loadConfig } from "../server/config.js";
import { createPool, migrate } from "../server/db.js";
import { backup, checksums, pgConnection, run } from "../server/backup.js";
import { passwordHash } from "../server/auth.js";
const config = loadConfig(),
  command = process.argv[2];
const pool = createPool(config.connectionString);
try {
  if (command === "check") {
    await migrate(pool);
    const role = (
      await pool.query(
        "SELECT rolsuper,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname=current_user",
      )
    ).rows[0];
    if (Object.values(role).some(Boolean))
      throw new Error(
        "The application database role has excessive privileges.",
      );
    await access("dist/sw.js");
    await access(join(config.pgBin, "pg_dump.exe"));
    const state = (
      await pool.query("SELECT generation,epoch,revision FROM event_state")
    ).rows[0];
    const photos = (
      await pool.query(
        "SELECT photo_url FROM contestants WHERE photo_url IS NOT NULL AND photo_url<>''",
      )
    ).rows;
    for (const photo of photos) {
      if (!/^\/uploads\/[a-f0-9-]+\.(png|jpg|webp)$/.test(photo.photo_url))
        throw new Error("An external or invalid contestant photo remains.");
      await access(join(config.dataDir, photo.photo_url));
    }
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: "offline-postgresql",
          state,
          photos: photos.length,
          https: Boolean(config.cert && config.key),
          lanOrigin: config.lanOrigin || "NOT CONFIGURED",
        },
        null,
        2,
      ),
    );
  } else if (command === "backup") console.log(await backup(config));
  else if (command === "password") {
    const password = process.env.TABULATION_ADMIN_PASSWORD;
    if (!password)
      throw new Error(
        "Set TABULATION_ADMIN_PASSWORD privately before running this command.",
      );
    await pool.query(
      "UPDATE admin_users SET password_hash=$1 WHERE username='admin'",
      [passwordHash(password)],
    );
    await pool.query("DELETE FROM sessions WHERE role='admin'");
    console.log("Admin password changed and admin sessions revoked.");
  } else if (command === "restore") {
    const directory = resolve(process.argv[3] || "");
    const database = process.argv[4];
    if (!/^mmu_restore_[a-z0-9_]+$/.test(database || ""))
      throw new Error(
        "Restore requires a new database name beginning mmu_restore_. Existing databases are never overwritten.",
      );
    const manifest = JSON.parse(
      await readFile(join(directory, "manifest.json"), "utf8"),
    );
    const actual = await checksums(directory);
    if (
      Object.keys(actual).length !== Object.keys(manifest.files).length ||
      Object.entries(manifest.files).some(
        ([file, digest]) => actual[file] !== digest,
      )
    )
      throw new Error("Backup checksum verification failed.");
    const admin = new pg.Client(
      JSON.parse(
        await readFile(join(config.dataDir, "database-bootstrap.json"), "utf8"),
      ),
    );
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE "${database}" OWNER tabulation_app`);
    } finally {
      await admin.end();
    }
    const env = {
      ...process.env,
      ...pgConnection(config.connectionString),
      PGDATABASE: database,
    };
    await run(
      join(config.pgBin, "pg_restore"),
      [
        "--no-owner",
        "--no-acl",
        "--single-transaction",
        "--dbname",
        database,
        join(directory, "database.dump"),
      ],
      { env },
    );
    const photoDir = join(config.dataDir, `restored-${database}`, "uploads");
    await cp(join(directory, "uploads"), photoDir, { recursive: true });
    await cp(
      join(config.dataDir, "database-bootstrap.json"),
      join(config.dataDir, `restored-${database}`, "database-bootstrap.json"),
    );
    console.log(
      `Restored and checksum-verified into ${database}. Photos: ${photoDir}. Live configuration is unchanged. Stop the old host before selecting a restored database.`,
    );
  } else throw new Error("Use check, backup, restore, or password.");
} finally {
  await pool.end();
}
