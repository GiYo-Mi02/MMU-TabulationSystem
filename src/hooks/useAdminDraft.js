import { useEffect, useRef } from "react";
import { toast } from "sonner";
const prefix = "mmu-admin-form-v1:";
export function clearAdminDraft(key) {
  try {
    localStorage.removeItem(prefix + key);
  } catch {
    /* Form data stays on screen if browser storage is unavailable. */
  }
}
// Only input is recovered. Destructive commands and saves always need a fresh click.
export default function useAdminDraft(key, value, setValue, enabled = true) {
  const active = useRef(null),
    skip = useRef(false),
    warned = useRef(false);
  useEffect(() => {
    if (!enabled) {
      active.current = null;
      return;
    }
    active.current = key;
    skip.current = true;
    try {
      const record = JSON.parse(localStorage.getItem(prefix + key) || "null");
      if (record?.format === 1) {
        setValue(record.value);
        toast.info("Recovered a device form draft. Review it before saving.");
      }
    } catch {
      /* A malformed recovery record must not prevent the form from opening. */
    }
  }, [key, enabled, setValue]);
  useEffect(() => {
    if (!enabled || active.current !== key) return;
    if (skip.current) {
      skip.current = false;
      return;
    }
    try {
      localStorage.setItem(
        prefix + key,
        JSON.stringify({
          format: 1,
          value,
          saved_at: new Date().toISOString(),
        }),
      );
    } catch {
      if (!warned.current) {
        toast.error(
          "This form's device draft could not be stored. Keep the page open.",
        );
        warned.current = true;
      }
    }
  }, [key, value, enabled]);
}
