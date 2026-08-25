/** Express app factory — separated from boot logic for testability. */
import express from "express";
import cors from "cors";
import { api } from "./routes/api.js";
import { config } from "./config.js";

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
  return app;
}
