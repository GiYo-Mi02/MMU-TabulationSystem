import { useCallback, useEffect, useRef, useState } from "react";
import Modal from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

export default function useConfirmation({ className } = {}) {
  const [options, setOptions] = useState(null);
  const pending = useRef(null);
  const confirmAction = useCallback(
    (config) =>
      new Promise((resolve) => {
        pending.current?.(false);
        pending.current = resolve;
        setOptions(
          typeof config === "string" ? { description: config } : config,
        );
      }),
    [],
  );
  const close = (accepted) => {
    pending.current?.(accepted);
    pending.current = null;
    setOptions(null);
  };
  useEffect(() => () => pending.current?.(false), []);
  const confirmationDialog = (
    <Modal
      className={className}
      isOpen={Boolean(options)}
      onClose={() => close(false)}
      title={options?.title || "Confirm this action"}
      size="sm"
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => close(true)}>
            {options?.label || "Continue"}
          </Button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        {options?.description}
      </p>
    </Modal>
  );
  return { confirmAction, confirmationDialog };
}
