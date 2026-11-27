"use client";
import { useState } from "react";
import { Icon } from "./icons";

/** Copies a paybill number, account or amount, and says so for two seconds. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" aria-label={`Copy ${label}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {} // no clipboard (old browser, no permission): the value is on screen to copy by hand
      }}
      className="btn flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-paper px-4 text-sm font-medium">
      <Icon name={copied ? "check" : "copy"} className="size-4" />
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}
