import { createServer as httpServer } from "node:http";
import { createServer as httpsServer } from "node:https";
import { readFile, mkdir } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { loadConfig } from "./config.js";
import { createPool, migrate } from "./db.js";
import { createApp } from "./app.js";
import { run } from "./backup.js";
import { backup } from "./backup.js";
import { join } from "node:path";

const config = loadConfig();
if (process.env.MANAGED_PG === "true") {
  try {
    await run(join(config.pgBin, "pg_ctl"), ["status", "-D", config.pgDataDir]);
  } catch {
    await run(join(config.pgBin, "pg_ctl"), [
      "start",
      "-D",
      config.pgDataDir,
      "-l",
      join(config.dataDir, "postgres.log"),
      "-w",
    ]);
  }
}
await mkdir(join(config.dataDir, "uploads"), { recursive: true });
const pool = createPool(config.connectionString);
await migrate(pool);
let backupBusy = false;
const backupTimer = setInterval(async () => {
  if (backupBusy) return;
  backupBusy = true;
  try {
    console.log(`Automatic backup: ${await backup(config)}`);
  } catch (error) {
    console.error("AUTOMATIC BACKUP FAILED:", error.message);
  } finally {
    backupBusy = false;
  }
}, 300000);
backupTimer.unref();
const secure = Boolean(config.cert && config.key);
const app = createApp({ ...config, pool, secure });
const server = secure
  ? httpsServer(
      { cert: await readFile(config.cert), key: await readFile(config.key) },
      app,
    )
  : httpServer(app);
server.keepAliveTimeout = 65000;
server.on("error", (error) => {
  console.error(
    error.code === "EADDRINUSE"
      ? `Port ${config.port} is occupied. Stop the verified old tabulation process or choose PORT in .env.offline.`
      : error.message,
  );
  process.exit(1);
});
server.listen(config.port, config.host, () => {
  console.log(
    `Offline tabulation: ${secure ? "https" : "http"}://localhost:${config.port}/admin`,
  );
  for (const network of Object.values(networkInterfaces()).flat())
    if (network.family === "IPv4" && !network.internal)
      console.log(
        `Network: ${secure ? "https" : "http"}://${network.address}:${config.port}`,
      );
  if (!secure)
    console.log(
      "LAN HTTP supports connected scoring. Configure trusted HTTPS for offline reloads on judge devices.",
    );
  if (!config.lanOrigin)
    console.log(
      "Set LAN_ORIGIN in .env.offline to the address judges will use.",
    );
});
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(backupTimer);
  app.locals.close();
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
