/** SSE hub — fans server events out to connected dashboards. */
import type express from "express";
import type { ServerEvent, ServerEventName } from "@sentinel/shared";

interface Client {
  id: number;
  res: express.Response;
}

export class EventHub {
  private clients = new Map<number, Client>();
  private nextId = 1;

  addClient(res: express.Response): void {
    const id = this.nextId++;
    this.clients.set(id, { id, res });
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`event: hello\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    res.on("close", () => this.clients.delete(id));
    res.flushHeaders?.();
  }

  emit<T>(event: ServerEventName, data: T): void {
    const payload: ServerEvent<T> = { event, data, ts: new Date().toISOString() };
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const { res } of this.clients.values()) {
      try {
        res.write(frame);
      } catch {
        /* dropped client — cleaned up on close */
      }
    }
  }

  get clientCount(): number {
    return this.clients.size;
  }
}

export const hub = new EventHub();
