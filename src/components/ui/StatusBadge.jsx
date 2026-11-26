import { cn } from "@/lib/utils";
export default function StatusBadge({ children, tone = "neutral", className }) {
  return (
    <span className={cn("status-badge", `status-${tone}`, className)}>
      <span aria-hidden="true" />
      {children}
    </span>
  );
}
