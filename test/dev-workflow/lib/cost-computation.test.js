import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { computeCosts, aggregateEntriesByModel } from '../../../plugins/dev-workflow/lib/cost-computation.js';

describe('lib/cost-computation.js', () => {
  describe('aggregateEntriesByModel', () => {
    it('aggregates entries by model name', () => {
      const entries = [
        { model: 'claude-sonnet-4-6', usage: { inputTokens: 100, outputTokens: 50, cacheCreationInputTokens: 1000, cacheReadInputTokens: 500 }, costUSD: 0.10 },
        { model: 'claude-sonnet-4-6', usage: { inputTokens: 200, outputTokens: 100, cacheCreationInputTokens: 2000, cacheReadInputTokens: 1000 }, costUSD: 0.20 }
      ];
      const result = aggregateEntriesByModel(entries);
      assert.equal(result.length, 1);
      assert.equal(result[0].model, 'claude-sonnet-4-6');
      assert.equal(result[0].in, 300);
      assert.equal(result[0].out, 150);
      assert.equal(result[0].cacheWrites, '3k');
      assert.equal(result[0].cacheReads, '2k');
      assert.equal(result[0].cost, 0.30);
    });

    it('keeps different models separate', () => {
      const entries = [
        { model: 'claude-sonnet-4-6', usage: { inputTokens: 100, outputTokens: 50, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 }, costUSD: 0.10 },
        { model: 'claude-haiku-4-5', usage: { inputTokens: 500, outputTokens: 200, cacheCreationInputTokens: 0, cacheReadInputTokens: 0 }, costUSD: 0.02 }
      ];
      const result = aggregateEntriesByModel(entries);
      assert.equal(result.length, 2);
      const sonnet = result.find(r => r.model === 'claude-sonnet-4-6');
      const haiku = result.find(r => r.model === 'claude-haiku-4-5');
      assert.ok(sonnet, 'Should have sonnet entry');
      assert.equal(sonnet.in, 100);
      assert.ok(haiku, 'Should have haiku entry');
      assert.equal(haiku.in, 500);
    });

    it('uses "unknown" for entries with no model', () => {
      const entries = [
        { usage: { inputTokens: 100, outputTokens: 50 }, costUSD: 0.10 }
      ];
      const result = aggregateEntriesByModel(entries);
      assert.equal(result[0].model, 'unknown');
    });

    it('rounds cost to 2 decimal places', () => {
      const entries = [
        { model: 'test', usage: { inputTokens: 1, outputTokens: 1 }, costUSD: 0.125 }
      ];
      const result = aggregateEntriesByModel(entries);
      assert.equal(result[0].cost, 0.13);
    });

    it('defaults cache token fields to 0 when absent from entry.usage', () => {
      const entries = [
        { model: 'test', usage: { inputTokens: 10, outputTokens: 5 }, costUSD: 0.01 }
      ];
      const result = aggregateEntriesByModel(entries);
      assert.equal(result[0].cacheWrites, 0);
      assert.equal(result[0].cacheReads, 0);
    });

    it('handles empty array', () => {
      const result = aggregateEntriesByModel([]);
      assert.deepEqual(result, []);
    });
  });

  describe('computeCosts', () => {
    const entry = (timestamp, input, model = 'm') => ({
      model, timestamp, costUSD: 0.1, usage: { inputTokens: input, outputTokens: 0 }
    });
    const EARLY = '2026-03-05T10:00:00Z';
    const LATE = '2026-03-05T11:00:00Z';
    /** Input tokens per model over sessions given as { sessionId: blocks }. */
    const inputs = async (sessions, since = null) => Object.fromEntries(
      (await computeCosts(Object.keys(sessions), since, async id => sessions[id])).map(row => [row.model, row.in])
    );

    it('sums every entry when since is null', async () => {
      assert.deepEqual(await inputs({ a: [{ entries: [entry(EARLY, 100), entry(LATE, 200)] }] }), { m: 300 });
    });

    it('excludes entries up to and including since', async () => {
      assert.deepEqual(await inputs({ a: [{ entries: [entry(EARLY, 100), entry(LATE, 200)] }] }, EARLY), { m: 200 });
    });

    it('combines blocks and keeps models separate', async () => {
      const blocks = [{ entries: [entry(EARLY, 100)] }, { entries: [entry(LATE, 200), entry(LATE, 5, 'other')] }];
      assert.deepEqual(await inputs({ a: blocks }), { m: 300, other: 5 });
    });

    it('applies the same cutoff to every session', async () => {
      const sessions = {
        a: [{ entries: [entry(EARLY, 1), entry(LATE, 2)] }],
        b: [{ entries: [entry(EARLY, 4), entry(LATE, 8)] }]
      };
      assert.deepEqual(await inputs(sessions, EARLY), { m: 10 });
    });

    it('counts an entry copied to a second session once', async () => {
      const blocks = [{ entries: [entry(EARLY, 100)] }];
      assert.deepEqual(await inputs({ a: blocks, b: blocks }), { m: 100 });
    });

    it('returns no rows for a session without entries', async () => {
      assert.deepEqual(await inputs({ a: [], b: [{}] }), {});
    });

    it('rejects when loading fails', async () => {
      await assert.rejects(computeCosts(['a'], null, async () => { throw new Error('ccusage error'); }), /ccusage error/);
    });
  });
});
