import "server-only";
import { createHash } from "node:crypto";
import { DEMO_DOCUMENT_ORDER, type DemoDocuments } from "./build/documents";
import type { Taxonomy } from "./taxonomy";

/**
 * Fingerprints of a built batch (pure). The production marketplace seed
 * stores both on its batch at the first attempt; a resumed attempt must build
 * the same documents again, so it never mixes two different worlds in one
 * batch (production.ts).
 *
 * Documents are hashed as JSON (ObjectIds as hex, dates as ISO strings), one
 * line per document, collections in insert order. Field order is the order
 * the builder writes, which is fixed by the code.
 */

/** SHA-256 (hex) of every document of a built batch. */
export function documentsDigest(documents: DemoDocuments): string {
  const hash = createHash("sha256");
  for (const name of DEMO_DOCUMENT_ORDER) {
    hash.update(`${name}\n`);
    for (const document of documents[name]) hash.update(`${JSON.stringify(document)}\n`);
  }
  return hash.digest("hex");
}

/** SHA-256 (hex) of what the builder reads from the taxonomy: categories in order, their weights and skills. */
export function taxonomyDigest(taxonomy: Taxonomy): string {
  const hash = createHash("sha256");
  for (const category of taxonomy.categories) {
    hash.update(`${category.id.toHexString()}|${category.slug}|${category.name}|${category.weight}\n`);
    for (const skill of category.skills) hash.update(`  ${skill.id.toHexString()}|${skill.slug}|${skill.name}\n`);
  }
  return hash.digest("hex");
}
