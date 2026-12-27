import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { computeCosts } from '../../../plugins/dev-workflow/lib/cost-computation.js';

const EARLY = '2026-03-05T10:00:00Z';
const LATE = '2026-03-05T11:00:00Z';

const message = ({ at = EARLY, model = 'm', input = 0, output = 0, writes, reads } = {}) => ({
  model,
  timestamp: Date.parse(at),
  usage: {
    input_tokens: input, output_tokens: output,
    cache_creation_input_tokens: writes, cache_read_input_tokens: reads
  }
});

describe('lib: cost-computation.js computeCosts', () => {
  const free = () => 0;

  it('sums tokens and cost by model', () => {
    const messages = [
      message({ input: 100, output: 50, writes: 1000, reads: 500 }),
      message({ input: 200, output: 100, writes: 2000, reads: 1000 }),
      message({ model: 'other', input: 7 })
    ];

    assert.deepEqual(computeCosts(messages, null, () => 0.1), [
      { model: 'm', cost: 0.2, in: 300, out: 150, cacheWrites: '3k', cacheReads: '2k' },
      { model: 'other', cost: 0.1, in: 7, out: 0, cacheWrites: 0, cacheReads: 0 }
    ]);
  });

  it('excludes messages up to and including since', () => {
    const messages = [message({ input: 100 }), message({ at: LATE, input: 200 })];
    assert.deepEqual(computeCosts(messages, EARLY, free).map(row => row.in), [200]);
  });

  it('rounds to cents only after summing', () => {
    const messages = [1, 2, 3].map(input => message({ input }));
    assert.equal(computeCosts(messages, null, () => 0.004)[0].cost, 0.01);
  });

  it('leaves out models without usage', () => {
    const messages = [message({ model: 'unused' }), message({ input: 1 })];
    assert.deepEqual(computeCosts(messages, null, free).map(row => row.model), ['m']);
  });

  it('returns no rows without messages', () => {
    assert.deepEqual(computeCosts([], null, free), []);
  });
});
