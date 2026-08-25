/**
 * SENTINEL API — entrypoint.
 * Boots the fleet simulation, indexes the knowledge base, wires routes.
 */
import express from "express";
import cors from "cors";
import { config } from "./config.js";
import { api } from "./routes/api.js";
import { world } from "./fleet/world.js";
import { ragIndex } from "./rag/retriever.js";
import { resolveProvider } from "./config.js";
import { hub } from "./events/hub.js";
import type { ServiceHealth } from "@sentinel/shared";

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

// Request logging (tiny, structured enough)
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on("finish", () => {
    if (req.path.startsWith("/api/stream")) return;
    console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} → ${res.statusCode} (${Date.now() - t0}ms)`);
  });
  next();
});

app.get("/", (_req, res) => {
  res.json({ service: "sentinel-api", version: config.version, docs: "/api/system/status" });
});
app.use("/api", api);

app.use((_req, res) => res.status(404).json({ error: "not found" }));
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[unhandled]", err);
  res.status(500).json({ error: "internal error", details: err.message });
});

/* ── boot ── */
const stats = ragIndex.reindex();
world.start(1500);
console.log(`[sentinel] knowledge base: ${stats.docs} docs / ${stats.chunks} chunks indexed`);

// Periodic fleet broadcast so open dashboards show live health drift.
setInterval(() => {
  hub.emit("fleet.tick", { services: world.getHealth() satisfies ServiceHealth[] });
}, 4000).unref?.();

app.listen(config.port, () => {
  const provider = resolveProvider();
  console.log(`[sentinel] API listening on http://localhost:${config.port}`);
  console.log(`[sentinel] agent brain: ${provider.label} · ${provider.model}`);
  console.log(`[sentinel] execution mode: ${config.executionMode}`);
});
