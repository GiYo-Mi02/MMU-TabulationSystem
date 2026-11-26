import { fail } from "./auth.js";
import { computeCompetitionStandings } from "../src/lib/scoring.js";

export const columns = {
  judges: "id name url_token active created_at",
  contestants: "id name number college sex age photo_url created_at",
  rounds:
    "id name order_index judge_target max_per_gender advance_per_gender highlight_per_gender participants_per_gender advance_participants highlight_participants created_at updated_at",
  categories:
    "id round_id name description percentage order_index judge_allocation is_open is_convention created_at updated_at",
  criteria: "id category_id name max_points order_index created_at updated_at",
  contestant_scores:
    "id contestant_id judge_id criterion_id score created_at updated_at",
  round_judges: "id round_id judge_id created_at",
  category_judges: "id category_id judge_id created_at",
  settings: "id key value updated_at",
  assistance_requests:
    "id judge_id judge_name status requested_at resolved_at resolved_by notes created_at",
};
export const tables = Object.keys(columns);
export function column(table, field) {
  if (!columns[table]?.split(" ").includes(field))
    fail("Unknown table or field.");
  return `"${field}"`;
}
export async function snapshot(db) {
  const result = {};
  // Use the caller's repeatable-read transaction for a single committed snapshot.
  for (const table of tables)
    result[table] = (
      await db.query(
        `SELECT * FROM ${table} ORDER BY ${table === "settings" ? "key" : "id"}`,
      )
    ).rows;
  result.categories = result.categories.map((category) => ({
    ...category,
    criteria: result.criteria
      .filter((item) => item.category_id === category.id)
      .sort((a, b) => a.order_index - b.order_index),
  }));
  const state = (await db.query("SELECT * FROM event_state WHERE id=true"))
    .rows[0];
  const settings = Object.fromEntries(
    result.settings.map((row) => [row.key, row.value]),
  );
  return {
    contestants: result.contestants.sort((a, b) => a.number - b.number),
    categories: result.categories.sort((a, b) => a.order_index - b.order_index),
    rounds: result.rounds.sort((a, b) => a.order_index - b.order_index),
    judges: result.judges,
    scores: result.contestant_scores,
    roundAssignments: result.round_judges,
    categoryAssignments: result.category_judges,
    assistance: result.assistance_requests,
    settings,
    state,
  };
}
export function standings(data) {
  const group = (rows, key) =>
    rows.reduce((map, row) => {
      (map[row[key]] ||= []).push(row.judge_id);
      return map;
    }, {});
  return computeCompetitionStandings({
    ...data,
    // Deactivating login access must preserve historical results and expected rosters.
    judges: data.judges.map((judge) => ({ ...judge, active: true })),
    roundJudgeTargets: Object.fromEntries(
      data.rounds
        .filter((round) => round.judge_target > 0)
        .map((round) => [round.id, round.judge_target]),
    ),
    roundJudgeAssignments: group(data.roundAssignments, "round_id"),
    categoryJudgeAssignments: group(data.categoryAssignments, "category_id"),
  });
}
export function allowedCategories(data, judgeId) {
  const activeRound = data.settings.active_round_id;
  if (
    !data.roundAssignments.some(
      (row) => row.round_id === activeRound && row.judge_id === judgeId,
    )
  )
    return [];
  return data.categories.filter((category) => {
    if (category.round_id !== activeRound) return false;
    const assigned = data.categoryAssignments.filter(
      (row) => row.category_id === category.id,
    );
    return !assigned.length || assigned.some((row) => row.judge_id === judgeId);
  });
}
export async function readQuery(db, query) {
  const {
    table,
    filters = [],
    orders = [],
    range,
    limit,
    single,
    head,
  } = query;
  if (!tables.includes(table)) fail("Unknown table.");
  const params = [];
  const where = filters.map(([field, operator, value]) => {
    const name = column(table, field);
    if (operator === "in") {
      if (!Array.isArray(value) || value.length > 1000) fail("Invalid filter.");
      params.push(value);
      return `${name} = ANY($${params.length})`;
    }
    if (!["eq", "neq"].includes(operator)) fail("Invalid filter operator.");
    params.push(value);
    return `${name} ${operator === "eq" ? "=" : "<>"} $${params.length}`;
  });
  const condition = where.length ? ` WHERE ${where.join(" AND ")}` : "";
  const count = Number(
    (await db.query(`SELECT count(*) FROM ${table}${condition}`, params))
      .rows[0].count,
  );
  const order = orders.length
    ? ` ORDER BY ${orders.map(([field, asc]) => `${column(table, field)} ${asc ? "ASC" : "DESC"}`).join(",")}`
    : " ORDER BY id";
  const start = range?.[0] || 0;
  const size = range ? range[1] - start + 1 : limit || 100000;
  if (
    !Number.isInteger(start) ||
    start < 0 ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 100000
  )
    fail("Invalid query range.");
  let rows = head
    ? []
    : (
        await db.query(
          `SELECT * FROM ${table}${condition}${order} LIMIT ${size} OFFSET ${start}`,
          params,
        )
      ).rows;
  if (query.fields?.includes("criteria(*)") && table === "categories") {
    const criteria = (
      await db.query("SELECT * FROM criteria ORDER BY order_index")
    ).rows;
    rows = rows.map((item) => ({
      ...item,
      criteria: criteria.filter(
        (criterion) => criterion.category_id === item.id,
      ),
    }));
  }
  if (table === "contestant_scores" && query.fields?.includes("judges:")) {
    const people = (await db.query("SELECT id,name,number FROM contestants"))
      .rows;
    const judges = (await db.query("SELECT id,name FROM judges")).rows;
    const criteria = (await db.query("SELECT id,name FROM criteria")).rows;
    rows = rows.map((row) => ({
      ...row,
      judges: judges.find((j) => j.id === row.judge_id),
      contestants: people.find((c) => c.id === row.contestant_id),
      criteria: criteria.find((c) => c.id === row.criterion_id),
    }));
  }
  if (single === "required" && rows.length !== 1)
    fail("Expected exactly one matching record.", 404);
  return {
    data: head ? null : single ? rows[0] || null : rows,
    count,
    error: null,
  };
}
export async function audit(db, actor, action, detail) {
  await db.query(
    "INSERT INTO audit_log(actor,action,detail) VALUES($1,$2,$3)",
    [actor.admin_id || actor.judge_id || actor, action, JSON.stringify(detail)],
  );
}
export async function validateOpen(db) {
  const data = await snapshot(db);
  const roundId = data.settings.active_round_id;
  const categories = data.categories.filter(
    (item) => item.round_id === roundId,
  );
  if (
    !categories.length ||
    Math.abs(categories.reduce((sum, c) => sum + c.percentage, 0) - 100) >
      0.001 ||
    categories.some((c) => !c.criteria.length)
  )
    fail(
      "Before opening, select a round with criteria and category weights totaling 100%.",
    );
  const roster = data.roundAssignments.filter(
    (row) => row.round_id === roundId,
  );
  if (
    !roster.length ||
    roster.some(
      (row) => !data.judges.find((j) => j.id === row.judge_id)?.active,
    )
  )
    fail("Assign an active judge roster to this round before opening.");
  if (!data.contestants.length) fail("Add contestants before opening scoring.");
  for (const category of categories) {
    const assignments = data.categoryAssignments.filter(
      (row) => row.category_id === category.id,
    );
    if (
      assignments.some(
        (row) => !roster.some((r) => r.judge_id === row.judge_id),
      )
    )
      fail("Category judges must belong to this round's judge roster.");
  }
}
export async function mutate(db, query, actor) {
  const { table, action, payload, filters = [] } = query;
  if (!tables.includes(table) || table === "contestant_scores")
    fail("Use the scorecard or reset operation for score changes.", 403);
  if (!["insert", "upsert", "update", "delete"].includes(action))
    fail("Unknown write action.");
  if (["update", "delete"].includes(action) && !filters.length)
    fail("A record filter is required.");
  const before = await readQuery(db, {
    ...query,
    action: null,
    head: false,
    single: null,
    range: null,
    limit: null,
  });
  const rows =
    payload == null ? [] : Array.isArray(payload) ? payload : [payload];
  if (rows.length > 1000) fail("Too many records.");
  const settings = Object.fromEntries(
    (await db.query("SELECT key,value FROM settings")).rows.map((r) => [
      r.key,
      r.value,
    ]),
  );
  const structural = [
    "rounds",
    "categories",
    "criteria",
    "round_judges",
    "category_judges",
  ].includes(table);
  if (structural && settings.is_locked !== "true")
    fail(
      "Lock scoring before changing the competition or judge assignments.",
      409,
    );
  if (structural) {
    const affected =
      action === "insert"
        ? rows
        : action === "upsert"
          ? [
              ...rows,
              ...before.data.filter((r) =>
                rows.some((input) => input.id === r.id),
              ),
            ]
          : [...before.data, ...rows];
    let roundIds = [];
    if (table === "rounds")
      roundIds = affected.map((r) => r.id).filter(Boolean);
    if (["categories", "round_judges"].includes(table))
      roundIds = affected.map((r) => r.round_id).filter(Boolean);
    if (["criteria", "category_judges"].includes(table)) {
      const categoryIds = affected.map((r) => r.category_id).filter(Boolean);
      roundIds = (
        await db.query(
          "SELECT round_id FROM categories WHERE id=ANY($1::uuid[])",
          [categoryIds],
        )
      ).rows.map((r) => r.round_id);
    }
    if (
      roundIds.length &&
      (
        await db.query(
          "SELECT 1 FROM contestant_scores s JOIN criteria cr ON cr.id=s.criterion_id JOIN categories c ON c.id=cr.category_id WHERE c.round_id=ANY($1::uuid[]) LIMIT 1",
          [roundIds],
        )
      ).rowCount
    )
      fail(
        "This round has recorded scores. Its rubric and assignments are frozen to preserve the results.",
        409,
      );
  }
  if (
    table === "contestants" &&
    rows.some(
      (r) =>
        r.photo_url &&
        !/^\/uploads\/[a-f0-9-]+\.(png|jpg|webp)$/.test(r.photo_url),
    )
  )
    fail("Upload a local contestant photo first.");
  if (
    table === "judges" &&
    action === "delete" &&
    before.data.some((row) => row.active)
  )
    fail("Deactivate the judge first. Recorded judges cannot be deleted.", 409);
  if (table === "settings") {
    if (
      action !== "upsert" ||
      rows.some(
        (r) =>
          ![
            "is_locked",
            "scores_visible",
            "active_round_id",
            "round_name",
          ].includes(r.key),
      )
    )
      fail("Unsupported event setting.");
    if (
      rows.some(
        (r) =>
          ["is_locked", "scores_visible"].includes(r.key) &&
          !["true", "false"].includes(r.value),
      )
    )
      fail("Invalid setting value.");
    const roundChange = rows.find(
      (r) =>
        r.key === "active_round_id" && r.value !== settings.active_round_id,
    );
    if (roundChange) {
      if (settings.is_locked !== "true")
        fail("Lock scoring before switching rounds.", 409);
      const round = (
        await db.query("SELECT name FROM rounds WHERE id=$1", [
          roundChange.value,
        ])
      ).rows[0];
      if (!round) fail("Round does not exist.");
      if (!rows.some((r) => r.key === "round_name"))
        rows.push({ key: "round_name", value: round.name });
    }
    if (rows.some((r) => r.key === "is_locked" && r.value === "false"))
      await validateOpen(db);
    if (
      roundChange ||
      rows.some((r) => r.key === "is_locked" && r.value !== settings.is_locked)
    )
      await db.query("UPDATE event_state SET epoch=epoch+1 WHERE id=true");
  }
  const params = [];
  const condition = filters
    .map(([field, operator, value]) => {
      const name = column(table, field);
      params.push(value);
      if (operator === "in" && Array.isArray(value))
        return `${name}=ANY($${params.length})`;
      if (!["eq", "neq"].includes(operator)) fail("Invalid write filter.");
      return `${name}${operator === "eq" ? "=" : "<>"}$${params.length}`;
    })
    .join(" AND ");
  let saved = [];
  if (action === "delete")
    saved = (
      await db.query(
        `DELETE FROM ${table} WHERE ${condition} RETURNING *`,
        params,
      )
    ).rows;
  else if (action === "update") {
    const keys = Object.keys(rows[0] || {});
    if (!keys.length) fail("Empty update.");
    const sets = keys.map((key) => {
      if (["id", "created_at", "url_token"].includes(key))
        fail("Immutable field.");
      params.push(rows[0][key]);
      return `${column(table, key)}=$${params.length}`;
    });
    saved = (
      await db.query(
        `UPDATE ${table} SET ${sets.join(",")} WHERE ${condition} RETURNING *`,
        params,
      )
    ).rows;
  } else {
    for (const input of rows) {
      const row = { ...input };
      if (table === "judges") {
        const { newToken } = await import("./auth.js");
        row.url_token = newToken();
      }
      if (
        table === "contestants" &&
        row.photo_url &&
        !/^\/uploads\/[a-f0-9-]+\.(png|jpg|webp)$/.test(row.photo_url)
      )
        fail("Upload a local contestant photo first.");
      const keys = Object.keys(row);
      if (!keys.length) fail("Empty record.");
      const names = keys.map((key) => column(table, key));
      const vals = keys.map((key) => row[key]);
      let conflict = "";
      if (action === "upsert") {
        const target = (query.onConflict || "id")
          .split(",")
          .map((key) => column(table, key));
        const updates = names
          .filter((name) => !target.includes(name))
          .map((name) => `${name}=EXCLUDED.${name}`);
        conflict = ` ON CONFLICT(${target.join(",")}) ${updates.length ? `DO UPDATE SET ${updates.join(",")}` : "DO NOTHING"}`;
      }
      saved.push(
        ...(
          await db.query(
            `INSERT INTO ${table}(${names.join(",")}) VALUES(${vals.map((_, i) => `$${i + 1}`).join(",")})${conflict} RETURNING *`,
            vals,
          )
        ).rows,
      );
    }
  }
  if (structural)
    await db.query(
      "UPDATE event_state SET rubric_revision=rubric_revision+1 WHERE id=true",
    );
  await db.query("UPDATE event_state SET revision=revision+1 WHERE id=true");
  await audit(db, actor, `${table}.${action}`, {
    before: action === "insert" ? [] : before.data,
    after: saved,
  });
  return {
    data: query.single ? saved[0] || null : saved,
    count: saved.length,
    error: null,
  };
}
