import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { createCostTrailer } from '../../../plugins/dev-workflow/skills/commit-with-costs/scripts/cost-trailer.js';
import { parseTrailer } from './helpers.js';

const SINCE = '2026-03-05T10:00:00Z';
const COSTS = [{ model: 'm', cost: 1.5, in: 10, out: 20, cacheWrites: '2k', cacheReads: 0 }];

/** Create the trailer for a project with no config, whose session ID is "-no-such-project". */
function create({ anchor = null, costs = COSTS, ...deps } = {}) {
  return createCostTrailer({
    env: { CLAUDE_PROJECT_DIR: '/no/such/project' },
    deps: {
      getLastCostCommitDate: () => anchor,
      computeCosts: async (sessionId, since) => ({ success: true, method: since ? 'inc' : 'cum', since, costs }),
      ...deps
    }
  });
}

describe('commit-with-costs: cost-trailer.js unit tests', () => {
  it('writes an incremental trailer with keys in the established order', async () => {
    const trailer = parseTrailer(await create({ anchor: SINCE }));

    assert.deepEqual(trailer, { method: 'inc', cost: COSTS, since: SINCE, sessionId: '-no-such-project' });
    assert.deepEqual(Object.keys(trailer), ['method', 'cost', 'since', 'sessionId']);
  });

  it('omits since from a cumulative trailer', async () => {
    const trailer = parseTrailer(await create());

    assert.deepEqual(trailer, { method: 'cum', cost: COSTS, sessionId: '-no-such-project' });
  });

  it('rejects when cost computation fails', async () => {
    const computeCosts = async () => ({ success: false, error: 'ccusage exploded' });

    await assert.rejects(create({ computeCosts }), /ccusage exploded/);
  });

  it('rejects when there is no usage since the last cost commit', async () => {
    await assert.rejects(create({ anchor: SINCE, costs: [] }), /No valid usage found for session -no-such-project since 2026/);
  });

  it('rejects instead of falling back to cumulative when the anchor lookup fails', async () => {
    const getLastCostCommitDate = () => { throw new Error('git log failed'); };

    await assert.rejects(create({ getLastCostCommitDate }), /git log failed/);
  });
});
