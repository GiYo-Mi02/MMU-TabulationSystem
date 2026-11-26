import { AlertCircle, Loader2, Inbox } from "lucide-react";
import { Button } from "./Button";
export default function DataState({
  loading = false,
  error,
  title = "Nothing here yet",
  description,
  onRetry,
  children,
}) {
  const Icon = loading ? Loader2 : error ? AlertCircle : Inbox;
  return (
    <div
      className="data-state"
      role={error ? "alert" : "status"}
      aria-live="polite"
    >
      <span className="data-state-icon">
        <Icon size={26} className={loading ? "animate-spin" : ""} />
      </span>
      <h2>
        {loading
          ? "Loading your workspace"
          : error
            ? "Unable to load this view"
            : title}
      </h2>
      <p>
        {error
          ? "Check the server connection and try again. Your saved data has not been changed."
          : description}
      </p>
      {onRetry && !loading && (
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
      {children}
    </div>
  );
}
