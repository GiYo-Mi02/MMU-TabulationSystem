import { mkdir, cp, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawn } from "node:child_process";
import { hash } from "./auth.js";

export function run(program, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(program, args, {
      ...options,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (data) => {
      output += data;
    });
    child.stderr.on("data", (data) => {
      output += data;
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      // pg_ctl's detached postgres child can inherit pipes on Windows.
      // Waiting for pipe closure would keep setup pending after pg_ctl exits.
      child.stdout.destroy();
      child.stderr.destroy();
      code === 0
        ? resolvePromise(output.trim())
        : reject(new Error(`${program} failed (${code}): ${output}`));
    });
  });
}
export function pgConnection(connectionString) {
  const url = new URL(connectionString);
  return {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
  };
}
export async function checksums(directory, prefix = "") {
  const files = {};
  for (const entry of await readdir(join(directory, prefix), {
    withFileTypes: true,
  })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory())
      Object.assign(files, await checksums(directory, relative));
    else if (relative !== "manifest.json")
      files[relative] = hash(await readFile(join(directory, relative)));
  }
  return files;
}
export async function backup({ connectionString, dataDir, pgBin }) {
  const destination = resolve(
    dataDir,
    "backups",
    new Date().toISOString().replace(/[:.]/g, "-") +
      "-" +
      Math.random().toString(16).slice(2, 8),
  );
  await mkdir(destination, { recursive: true });
  await run(
    join(pgBin, "pg_dump"),
    [
      "--format=custom",
      "--no-owner",
      "--no-acl",
      "--file",
      join(destination, "database.dump"),
    ],
    { env: { ...process.env, ...pgConnection(connectionString) } },
  );
  await mkdir(join(dataDir, "uploads"), { recursive: true });
  await cp(join(dataDir, "uploads"), join(destination, "uploads"), {
    recursive: true,
  });
  await writeFile(
    join(destination, "manifest.json"),
    JSON.stringify(
      {
        format: 1,
        created_at: new Date().toISOString(),
        files: await checksums(destination),
      },
      null,
      2,
    ),
  );
  return destination;
}
