import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, CircleAlert } from "lucide-react";
import { Tooltip } from "@ling-stack/ui-react";

export interface CopyActionButtonProps {
  readonly text: string;
  readonly label: string;
  readonly failedLabel?: string;
  readonly copiedLabel?: string;
  readonly className?: string;
  readonly iconSize?: number;
  readonly idleContent?: ReactNode;
  readonly copiedContent?: ReactNode;
}

export function CopyActionButton({
  text,
  label,
  copiedLabel,
  failedLabel,
  className,
  iconSize = 13,
  idleContent,
  copiedContent,
}: CopyActionButtonProps): React.JSX.Element {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const currentLabel = status === "copied" ? copiedLabel ?? "Copied" : status === "failed" ? failedLabel ?? label : label;
  useEffect(() => {
    if (status === "idle") return;
    const timeout = globalThis.setTimeout(() => setStatus("idle"), 1800);
    return () => globalThis.clearTimeout(timeout);
  }, [status]);

  function copyText(): void {
    if (!globalThis.navigator?.clipboard?.writeText) {
      setStatus("failed");
      return;
    }
    void navigator.clipboard.writeText(text).then(() => setStatus("copied"), () => setStatus("failed"));
  }

  const button = (
    <button
      className={className ?? "message-code-copy"}
      type="button"
      aria-label={currentLabel}
      onClick={copyText}
    >
      {status === "failed" ? <CircleAlert size={iconSize} /> : status === "copied" ? copiedContent ?? <Check size={iconSize} /> : idleContent ?? <Copy size={iconSize} />}
    </button>
  );

  return <Tooltip content={currentLabel}>{button}</Tooltip>;
}
