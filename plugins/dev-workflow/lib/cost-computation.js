/**
 * Abbreviate a token count to a compact string (e.g. 213097 → "213k").
 * Values under 1000 are returned as-is (number). Cache counts are informational only.
 * @param {number} count
 * @returns {string|number}
 */
function abbreviateTokens(count) {
  if (count >= 1000) return `${Math.round(count / 1000)}k`;
  return count;
}

/**
 * Aggregate usage entries by model name, summing tokens and cost.
 * @param {Array} entries - Usage entries with {model, usage:{...}, costUSD}
 * @returns {Array} - [{model, cost, in, out, cacheWrites, cacheReads}] cost rounded to 2 decimal
 *   places; cacheWrites/cacheReads are abbreviated strings (e.g. "213k") — informational only
 */
export function aggregateEntriesByModel(entries) {
  const byModel = new Map();

  for (const entry of entries) {
    const key = entry.model || 'unknown';

    if (!byModel.has(key)) {
      byModel.set(key, { cost: 0, in: 0, out: 0, cacheWrites: 0, cacheReads: 0 });
    }

    const agg = byModel.get(key);
    // Token counts are nested under entry.usage; costUSD is at the top level
    agg.in += entry.usage?.inputTokens ?? 0;
    agg.out += entry.usage?.outputTokens ?? 0;
    agg.cacheWrites += entry.usage?.cacheCreationInputTokens ?? 0;
    agg.cacheReads += entry.usage?.cacheReadInputTokens ?? 0;
    agg.cost += entry.costUSD ?? 0;
  }

  return Array.from(byModel, ([model, agg]) => ({
    model,
    cost: Math.round(agg.cost * 100) / 100,
    in: agg.in,
    out: agg.out,
    cacheWrites: abbreviateTokens(agg.cacheWrites),
    cacheReads: abbreviateTokens(agg.cacheReads)
  }));
}

/**
 * Identity of an API call. ccusage's entries carry no message ID, but a copied transcript
 * repeats the original's timestamp (to the millisecond) and token counts.
 */
function entryKey({ timestamp, model, usage = {} }) {
  return [
    new Date(timestamp).getTime(), model,
    usage.inputTokens, usage.outputTokens, usage.cacheCreationInputTokens, usage.cacheReadInputTokens
  ].join('|');
}

/**
 * Compute per-model costs over the given sessions' combined usage.
 *
 * ccusage includes subagent transcripts and removes duplicates within one session. Copies of an
 * entry in a second session, as when a conversation is resumed elsewhere, are removed here.
 *
 * @param {Array<string>} sessionIds
 * @param {string|null} since - ISO 8601 cutoff, exclusive (null = all entries)
 * @param {(sessionId: string) => Promise<Array>} loadBlockData
 * @returns {Promise<Array>} Rows from aggregateEntriesByModel
 */
export async function computeCosts(sessionIds, since, loadBlockData) {
  const sessions = await Promise.all(sessionIds.map(loadBlockData));
  const sinceMs = since ? new Date(since).getTime() : -Infinity;

  const seen = new Set();
  const pooled = [];
  for (const blocks of sessions) {
    const fresh = blocks
      .flatMap(block => block.entries ?? [])
      .filter(entry => new Date(entry.timestamp).getTime() > sinceMs && !seen.has(entryKey(entry)));
    pooled.push(...fresh);
    fresh.forEach(entry => seen.add(entryKey(entry)));
  }

  return aggregateEntriesByModel(pooled);
}
