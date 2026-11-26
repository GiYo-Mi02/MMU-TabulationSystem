export function validScore(value, maximum) {
  if (
    !["number", "string"].includes(typeof value) ||
    (typeof value === "string" && !value.trim())
  )
    return false;
  return (
    value !== undefined &&
    value !== null &&
    value !== "" &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0 &&
    Number(value) <= Number(maximum) &&
    Math.abs(Number(value) * 100 - Math.round(Number(value) * 100)) < 1e-7
  );
}
export function newScoreRequestId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function sameDivisionContestants(contestants, current) {
  if (!current) return [];
  const division = String(current.sex || "Other")
    .trim()
    .toLowerCase();
  return contestants
    .filter(
      (item) =>
        String(item.sex || "Other")
          .trim()
          .toLowerCase() === division,
    )
    .sort((a, b) => Number(a.number) - Number(b.number));
}
