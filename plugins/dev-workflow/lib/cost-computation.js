import { priceMessage } from './pricing.js';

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
 * Sum usage and cost by model, leaving out models without usage.
 * @param {Array} messages - From readMessages in transcripts.js
 * @param {string|null} since - ISO 8601 cutoff, exclusive (null = all messages)
 * @param {(message: object) => number} price - USD cost of one message
 * @returns {Array} - [{model, cost, in, out, cacheWrites, cacheReads}] `in` is uncached input only;
 *   cost is rounded to 2 decimal places; cacheWrites/cacheReads are abbreviated strings (e.g. "213k")
 */
export function computeCosts(messages, since, price = priceMessage) {
  const sinceMs = since ? Date.parse(since) : -Infinity;
  const byModel = new Map();

  for (const message of messages) {
    if (message.timestamp <= sinceMs) continue;

    const { model, usage } = message;
    const sum = byModel.get(model) ?? { cost: 0, in: 0, out: 0, cacheWrites: 0, cacheReads: 0 };
    sum.cost += price(message);
    sum.in += usage.input_tokens;
    sum.out += usage.output_tokens;
    sum.cacheWrites += usage.cache_creation_input_tokens ?? 0;
    sum.cacheReads += usage.cache_read_input_tokens ?? 0;
    byModel.set(model, sum);
  }

  return Array.from(byModel, ([model, sum]) => ({
    model,
    cost: Math.round(sum.cost * 100) / 100,
    in: sum.in,
    out: sum.out,
    cacheWrites: abbreviateTokens(sum.cacheWrites),
    cacheReads: abbreviateTokens(sum.cacheReads)
  })).filter(row => row.in > 0 || row.out > 0 || row.cost > 0);
}
