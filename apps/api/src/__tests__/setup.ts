/** Test bootstrap: isolated data dir + deterministic offline brain. */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll } from "vitest";

process.env.SENTINEL_DATA_DIR = join(mkdtempSync(join(tmpdir(), "sentinel-test-")), "data");
delete process.env.GEMINI_API_KEY;
delete process.env.GROQ_API_KEY;
process.env.SENTINEL_LLM = "sentinel";
