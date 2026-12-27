import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { priceCachePath, priceData, setupTestEnv, teardownTestEnv, TEST_MODEL, writePriceCache } from './helpers.js';
import { loadPrices, priceMessage } from '../../../plugins/dev-workflow/lib/pricing.js';

const NOW = Date.parse('2026-03-05T10:00:00Z');
const HOUR = 3_600_000;
const NEW_MODEL = { ...TEST_MODEL, id: 'claude-new', match: { equals: 'claude-new' } };

describe('lib: pricing.js', () => {
  let testEnv;
  let savedCacheHome;
  let notes;

  beforeEach(() => {
    testEnv = setupTestEnv();
    savedCacheHome = process.env.XDG_CACHE_HOME;
    process.env.XDG_CACHE_HOME = testEnv.tmpDir;
    notes = mock.method(console, 'error', () => {});
  });

  afterEach(() => {
    notes.mock.restore();
    if (savedCacheHome === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = savedCacheHome;
    teardownTestEnv(testEnv);
  });

  const serving = (data) => mock.fn(async () => ({ ok: true, json: async () => data }));
  const offline = () => mock.fn(async () => { throw new Error('offline'); });
  const load = (fetch, { models = ['claude-test'], at = NOW } = {}) => loadPrices(models, { fetch, now: () => at });
  const cached = () => JSON.parse(readFileSync(priceCachePath(testEnv.tmpDir), 'utf8'));
  const cache = (options) => writePriceCache(testEnv.tmpDir, options);
  const noteText = () => notes.mock.calls.map(call => call.arguments[0]).join('\n');

  describe('priceMessage', () => {
    const M = 1_000_000;
    const price = (usage, model = 'claude-test') => priceMessage({ model, timestamp: NOW, usage: { input_tokens: 0, output_tokens: 0, ...usage } });
    const loadModel = async (model) => {
      cache({ fetchedAt: NOW, data: priceData([model]) });
      await load(offline());
    };

    it('charges each kind of token at its own rate', async () => {
      await loadModel(TEST_MODEL);
      const cost = price({
        input_tokens: M,
        output_tokens: M,
        cache_read_input_tokens: M,
        cache_creation_input_tokens: 2 * M,
        cache_creation: { ephemeral_5m_input_tokens: M, ephemeral_1h_input_tokens: M }
      });
      assert.equal(cost.toFixed(4), (1 + 10 + 0.1 + 2 + 3).toFixed(4));
    });

    it('charges cache writes at the 5-minute rate when they have no split', async () => {
      await loadModel(TEST_MODEL);
      assert.equal(price({ cache_creation_input_tokens: M }), 2);
    });

    it('charges the higher rate when only cache reads take the prompt over the limit', async () => {
      const tiered = (base) => ({ base, tiers: [{ start: 100_000, price: base * 5 }] });
      await loadModel({ ...TEST_MODEL, prices: { input_mtok: tiered(1), output_mtok: tiered(10), cache_read_mtok: tiered(0.1) } });

      const usage = { input_tokens: 1000, output_tokens: 1000 };
      assert.equal(price(usage).toFixed(6), '0.011000');
      assert.equal(price({ ...usage, cache_read_input_tokens: 100_000 }).toFixed(6), '0.105000');
    });

    it('charges the fast rate for fast mode', async () => {
      await loadModel({ ...TEST_MODEL, price_variants: [{ when: { speed: 'fast' }, prices: { input_mtok: 2 } }] });
      assert.deepEqual([price({ input_tokens: M, speed: 'standard' }), price({ input_tokens: M, speed: 'fast' })], [1, 2]);
    });
  });

  describe('loadPrices', () => {
    it('makes no request within 24 hours of the last download', async () => {
      await load(serving(priceData()));
      const fetch = offline();
      await load(fetch, { at: NOW + 23 * HOUR });
      assert.equal(fetch.mock.callCount(), 0);
    });

    it('downloads again after 24 hours', async () => {
      await load(serving(priceData()));
      const fetch = serving(priceData());
      await load(fetch, { at: NOW + 25 * HOUR });
      assert.equal(fetch.mock.callCount(), 1);
      assert.equal(cached().fetchedAt, NOW + 25 * HOUR);
    });

    it('caches only the units and the Anthropic provider', async () => {
      const data = priceData();
      await load(serving({ ...data, providers: [...data.providers, { ...data.providers[0], id: 'other' }] }));
      assert.deepEqual(cached(), { fetchedAt: NOW, data });
    });

    it('uses an old cache, with a note, when the download fails', async () => {
      cache({ fetchedAt: NOW - 90 * 24 * HOUR });
      await load(offline());
      assert.equal(priceMessage({ model: 'claude-test', timestamp: NOW, usage: { input_tokens: 1e6, output_tokens: 0 } }), 1);
      assert.match(noteText(), /offline.*Using prices from 2025-12-05/);
    });

    it('keeps an old cache when the downloaded data is invalid', async () => {
      cache({ fetchedAt: NOW - 25 * HOUR });
      await load(serving({ providers: priceData().providers }));
      assert.equal(cached().fetchedAt, NOW - 25 * HOUR);
    });

    it('fails when the download fails and there is no cache', async () => {
      await assert.rejects(load(offline()), /Could not download Claude prices \(offline\)/);
    });

    for (const [name, content] of Object.entries({
      'is not JSON': '{ broken',
      'holds invalid prices': JSON.stringify({ fetchedAt: NOW, data: {} })
    })) {
      it(`replaces a cache file that ${name}`, async () => {
        cache();
        writeFileSync(priceCachePath(testEnv.tmpDir), content);
        await load(serving(priceData()));
        assert.deepEqual(cached(), { fetchedAt: NOW, data: priceData() });
      });
    }

    it('downloads once more for a Claude model missing from the cache', async () => {
      cache({ fetchedAt: NOW });
      const fetch = serving(priceData([TEST_MODEL, NEW_MODEL]));
      await load(fetch, { models: ['claude-test', 'claude-new'] });
      assert.equal(fetch.mock.callCount(), 1);
    });

    it('fails, naming the model, when a Claude model is still unknown after one more download', async () => {
      cache({ fetchedAt: NOW });
      const fetch = serving(priceData());
      await assert.rejects(load(fetch, { models: ['claude-new'] }), /No price found for claude-new/);
      assert.equal(fetch.mock.callCount(), 1);
    });

    it('does not repeat a download that just ran for an unknown Claude model', async () => {
      const fetch = serving(priceData());
      await assert.rejects(load(fetch, { models: ['claude-new'] }), /No price found for claude-new/);
      assert.equal(fetch.mock.callCount(), 1);
    });

    it('counts another unknown model as $0, with a note and no request', async () => {
      cache({ fetchedAt: NOW });
      const fetch = offline();
      await load(fetch, { models: ['minimax-m2.1:cloud'] });

      const usage = { input_tokens: 1e6, output_tokens: 1e6 };
      assert.equal(priceMessage({ model: 'minimax-m2.1:cloud', timestamp: NOW, usage }), 0);
      assert.match(noteText(), /minimax-m2\.1:cloud/);
      assert.equal(fetch.mock.callCount(), 0);
    });
  });
});
