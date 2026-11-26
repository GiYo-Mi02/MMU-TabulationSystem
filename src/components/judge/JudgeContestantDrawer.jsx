import { Check, Search } from "lucide-react";
import Modal from "@/components/ui/Modal";
import Portrait from "@/components/ui/Portrait";
import DataState from "@/components/ui/DataState";

export default function JudgeContestantDrawer({
  open,
  onClose,
  contestants,
  selectedId,
  onSelect,
  isSaved,
  disabled,
  reducedEffects,
  division,
  setDivision,
  search,
  setSearch,
}) {
  const filtered = contestants.filter(
    (item) =>
      (division === "All" || item.sex === division) &&
      `${item.name} ${item.number} ${item.college || ""}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Choose a contestant"
      size="2xl"
      className={`judge-dialog judge-drawer ${reducedEffects ? "reduced-effects" : ""}`}
    >
      <div className="judge-drawer-toolbar">
        <div className="judge-division-tabs" aria-label="Contestant divisions">
          {["All", "Male", "Female", "Other"]
            .filter(
              (value) =>
                value !== "Other" ||
                contestants.some((item) => item.sex === "Other"),
            )
            .map((value) => (
              <button
                aria-pressed={division === value}
                key={value}
                onClick={() => setDivision(value)}
              >
                {value}
              </button>
            ))}
        </div>
        <label className="judge-search">
          <Search size={16} />
          <input
            aria-label="Search contestants"
            placeholder="Name, number, or college"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      {!filtered.length ? (
        <DataState
          title="No matching contestants"
          description="Try another name or division."
        />
      ) : (
        <div className="judge-contestant-grid">
          {filtered.map((item) => (
            <button
              key={item.id}
              className="judge-contestant-card"
              aria-pressed={selectedId === item.id}
              disabled={disabled}
              onClick={() => onSelect(item.id)}
            >
              <Portrait contestant={item} />
              <span className="judge-card-number">
                {item.sex?.[0] || "C"}–{String(item.number).padStart(2, "0")}
              </span>
              {isSaved(item) && (
                <span className="judge-card-saved" aria-label="Scores recorded">
                  <Check size={14} />
                </span>
              )}
              <span className="judge-card-caption">
                <strong>{item.name}</strong>
                <small>{item.college || item.sex}</small>
              </span>
            </button>
          ))}
        </div>
      )}
      <p className="judge-drawer-footnote">
        Choose a portrait to continue scoring. Unsaved input stays on this page.
      </p>
    </Modal>
  );
}
