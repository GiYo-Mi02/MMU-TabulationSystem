import { resolve } from "node:path";
import { existsSync } from "node:fs";
export function loadConfig() {
  if (existsSync(".env.offline")) process.loadEnvFile(".env.offline");
  const pgBin = process.env.PG_BIN || "C:/Program Files/PostgreSQL/18/bin";
  const dataDir = resolve(
    process.env.TABULATION_DATA_DIR ||
      `${process.env.LOCALAPPDATA || process.env.HOME}/MMUTabulation`,
  );
  return {
    pgBin,
    dataDir,
    pgDataDir: process.env.PG_DATA_DIR || resolve(dataDir, "postgres"),
    connectionString: process.env.DATABASE_URL,
    port: Number(process.env.PORT || 3000),
    host: process.env.HOST || "0.0.0.0",
    lanOrigin: process.env.LAN_ORIGIN || "",
    cert: process.env.TLS_CERT,
    key: process.env.TLS_KEY,
  };
}
