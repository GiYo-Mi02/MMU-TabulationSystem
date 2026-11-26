import { hash, fail, stableJson } from "./auth.js";
import { snapshot, allowedCategories, audit } from "./data.js";

export async function submitScorecard(db, actor, request) {
  if (actor?.role !== "judge") fail("A judge session is required.", 401);
  if (!request || !/^[0-9a-f-]{36}$/i.test(request.request_id || ""))
    fail("A unique request ID is required.");
  const digest = hash(stableJson(request));
  const state = (
    await db.query("SELECT * FROM event_state WHERE id=true FOR UPDATE")
  ).rows[0];
  const existing = (
    await db.query("SELECT * FROM score_requests WHERE request_id=$1", [
      request.request_id,
    ])
  ).rows[0];
  if (existing) {
    if (existing.judge_id !== actor.judge_id || existing.digest !== digest)
      fail("This request ID belongs to a different submission.", 409);
    return existing.receipt;
  }
  const data = await snapshot(db);
  if (
    request.generation !== state.generation ||
    request.epoch !== state.epoch ||
    request.rubric_revision !== state.rubric_revision
  )
    fail(
      "Competition access or rubric changed. Review your retained draft before resubmitting.",
      409,
    );
  if (
    data.settings.is_locked !== "false" ||
    data.settings.active_round_id !== request.round_id
  )
    fail("This round is closed. Your draft needs review.", 409);
  const judge = data.judges.find((row) => row.id === actor.judge_id);
  if (!judge?.active) fail("Your judge access is deactivated.", 403);
  if (!data.contestants.some((row) => row.id === request.contestant_id))
    fail("Contestant does not exist.");
  const criteria = allowedCategories(data, actor.judge_id).flatMap(
    (category) => category.criteria,
  );
  if (!criteria.length) fail("You are not assigned to score this round.", 403);
  const values = request.scores;
  const partial = request.partial === true;
  if (
    !values ||
    typeof values !== "object" ||
    Array.isArray(values) ||
    !Object.keys(values).length ||
    (!partial && Object.keys(values).length !== criteria.length) ||
    Object.keys(values).some(
      (id) => !criteria.some((criterion) => criterion.id === id),
    )
  )
    fail("Submit exactly the criteria assigned to you.");
  const submittedCriteria = criteria.filter((criterion) =>
    Object.hasOwn(values, criterion.id),
  );
  for (const criterion of submittedCriteria) {
    const value = values[criterion.id];
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > criterion.max_points ||
      Math.abs(Math.round(value * 100) - value * 100) > 1e-7
    )
      fail(
        `Enter a score from 0 to ${criterion.max_points}, with at most two decimals, for ${criterion.name}.`,
      );
  }
  await db.query(
    "INSERT INTO scorecards(judge_id,contestant_id,round_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
    [actor.judge_id, request.contestant_id, request.round_id],
  );
  const card = (
    await db.query(
      "SELECT revision FROM scorecards WHERE judge_id=$1 AND contestant_id=$2 AND round_id=$3 FOR UPDATE",
      [actor.judge_id, request.contestant_id, request.round_id],
    )
  ).rows[0];
  if (card.revision !== request.expected_revision)
    fail(
      "This scorecard was saved from another tab or device. Review the server scores before resubmitting.",
      409,
    );
  const previous = (
    await db.query(
      "SELECT * FROM contestant_scores WHERE judge_id=$1 AND contestant_id=$2 AND criterion_id=ANY($3::uuid[])",
      [
        actor.judge_id,
        request.contestant_id,
        submittedCriteria.map((c) => c.id),
      ],
    )
  ).rows;
  for (const criterion of submittedCriteria)
    await db.query(
      "INSERT INTO contestant_scores(judge_id,contestant_id,criterion_id,score) VALUES($1,$2,$3,$4) ON CONFLICT(contestant_id,judge_id,criterion_id) DO UPDATE SET score=EXCLUDED.score,updated_at=now()",
      [
        actor.judge_id,
        request.contestant_id,
        criterion.id,
        values[criterion.id],
      ],
    );
  const saved = (
    await db.query(
      "UPDATE scorecards SET revision=revision+1,saved_at=now() WHERE judge_id=$1 AND contestant_id=$2 AND round_id=$3 RETURNING revision,saved_at",
      [actor.judge_id, request.contestant_id, request.round_id],
    )
  ).rows[0];
  const receipt = {
    request_id: request.request_id,
    generation: state.generation,
    judge_id: actor.judge_id,
    contestant_id: request.contestant_id,
    round_id: request.round_id,
    ...saved,
    saved_at: saved.saved_at.toISOString(),
    scores: values,
  };
  await db.query(
    "INSERT INTO score_requests(request_id,judge_id,digest,receipt) VALUES($1,$2,$3,$4)",
    [request.request_id, actor.judge_id, digest, JSON.stringify(receipt)],
  );
  await db.query("UPDATE event_state SET revision=revision+1 WHERE id=true");
  await audit(db, actor, "scorecard.save", { previous, receipt });
  return receipt;
}
