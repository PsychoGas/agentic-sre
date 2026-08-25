import { beforeAll, describe, expect, it } from "vitest";
import "./setup.js";
import { RagIndex, chunkMarkdown } from "../rag/retriever.js";
import { SCENARIOS } from "../fleet/scenarios.js";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

// vitest virtualizes import.meta.url — resolve from the workspace cwd instead.
const corpus = process.env.SENTINEL_CORPUS_DIR ?? join(process.cwd(), "corpus");
let index: RagIndex;

beforeAll(() => {
  index = new RagIndex(corpus);
  index.reindex();
});

describe("markdown chunker", () => {
  it("splits by headings and keeps title context", () => {
    const md = [
      "# T",
      "",
      "Intro paragraph long enough to be indexed as its own retrieval unit.",
      "",
      "## Section A",
      "",
      "Alpha body text with several meaningful operational words for search.",
      "",
      "## Section B",
      "",
      "Beta body text also carrying enough substance to pass the size floor.",
      "",
      "## Tiny",
      "",
      "short note",
    ].join("\n");
    const chunks = chunkMarkdown("docs/x.md", md);
    const headings = chunks.map((c) => c.heading);
    expect(headings).toContain("Section A");
    expect(headings).toContain("Section B");
    // micro-section survives inside an overflow chunk
    const overflow = chunks.find((c) => c.heading.includes("notes") || c.text.includes("short note"));
    expect(overflow).toBeDefined();
    expect(chunks.every((c) => c.docTitle === "T")).toBe(true);
  });

  it("drops empty and micro sections", () => {
    const chunks = chunkMarkdown("d.md", "# T\n\n## Empty\n\n\n");
    expect(chunks.every((c) => c.text.length >= 40)).toBe(true);
  });
});

describe("retrieval relevance", () => {
  it("indexes the full corpus", () => {
    const stats = index.stats;
    expect(stats.chunks).toBeGreaterThan(30);
    expect(stats.docs.length).toBeGreaterThanOrEqual(11);
  });

  // Every fault scenario must retrieve its own runbook as the top hit.
  for (const sc of SCENARIOS) {
    it(`retrieves ${sc.groundTruth.runbookPath} as the top runbook for "${sc.id}" symptoms`, () => {
      const q = `${sc.alertName}: ${sc.summary}`;
      const hits = index.query(q, 5);
      expect(hits.length).toBeGreaterThan(0);
      // The matching runbook must appear in the top window and outrank every
      // other runbook (post-mortems may legitimately co-rank — they often
      // describe this exact incident pattern).
      const hitIdx = hits.findIndex((h) => h.docPath === sc.groundTruth.runbookPath);
      expect(hitIdx).toBeGreaterThanOrEqual(0);
      expect(hitIdx).toBeLessThanOrEqual(2);
      const firstRunbook = hits.find((h) => h.docPath.startsWith("runbooks/"));
      expect(firstRunbook!.docPath).toBe(sc.groundTruth.runbookPath);
    });
  }

  it("expands domain synonyms (oom -> memory)", () => {
    const hits = index.query("container keeps getting oomkilled", 3);
    expect(hits.some((h) => h.docPath.includes("oom-kill-loop"))).toBe(true);
  });

  it("returns post-mortems for incident-pattern queries", () => {
    const hits = index.query("deadlock storm billing migration unindexed FK", 4);
    expect(hits.some((h) => h.docPath.includes("postmortem"))).toBe(true);
  });
});
