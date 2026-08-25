/**
 * SENTINEL API — entrypoint.
 * Boots the fleet simulation, indexes the knowledge base, wires routes.
 */
import { config } from "./config.js";
import { createApp } from "./app.js";
import { world } from "./fleet/world.js";
import { ragIndex } from "./rag/retriever.js";
import { providerChain } from "./config.js";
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
  const chain = providerChain();
  console.log(`[sentinel] API listening on http://localhost:${config.port}`);
  console.log(`[sentinel] brain chain: ${chain.map((c) => `${c.label} (${c.model})`).join(" → ")}`);
  console.log(`[sentinel] execution mode: ${config.executionMode}`);
});
