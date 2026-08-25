/** SSE subscription hook — live events for the console. */
import { useEffect, useRef } from "react";
import type { SentinelEvent } from "@sentinel/shared";

type Handler = (ev: SentinelEvent) => void;

export function useSentinelEvents(handler: Handler): void {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    const es = new EventSource("/api/stream");
    const names = [
      "incident.created",
      "incident.updated",
      "agent.step",
      "proposal.ready",
      "execution.line",
      "execution.done",
      "fleet.tick",
    ];
    const listeners: [string, (e: MessageEvent) => void][] = names.map((name) => [
      name,
      (e: MessageEvent) => {
        try {
          ref.current(JSON.parse(e.data) as SentinelEvent);
        } catch {
          /* ignore malformed frame */
        }
      },
    ]);
    for (const [name, fn] of listeners) es.addEventListener(name, fn);
    return () => {
      for (const [name, fn] of listeners) es.removeEventListener(name, fn);
      es.close();
    };
  }, []);
}
