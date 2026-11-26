import { cn } from "@/lib/utils";

export default function Brand({ compact = false, className }) {
  return (
    <div
      className={cn("brand", className)}
      aria-label="MMU, University of Makati tabulation"
    >
      <span className="brand-mark" aria-hidden="true">
        M<span>MU</span>
        <i />
      </span>
      {!compact && (
        <span className="brand-copy">
          <strong>University of Makati</strong>
          <span>MMU · Tabulation</span>
        </span>
      )}
    </div>
  );
}
