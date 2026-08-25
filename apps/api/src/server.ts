/**
 * SENTINEL API — entrypoint.
 * Boots the fleet simulation, indexes the knowledge base, wires routes.
 */
import { config } from "./config.js";
import { createApp } from "./app.js";
import { world } from "./fleet/world.js";
import { ragIndex } from "./rag/retriever.js";
import { resolveProvider } from "./config.js";
import { hub } from "./events/hub.js";
import type { ServiceHealth } from "@sentinel/shared";

const app = createApp();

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
  console.log(`[sentinel] agent brain chain: ${provider.label} · ${provider.model}${process.env.GROQ_API_KEY ? " → Groq" : ""} → Sentinel Engine`);
  console.log(`[sentinel] execution mode: ${config.executionMode}`);
});
