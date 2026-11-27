"use client";
import { useEffect, useRef } from "react";

/** Brings the newest message into view on open and after each send, like any chat. */
export function ScrollToEnd({ last }: { last: string | number | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  // Braces matter: newer Chrome returns a Promise from scrollIntoView, and React would call it as a cleanup.
  useEffect(() => { ref.current?.scrollIntoView({ block: "end" }); }, [last]);
  return <div ref={ref} aria-hidden />;
}
