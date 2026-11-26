import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
export const hash = (value) => createHash("sha256").update(value).digest("hex");
export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
export const newToken = () => randomBytes(32).toString("hex");
export function passwordHash(password) {
  if (password.length < 12)
    throw new Error("Use an admin password with at least 12 characters.");
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
}
export function verifyPassword(password, stored) {
  const [salt, encoded] = stored.split(":");
  const supplied = scryptSync(password, salt, 64);
  const expected = Buffer.from(encoded, "hex");
  return (
    expected.length === supplied.length && timingSafeEqual(expected, supplied)
  );
}
export async function issueSession(db, role, id) {
  const token = newToken();
  await db.query(
    `INSERT INTO sessions(token_hash,role,${role === "admin" ? "admin_id" : "judge_id"},expires_at) VALUES($1,$2,$3,now()+interval '18 hours')`,
    [hash(token), role, id],
  );
  return token;
}
export async function authenticate(pool, req) {
  const judgeToken = req.headers.authorization?.replace(/^Bearer /, "");
  const cookie = req.headers.cookie
    ?.split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith("tab_admin="))
    ?.slice(10);
  const token = judgeToken || cookie;
  if (!token) return null;
  const { rows } = await pool.query(
    "SELECT role,admin_id,judge_id FROM sessions WHERE token_hash=$1 AND expires_at>now()",
    [hash(token)],
  );
  return rows[0] || null;
}
export function requireAdmin(actor) {
  if (actor?.role !== "admin")
    throw Object.assign(new Error("Sign in as the event administrator."), {
      status: 401,
    });
}
export function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
