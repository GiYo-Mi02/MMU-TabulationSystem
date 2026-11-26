import { cp, mkdir, writeFile, readFile, access } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { loadConfig } from "../server/config.js";
import { checksums } from "../server/backup.js";
const config = loadConfig();
const destination = resolve(
  process.argv[2] ||
    `offline-bundle/MMU-Tabulation-${new Date().toISOString().replace(/[:.]/g, "-")}`,
);
await mkdir(dirname(destination), { recursive: true });
await mkdir(destination, { recursive: false });
for (const path of [
  "dist",
  "server",
  "scripts",
  "database/local",
  "src/lib/scoring.js",
  "package.json",
  "package-lock.json",
  "docs",
])
  await cp(resolve(path), join(destination, path), { recursive: true });
await mkdir(join(destination, "runtime"), { recursive: true });
await cp(process.execPath, join(destination, "runtime", "node.exe"));
for (const license of ["LICENSE", "LICENSE.txt"]) {
  try {
    await access(join(dirname(process.execPath), license));
    await cp(
      join(dirname(process.execPath), license),
      join(destination, "runtime", `Node-${license}`),
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
for (const path of ["bin", "lib", "share"])
  await cp(
    join(config.pgBin, "..", path),
    join(destination, "runtime", "postgresql", path),
    { recursive: true },
  );
const lock = JSON.parse(await readFile("package-lock.json", "utf8"));
for (const [path, info] of Object.entries(lock.packages)) {
  if (!path.startsWith("node_modules/") || info.dev) continue;
  try {
    await cp(resolve(path), join(destination, path), { recursive: true });
  } catch (error) {
    if (error.code !== "ENOENT" || !info.optional) throw error;
  }
}
await writeFile(
  join(destination, "Setup.cmd"),
  '@echo off\r\ncd /d "%~dp0"\r\n"runtime\\node.exe" scripts\\offline-setup.js --pg-bin "%~dp0runtime\\postgresql\\bin"\r\npause\r\n',
);
await writeFile(
  join(destination, "Start.cmd"),
  '@echo off\r\ncd /d "%~dp0"\r\n"runtime\\node.exe" server\\index.js\r\npause\r\n',
);
await writeFile(
  join(destination, "Backup.cmd"),
  '@echo off\r\ncd /d "%~dp0"\r\n"runtime\\node.exe" scripts\\offline-admin.js backup\r\npause\r\n',
);
await writeFile(
  join(destination, "Restore.cmd"),
  '@echo off\r\ncd /d "%~dp0"\r\n"runtime\\node.exe" scripts\\offline-admin.js restore %*\r\npause\r\n',
);
await writeFile(
  join(destination, "README.txt"),
  `MMU Tabulation offline Windows host bundle\n\nRun Setup.cmd ONCE on a new Windows host. It creates a separate local PostgreSQL cluster and private .env.offline.\nRun Start.cmd to start PostgreSQL and the app. No package download/build/install is needed.\nUse Backup.cmd and Restore.cmd following docs/OFFLINE_LAN_GUIDE.md.\n\nThis bundle intentionally contains NO event records, photos, cloud keys, administrator passwords, or TLS private keys. Transfer a verified event backup separately and restore it on the replacement host.\nFor an existing installation, preserve its .env.offline and data directory; do not run Setup.cmd over it.\nNode runtime and PostgreSQL binaries are Windows x64 from this prepared host. Rehearse on the actual spare Windows machine.\n`,
);
const packageInfo = JSON.parse(await readFile("package.json", "utf8"));
await writeFile(
  join(destination, "manifest.json"),
  JSON.stringify(
    {
      format: 1,
      created_at: new Date().toISOString(),
      node: process.version,
      version: packageInfo.version,
      files: await checksums(destination),
    },
    null,
    2,
  ),
);
console.log(`Offline Windows bundle prepared: ${destination}`);
