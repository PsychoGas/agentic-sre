/** Dev utility: verify retrieval quality over the corpus. */
import { ragIndex } from "../src/rag/retriever.js";

const stats = ragIndex.reindex();
console.log(`indexed ${stats.docs} docs / ${stats.chunks} chunks\n`);
const queries = process.argv.slice(2);
for (const q of queries.length ? queries : [
  "deadlock on payments database ledger table",
  "pod OOMKilled crash loop memory limit",
  "tls certificate expiring renewal failing",
  "cache hit rate dropped evictions redis maxmemory",
  "high cpu traffic surge scale replicas",
]) {
  console.log("Q:", q);
  for (const h of ragIndex.query(q, 3)) {
    console.log(`  ${h.score.toFixed(2).padStart(6)}  ${h.docPath} :: ${h.heading}`);
  }
  console.log();
}
