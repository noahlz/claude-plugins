import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { realpathSync } from 'node:fs';
import { execGit, setupTestEnv, teardownTestEnv } from '../../lib/helpers.js';
import { derivedSessionId, runCostScript, runCostTrailer, setupGitRepo, writeTranscript } from '../commit-with-costs/helpers.js';

const PAST = '2026-01-01T00:00:00Z';

describe('view-cost-metrics: cost-workflow.js', () => {
  let testEnv;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
  });

  afterEach(() => teardownTestEnv(testEnv));

  /** Run the script, which must exit 0 in every case, and return its report. */
  const report = (input) => {
    const { stdout, exitCode } = runCostScript(testEnv, 'view-cost-metrics', 'cost-workflow.js', { input });
    assert.equal(exitCode, 0);
    return stdout;
  };
  const use = (...entries) => writeTranscript(testEnv, derivedSessionId(testEnv), entries);
  const costCommit = () => {
    const trailer = runCostTrailer(testEnv).stdout.trim();
    execGit(['commit', '--allow-empty', '-m', 'Add change', '--trailer', trailer], { cwd: testEnv.tmpDir });
  };

  it('shows all recorded usage by model, with a total, before the first cost commit', () => {
    use({ timestamp: PAST, usage: { cache_creation_input_tokens: 2000 } }, { timestamp: PAST, model: 'local', input: 7 });

    assert.equal(report(), `Project: \`${derivedSessionId(testEnv)}\`

**Main checkout: no cost commit yet, all recorded usage**

| Model | Cost | In | Out | Cache writes | Cache reads |
|---|--:|--:|--:|--:|--:|
| claude-test | $0.50 | 500,000 | 0 | 2k | 0 |
| local | $0.00 | 7 | 0 | 0 | 0 |
| **Total** | **$0.50** | | | | |
`);
  });

  for (const input of ['\n', "what's the \"next\" cost?\n"]) {
    it(`shows only usage since the last cost commit for ${JSON.stringify(input)}`, () => {
      use({ timestamp: PAST });
      costCommit();
      const text = report(input);
      assert.match(text, /Main checkout: since the last cost commit/);
      assert.doesNotMatch(text, /all recorded usage/);
    });
  }

  for (const input of ['ext\n', 'extended\n', 'full\n']) it(`adds the total for ${JSON.stringify(input)}`, () => {
    use({ timestamp: PAST });
    costCommit();
    use({ timestamp: PAST }, { timestamp: new Date(Date.now() + 3_600_000).toISOString(), input: 250_000 });

    const [, incremental, cumulative] = report(input).split('\n\n**');

    assert.match(incremental, /^Main checkout: since the last cost commit \(\d{4}-.*\*\*Total\*\* \| \*\*\$0\.25\*\*/s);
    assert.match(cumulative, /^Extended: all recorded usage of the repository.*\*\*Total\*\* \| \*\*\$0\.75\*\*/s);
  });

  it('says so when there is no usage since the last cost commit', () => {
    use({ timestamp: PAST });
    costCommit();
    assert.match(report(), /since the last cost commit \(.*\)\*\*\n\nNo usage\./);
  });

  it('shows other worktrees with unrecorded usage', () => {
    use({ timestamp: PAST }, { timestamp: PAST, cwd: `${realpathSync(testEnv.tmpDir)}/.claude/worktrees/a`, input: 250_000 });

    const [, main, worktree] = report().split('\n\n**');

    assert.match(main, /^Main checkout.*\$0\.50\*\*/s);
    assert.match(worktree, /^Worktree `\.claude\/worktrees\/a`.*\$0\.25\*\*/s);
  });

  it('prints an error as text when there is no usage', () => {
    assert.match(report(), /^Could not compute costs: No valid usage found/);
  });
});
