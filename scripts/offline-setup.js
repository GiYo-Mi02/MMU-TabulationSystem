import { mkdir, writeFile, readFile, unlink, access } from "node:fs/promises";
import { join, resolve } from "node:path";
import pg from "pg";
import { run } from "../server/backup.js";
import { newToken, passwordHash } from "../server/auth.js";
import { createPool, migrate } from "../server/db.js";

const args = process.argv.slice(2);
const option = (key, fallback) =>
  args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
const dataDir = resolve(
  option(
    "--data-dir",
    `${process.env.LOCALAPPDATA || process.env.HOME}/MMUTabulation`,
  ),
);
const pgBin = option(
  "--pg-bin",
  process.env.PG_BIN || "C:/Program Files/PostgreSQL/18/bin",
);
const pgPort = Number(option("--pg-port", "5544"));
try {
  await access(".env.offline");
  throw new Error(
    ".env.offline already exists. Setup will not replace its database or credentials.",
  );
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
try {
  await access(join(dataDir, "postgres", "PG_VERSION"));
  throw new Error(
    "A database cluster already exists here. Preserve it and use its existing configuration.",
  );
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
await mkdir(dataDir, { recursive: true });
if (process.platform === "win32") {
  const who = await run("whoami", []);
  await run("icacls", [
    dataDir,
    "/inheritance:r",
    "/grant:r",
    `${who}:(OI)(CI)F`,
  ]);
}
const bootstrapPassword = newToken(),
  appPassword = newToken();
await writeFile(
  join(dataDir, "database-bootstrap.json"),
  JSON.stringify({
    host: "127.0.0.1",
    port: pgPort,
    user: "tabulation_bootstrap",
    password: bootstrapPassword,
    database: "postgres",
  }),
  { mode: 0o600, flag: "wx" },
);
const pwfile = join(dataDir, "init-password.tmp");
await writeFile(pwfile, bootstrapPassword, { mode: 0o600, flag: "wx" });
try {
  await run(join(pgBin, "initdb"), [
    "-D",
    join(dataDir, "postgres"),
    "-U",
    "tabulation_bootstrap",
    "-A",
    "scram-sha-256",
    "--pwfile",
    pwfile,
    "--encoding=UTF8",
    "--locale=C",
  ]);
} finally {
  await unlink(pwfile);
}
const conf = join(dataDir, "postgres", "postgresql.conf");
await writeFile(
  conf,
  (await readFile(conf, "utf8")) +
    `\nlisten_addresses = '127.0.0.1'\nport = ${pgPort}\nmax_connections = 40\n`,
);
await run(join(pgBin, "pg_ctl"), [
  "start",
  "-D",
  join(dataDir, "postgres"),
  "-l",
  join(dataDir, "postgres.log"),
  "-w",
]);
const admin = new pg.Client({
  host: "127.0.0.1",
  port: pgPort,
  database: "postgres",
  user: "tabulation_bootstrap",
  password: bootstrapPassword,
});
await admin.connect();
try {
  await admin.query(
    `CREATE ROLE tabulation_app LOGIN PASSWORD '${appPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE`,
  );
  await admin.query("CREATE DATABASE mmu_tabulation OWNER tabulation_app");
} finally {
  await admin.end();
}
const connectionString = `postgresql://tabulation_app:${appPassword}@127.0.0.1:${pgPort}/mmu_tabulation`;
const pool = createPool(connectionString);
const adminPassword = `MMU-${newToken().slice(0, 20)}`;
try {
  await migrate(pool);
  await pool.query(
    "INSERT INTO admin_users(username,password_hash) VALUES('admin',$1)",
    [passwordHash(adminPassword)],
  );
} finally {
  await pool.end();
}
await mkdir(join(dataDir, "uploads"), { recursive: true });
await writeFile(
  join(dataDir, "administrator.txt"),
  `Local tabulation administrator\nUsername: admin\nPassword: ${adminPassword}\n\nKeep this file private. This password is not sent to Supabase.\n`,
  { mode: 0o600, flag: "wx" },
);
await writeFile(
  ".env.offline",
  `DATABASE_URL=${connectionString}\nTABULATION_DATA_DIR=${dataDir.replaceAll("\\", "/")}\nPG_BIN=${pgBin.replaceAll("\\", "/")}\nMANAGED_PG=true\nPORT=3000\nHOST=0.0.0.0\nLAN_ORIGIN=\n`,
  { mode: 0o600, flag: "wx" },
);
console.log(
  `Created isolated PostgreSQL on loopback port ${pgPort}. Existing PostgreSQL services were not modified.\nData: ${dataDir}\nAdmin credentials: ${join(dataDir, "administrator.txt")}\nNext: npm run offline:prepare, then npm run offline`,
);
