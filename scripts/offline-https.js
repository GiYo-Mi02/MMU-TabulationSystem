import { mkdir, writeFile, readFile, access } from "node:fs/promises";
import { join } from "node:path";
import { isIP } from "node:net";
import { loadConfig } from "../server/config.js";
import { run } from "../server/backup.js";
const config = loadConfig(),
  args = process.argv.slice(2);
const address = args[args.indexOf("--address") + 1];
if (
  !args.includes("--address") ||
  !isIP(address) ||
  !/^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(address)
)
  throw new Error(
    "Provide the fixed private IPv4 address of the WIRED event host: --address 192.168.50.10",
  );
const openssl =
  process.env.OPENSSL_BIN || "C:/Program Files/Git/usr/bin/openssl.exe";
const directory = join(config.dataDir, "certificates");
await mkdir(directory, { recursive: true });
const caKey = join(directory, "event-ca.key"),
  caCert = join(directory, "event-ca.crt");
try {
  await access(caCert);
} catch {
  await run(openssl, [
    "req",
    "-x509",
    "-newkey",
    "rsa:3072",
    "-nodes",
    "-keyout",
    caKey,
    "-out",
    caCert,
    "-days",
    "3650",
    "-subj",
    "/CN=MMU Tabulation Local Event CA",
    "-addext",
    "basicConstraints=critical,CA:TRUE",
    "-addext",
    "keyUsage=critical,keyCertSign,cRLSign",
  ]);
}
const stem = address.replaceAll(".", "-"),
  key = join(directory, `host-${stem}.key`),
  csr = join(directory, `host-${stem}.csr`),
  cert = join(directory, `host-${stem}.crt`),
  ext = join(directory, `host-${stem}.ext`);
await writeFile(
  ext,
  `basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:${address},IP:127.0.0.1,DNS:localhost\n`,
);
await run(openssl, [
  "req",
  "-new",
  "-newkey",
  "rsa:3072",
  "-nodes",
  "-keyout",
  key,
  "-out",
  csr,
  "-subj",
  `/CN=${address}`,
]);
await run(openssl, [
  "x509",
  "-req",
  "-in",
  csr,
  "-CA",
  caCert,
  "-CAkey",
  caKey,
  "-CAcreateserial",
  "-out",
  cert,
  "-days",
  "365",
  "-sha256",
  "-extfile",
  ext,
]);
let env = await readFile(".env.offline", "utf8");
for (const [name, value] of Object.entries({
  LAN_ORIGIN: `https://${address}:${config.port}`,
  TLS_CERT: cert.replaceAll("\\", "/"),
  TLS_KEY: key.replaceAll("\\", "/"),
})) {
  env = env.replace(new RegExp(`^${name}=.*\\r?\\n?`, "gm"), "");
  env += `${name}=${value}\n`;
}
await writeFile(".env.offline", env);
console.log(
  `HTTPS configured for https://${address}:${config.port}. Restart the server.\nInstall ONLY ${caCert} as a trusted CA on every managed device BEFORE rehearsal.\nDo not distribute the private .key files. No trust-store or firewall changes were made.`,
);
