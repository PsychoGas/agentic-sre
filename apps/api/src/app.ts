/** Express app factory — separated from boot logic for testability. */
import express from "express";
import cors from "cors";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { api } from "./routes/api.js";
import { config } from "./config.js";

const here = dirname(fileURLToPath(import.meta.url));
const WEB_DIST = process.env.SENTINEL_WEB_DIST ?? join(here, "../../web/dist");

export function createApp(): express.Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  app.use((req, res, next) => {
    const t0 = Date.now();
    res.on("finish", () => {
      if (req.path.startsWith("/api/stream")) return;
      console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} → ${res.statusCode} (${Date.now() - t0}ms)`);
    });
    next();
  });

  app.use("/api", api);

  if (existsSync(WEB_DIST)) {
    // Production: single process serves the built console + landing.
    app.use(express.static(WEB_DIST));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api")) return next();
      res.sendFile(join(WEB_DIST, "index.html"));
    });
  } else {
    app.get("/", (_req, res) => {
      res.json({ service: "sentinel-api", version: config.version, docs: "/api/system/status" });
    });
    app.use((_req, res) => res.status(404).json({ error: "not found" }));
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("[unhandled]", err);
    res.status(500).json({ error: "internal error", details: err.message });
  });
  return app;
}
