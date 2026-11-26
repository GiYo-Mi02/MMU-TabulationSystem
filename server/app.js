import express from "express";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  authenticate,
  requireAdmin,
  fail,
  issueSession,
  verifyPassword,
  hash,
} from "./auth.js";
import { transaction } from "./db.js";
import {
  readQuery,
  mutate,
  snapshot,
  standings,
  allowedCategories,
  audit,
} from "./data.js";
import { submitScorecard } from "./scores.js";
import { backup } from "./backup.js";

export function createApp({
  pool,
  dataDir,
  pgBin,
  connectionString,
  dist = resolve("dist"),
  lanOrigin = "",
  secure = false,
}) {
  const app = express();
  app.disable("x-powered-by");
  const clients = new Set();
  const invalidate = () => {
    for (const client of clients)
      client.write(
        `data: ${JSON.stringify({ table: "*", eventType: "REFRESH" })}\n\n`,
      );
  };
  const heartbeat = setInterval(() => {
    for (const client of clients) client.write(": heartbeat\n\n");
  }, 15000);
  heartbeat.unref();
  app.locals.close = () => {
    clearInterval(heartbeat);
    for (const client of clients) client.end();
  };
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    });
    if (req.path.startsWith("/api/")) {
      res.set("Cache-Control", "no-store");
      const origin = req.headers.origin;
      if (origin && origin !== `${req.protocol}://${req.get("host")}`)
        return res.status(403).json({
          error: { message: "Cross-origin requests are not allowed." },
        });
    }
    next();
  });
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", async (_req, res) => {
    const { rows } = await pool.query(
      "SELECT generation,revision FROM event_state WHERE id=true",
    );
    res.json({
      ok: true,
      mode: "offline-postgresql",
      lanOrigin,
      secure,
      ...rows[0],
    });
  });
  app.get("/api/events", (req, res) => {
    if (clients.size >= 300) return res.sendStatus(503);
    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    res.flushHeaders();
    clients.add(res);
    res.write('data: {"table":"*","eventType":"REFRESH"}\n\n');
    req.on("close", () => clients.delete(res));
  });
  app.use("/api", async (req, _res, next) => {
    req.actor = await authenticate(pool, req);
    next();
  });
  app.get("/api/admin/session", (req, res) => {
    requireAdmin(req.actor);
    res.json({ role: "admin" });
  });
  const attempts = new Map();
  app.post("/api/admin/login", async (req, res) => {
    const key = req.ip,
      now = Date.now();
    const record = attempts.get(key);
    if (record && record.until > now && record.count >= 10)
      fail("Too many sign-in attempts. Wait one minute.", 429);
    if (attempts.size > 5000) attempts.clear();
    attempts.set(key, {
      until: now + 60000,
      count: record?.until > now ? record.count + 1 : 1,
    });
    const user = (
      await pool.query("SELECT * FROM admin_users WHERE username=$1", [
        String(req.body.username || ""),
      ])
    ).rows[0];
    if (
      !user ||
      typeof req.body.password !== "string" ||
      req.body.password.length > 1024 ||
      !verifyPassword(req.body.password, user.password_hash)
    )
      fail("Username or password is incorrect.", 401);
    const token = await issueSession(pool, "admin", user.id);
    attempts.delete(key);
    res.cookie("tab_admin", token, {
      httpOnly: true,
      sameSite: "strict",
      secure,
      maxAge: 18 * 60 * 60 * 1000,
      path: "/api",
    });
    res.json({ role: "admin" });
  });
  app.post("/api/admin/logout", async (req, res) => {
    const token = req.headers.cookie
      ?.split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith("tab_admin="))
      ?.slice(10);
    if (token)
      await pool.query("DELETE FROM sessions WHERE token_hash=$1", [
        hash(token),
      ]);
    res.clearCookie("tab_admin", { path: "/api" });
    res.json({ ok: true });
  });
  app.post("/api/judge/session", async (req, res) => {
    const token = String(req.body.token || "");
    if (token.length > 300) fail("Invalid judge link.", 401);
    const judge = (
      await pool.query("SELECT * FROM judges WHERE url_token=$1", [token])
    ).rows[0];
    if (!judge)
      fail(
        "This judge link is not valid. Ask the event admin for your assigned link.",
        401,
      );
    res.json({
      token: await issueSession(pool, "judge", judge.id),
      judge_id: judge.id,
    });
  });
  app.get("/api/judge/workspace", async (req, res) => {
    if (req.actor?.role !== "judge")
      fail("Open your assigned judge link.", 401);
    const result = await transaction(
      pool,
      async (db) => {
        const data = await snapshot(db);
        const judge = data.judges.find((j) => j.id === req.actor.judge_id);
        if (!judge) fail("Your judge account no longer exists.", 401);
        const scorecards = (
          await db.query("SELECT * FROM scorecards WHERE judge_id=$1", [
            judge.id,
          ])
        ).rows;
        return {
          ...data,
          judge: { id: judge.id, name: judge.name, active: judge.active },
          judges: data.judges.map(({ id, name, active }) => ({
            id,
            name,
            active,
          })),
          categories: allowedCategories(data, judge.id),
          scores: data.scores.filter((s) => s.judge_id === judge.id),
          assistance: undefined,
          assistancePending: data.assistance.some(
            (r) => r.judge_id === judge.id && r.status === "pending",
          ),
          scorecards,
        };
      },
      { readOnly: true },
    );
    res.json(result);
  });
  app.post("/api/scorecards", async (req, res) => {
    const receipt = await transaction(pool, (db) =>
      submitScorecard(db, req.actor, req.body),
    );
    invalidate();
    res.json(receipt);
  });
  app.post("/api/judge/assistance", async (req, res) => {
    if (req.actor?.role !== "judge") fail("Judge session required.", 401);
    await transaction(pool, async (db) => {
      await db.query("SELECT id FROM event_state WHERE id=true FOR UPDATE");
      const judge = (
        await db.query("SELECT * FROM judges WHERE id=$1 AND active=true", [
          req.actor.judge_id,
        ])
      ).rows[0];
      if (!judge) fail("Your judge access is deactivated.", 403);
      if (req.body.cancel)
        await db.query(
          "UPDATE assistance_requests SET status='cancelled' WHERE judge_id=$1 AND status='pending'",
          [judge.id],
        );
      else
        await db.query(
          "INSERT INTO assistance_requests(judge_id,judge_name) VALUES($1,$2) ON CONFLICT(judge_id) WHERE status='pending' DO NOTHING",
          [judge.id, judge.name],
        );
      await db.query(
        "UPDATE event_state SET revision=revision+1 WHERE id=true",
      );
    });
    invalidate();
    res.json({ ok: true });
  });
  app.get("/api/standings", async (req, res) => {
    const publicView = req.query.public === "true";
    if (!publicView) requireAdmin(req.actor);
    const data = await transaction(pool, (db) => snapshot(db), {
      readOnly: true,
    });
    data.judges = data.judges.map(({ id, name, active }) => ({
      id,
      name,
      active,
    }));
    delete data.assistance;
    if (publicView && data.settings.scores_visible !== "true") data.scores = [];
    const computed = standings(data);
    if (publicView) {
      data.scores = [];
      data.judges = [];
      data.roundAssignments = [];
      data.categoryAssignments = [];
    }
    res.json({ ...data, standings: computed });
  });
  app.post("/api/query", async (req, res) => {
    requireAdmin(req.actor);
    const query = req.body;
    const result = await transaction(
      pool,
      async (db) => {
        if (query.action) {
          await db.query("SELECT * FROM event_state WHERE id=true FOR UPDATE");
          return mutate(db, query, req.actor);
        }
        return readQuery(db, query);
      },
      { readOnly: !query.action },
    );
    if (query.action) invalidate();
    res.json(result);
  });
  app.post("/api/admin/batch", async (req, res) => {
    requireAdmin(req.actor);
    const operations = req.body.operations;
    if (
      !Array.isArray(operations) ||
      operations.length > 100 ||
      operations.some((q) => !q.action)
    )
      fail("Invalid transaction.");
    const result = await transaction(pool, async (db) => {
      await db.query("SELECT * FROM event_state WHERE id=true FOR UPDATE");
      const results = [];
      for (const query of operations)
        results.push(await mutate(db, query, req.actor));
      return results;
    });
    invalidate();
    res.json(result);
  });
  app.post("/api/admin/category", async (req, res) => {
    requireAdmin(req.actor);
    const form = req.body;
    if (
      !Array.isArray(form.criteria) ||
      !form.criteria.length ||
      form.criteria.length > 100
    )
      fail("Add at least one criterion.");
    const result = await transaction(pool, async (db) => {
      await db.query("SELECT * FROM event_state WHERE id=true FOR UPDATE");
      const id = form.id || randomUUID();
      const values = {
        name: form.name,
        description: form.description || "",
        percentage: Number(form.percentage),
        round_id: form.round_id,
        judge_allocation: form.judge_allocation
          ? Number(form.judge_allocation)
          : null,
      };
      const old = (
        await db.query("SELECT id FROM criteria WHERE category_id=$1", [id])
      ).rows;
      await mutate(
        db,
        form.id
          ? {
              table: "categories",
              action: "update",
              payload: values,
              filters: [["id", "eq", id]],
            }
          : {
              table: "categories",
              action: "insert",
              payload: {
                id,
                ...values,
                order_index: Number(form.order_index || 0),
              },
            },
        req.actor,
      );
      const retained = new Set(
        form.criteria.filter((c) => c.id).map((c) => c.id),
      );
      for (const item of old)
        if (!retained.has(item.id))
          await mutate(
            db,
            {
              table: "criteria",
              action: "delete",
              filters: [["id", "eq", item.id]],
            },
            req.actor,
          );
      for (const [index, item] of form.criteria.entries()) {
        if (item.id && !old.some((c) => c.id === item.id))
          fail("Criterion does not belong to this category.");
        await mutate(
          db,
          {
            table: "criteria",
            action: item.id ? "update" : "insert",
            payload: {
              category_id: id,
              name: item.name,
              max_points: Number(item.max_points),
              order_index: index,
            },
            filters: item.id ? [["id", "eq", item.id]] : [],
          },
          req.actor,
        );
      }
      return { id };
    });
    invalidate();
    res.json(result);
  });
  app.post("/api/admin/assignments", async (req, res) => {
    requireAdmin(req.actor);
    const { judge_id, kind, ids } = req.body;
    if (
      !["round", "category"].includes(kind) ||
      !Array.isArray(ids) ||
      ids.length > 100
    )
      fail("Invalid judge assignments.");
    await transaction(pool, async (db) => {
      await db.query("SELECT * FROM event_state WHERE id=true FOR UPDATE");
      const table = `${kind}_judges`,
        field = `${kind}_id`;
      await mutate(
        db,
        { table, action: "delete", filters: [["judge_id", "eq", judge_id]] },
        req.actor,
      );
      if (ids.length)
        await mutate(
          db,
          {
            table,
            action: "insert",
            payload: [...new Set(ids)].map((id) => ({ judge_id, [field]: id })),
          },
          req.actor,
        );
    });
    invalidate();
    res.json({ ok: true });
  });
  app.post("/api/admin/reset", async (req, res) => {
    requireAdmin(req.actor);
    if (
      req.body.confirmation !== "RESET" ||
      !["scores", "all"].includes(req.body.mode)
    )
      fail("Type RESET to confirm.");
    const destination = await transaction(pool, async (db) => {
      await db.query("SELECT * FROM event_state WHERE id=true FOR UPDATE");
      const folder = await backup({ connectionString, dataDir, pgBin });
      await db.query(
        "DELETE FROM score_requests; DELETE FROM scorecards; DELETE FROM contestant_scores",
      );
      if (req.body.mode === "all")
        await db.query(
          "DELETE FROM assistance_requests; DELETE FROM round_judges; DELETE FROM category_judges; DELETE FROM sessions WHERE role='judge'; DELETE FROM judges; DELETE FROM contestants",
        );
      await db.query(
        "UPDATE event_state SET generation=gen_random_uuid(),epoch=epoch+1,revision=revision+1 WHERE id=true",
      );
      await db.query("UPDATE settings SET value='true' WHERE key='is_locked'");
      await audit(db, req.actor, "event.reset", {
        mode: req.body.mode,
        backup: folder,
      });
      return folder;
    });
    invalidate();
    res.json({ ok: true, backup: destination });
  });
  app.post("/api/admin/backup", async (req, res) => {
    requireAdmin(req.actor);
    res.json({ path: await backup({ connectionString, dataDir, pgBin }) });
  });
  app.post(
    "/api/uploads",
    express.raw({
      type: [
        "image/png",
        "image/jpeg",
        "image/webp",
        "application/octet-stream",
      ],
      limit: "5mb",
    }),
    async (req, res) => {
      requireAdmin(req.actor);
      const bytes = req.body;
      if (!Buffer.isBuffer(bytes)) fail("Choose a PNG, JPEG, or WebP image.");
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
        fail(
          "Choose a valid PNG, JPEG, or WebP image. SVG and HTML uploads are not supported.",
        );
      const filename = `${randomUUID()}.${ext}`;
      await mkdir(join(dataDir, "uploads"), { recursive: true });
      await writeFile(join(dataDir, "uploads", filename), bytes, {
        flag: "wx",
      });
      res.json({ path: `/uploads/${filename}` });
    },
  );
  app.use("/api", (_req, res) =>
    res.status(404).json({ error: { message: "Unknown API route." } }),
  );
  app.use(
    "/uploads",
    express.static(join(dataDir, "uploads"), {
      dotfiles: "deny",
      immutable: true,
      maxAge: "1y",
    }),
  );
  app.use(
    express.static(dist, {
      setHeaders: (res, path) => {
        if (path.endsWith("sw.js") || path.endsWith("index.html"))
          res.set("Cache-Control", "no-cache");
      },
    }),
  );
  app.get("/{*path}", (_req, res) => res.sendFile(join(dist, "index.html")));
  app.use((error, _req, res, _next) => {
    const status =
      error.status ||
      (error.code === "23503" || error.code === "23505"
        ? 409
        : error.code?.startsWith("22") ||
            error.code === "23514" ||
            error.code === "23502"
          ? 400
          : 500);
    if (status >= 500) console.error("Server operation failed:", error.message);
    res.status(status).json({
      error: {
        message:
          status >= 500
            ? "The local server could not complete this operation. Your saved records remain unchanged."
            : error.code === "23503"
              ? "This record has saved results or references. Keep it to preserve the event history."
              : error.code === "23505"
                ? "A record with these details already exists."
                : error.message,
        status,
      },
    });
  });
  return app;
}
