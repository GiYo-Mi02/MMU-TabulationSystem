import { useId } from "react";
import { Check, Clock3, AlertCircle } from "lucide-react";

export function JudgeCriterionSelector({
  criteria,
  selectedId,
  onSelect,
  disabled,
  states = {},
}) {
  const statusId = useId();
  const entered = criteria.filter((criterion) =>
    ["saved", "draft", "pending"].includes(states[criterion.id]),
  ).length;
  return (
    <fieldset className="judge-criterion-picker" disabled={disabled}>
      <legend>
        Criterion{" "}
        <span>
          {entered} of {criteria.length} entered
        </span>
      </legend>
      <div className="judge-criterion-buttons">
        {criteria.map((criterion) => (
          <button
            key={criterion.id}
            type="button"
            aria-pressed={criterion.id === selectedId}
            aria-label={`Select criterion: ${criterion.name}`}
            aria-describedby={`${statusId}-${criterion.id}`}
            data-state={states[criterion.id] || "empty"}
            onClick={() => onSelect(criterion.id)}
          >
            <span className="judge-criterion-name">
              {criterion.name}
              <small>{criterion.max_points} points</small>
            </span>
            <span
              id={`${statusId}-${criterion.id}`}
              className={`judge-criterion-status is-${states[criterion.id] || "empty"}`}
            >
              {states[criterion.id] === "saved" ? (
                <>
                  <Check size={13} aria-hidden="true" />
                  Saved
                </>
              ) : states[criterion.id] === "draft" ? (
                <>
                  <Check size={13} aria-hidden="true" />
                  Entered
                </>
              ) : states[criterion.id] === "pending" ? (
                <>
                  <Clock3 size={13} aria-hidden="true" />
                  Saving
                </>
              ) : states[criterion.id] === "review" ? (
                <>
                  <AlertCircle size={13} aria-hidden="true" />
                  Review
                </>
              ) : (
                "Not entered"
              )}
            </span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function JudgeScoreControl({
  criterion,
  value,
  onChange,
  disabled,
}) {
  const gradient = useId().replaceAll(":", "");
  const inputId = `stage-score-${criterion.id}`;
  const maximum = Number(criterion.max_points);
  const number = value === "" || value === undefined ? null : Number(value);
  const invalid =
    number !== null &&
    (!Number.isFinite(number) || number < 0 || number > maximum);
  const percentage =
    number === null || !Number.isFinite(number)
      ? 0
      : Math.min(100, Math.max(0, (number / maximum) * 100));
  return (
    <div
      className="judge-score-control"
      role="group"
      aria-label={`${criterion.name} scoring`}
    >
      <div className="judge-score-orbit">
        <svg
          viewBox="0 0 320 320"
          className="judge-score-svg"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradient} x1="0" y1="1" x2="1" y2="0">
              <stop stopColor="#12bfbf" />
              <stop offset="1" stopColor="#e5e4e2" />
            </linearGradient>
          </defs>
          <circle className="judge-orbit-track" cx="160" cy="160" r="143" />
          <circle
            className="judge-orbit-value"
            cx="160"
            cy="160"
            r="143"
            pathLength="100"
            stroke={`url(#${gradient})`}
            strokeDasharray={`${percentage} 100`}
            transform="rotate(-90 160 160)"
          />
        </svg>
        <div className="judge-score-center">
          <label htmlFor={inputId}>Score</label>
          <div className="judge-score-number">
            <input
              id={inputId}
              aria-label={`${criterion.name} score`}
              aria-describedby={`${inputId}-hint${invalid ? ` ${inputId}-error` : ""}`}
              aria-invalid={invalid || undefined}
              type="number"
              inputMode="decimal"
              min="0"
              max={maximum}
              step="0.01"
              placeholder="--"
              value={value ?? ""}
              style={{
                width: `${Math.max(2.7, Math.min(6.2, String(value ?? "").length + 0.2))}ch`,
                ...(String(value ?? "").length > 4
                  ? { fontSize: "clamp(30px, 3.8vw, 50px)" }
                  : {}),
              }}
              onChange={(event) => onChange(event.target.value)}
              disabled={disabled}
            />
            <span>/{maximum}</span>
          </div>
          <span id={`${inputId}-hint`} className="judge-score-hint">
            0 to {maximum} points
          </span>
        </div>
      </div>
      <input
        className="judge-score-slider"
        type="range"
        aria-label={`${criterion.name} score slider`}
        min="0"
        max={maximum}
        step="0.01"
        style={{ "--score-position": `${percentage}%` }}
        value={
          number === null || !Number.isFinite(number)
            ? 0
            : Math.max(0, Math.min(number, maximum))
        }
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
      {invalid && (
        <p id={`${inputId}-error`} className="judge-field-error" role="alert">
          Enter a number from 0 to {maximum}.
        </p>
      )}
    </div>
  );
}
