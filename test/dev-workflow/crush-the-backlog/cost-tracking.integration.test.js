import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { setupTestEnv, teardownTestEnv, execGit, execNodeScript, getPluginScriptPath } from '../../lib/helpers.js';
import { setupGitRepo, addWorktree } from '../commit-with-costs/helpers.js';

const SCRIPT = getPluginScriptPath('dev-workflow', 'crush-the-backlog', 'cost-tracking.js');

describe('crush-the-backlog: cost-tracking.js integration tests', () => {
  let testEnv;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
  });

  afterEach(() => {
    teardownTestEnv(testEnv);
  });

  const run = (args = [], cwd = testEnv.tmpDir) => execNodeScript(SCRIPT, { cwd, args });

  function assertPrints(result, expected) {
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
  }

  it('prints unset before the user has chosen', () => {
    assertPrints(run(), 'unset');
  });

  for (const choice of ['on', 'off']) {
    it(`remembers "${choice}"`, () => {
      assertPrints(run([choice]), choice);
      assertPrints(run(), choice);
    });
  }

  it('replaces an earlier choice', () => {
    run(['on']);
    run(['off']);

    assertPrints(run(), 'off');
  });

  it('shares the choice between worktrees', () => {
    run(['on'], addWorktree(testEnv, 'issue-12'));

    assertPrints(run(), 'on');
  });

  it('rejects an unknown choice without saving it', () => {
    const { exitCode, stderr } = run(['maybe']);

    assert.equal(exitCode, 1);
    assert.match(stderr, /Usage/);
    assertPrints(run(), 'unset');
  });

  it('fails on a saved value that is not a boolean', () => {
    execGit(['config', 'crush-the-backlog.trackCosts', 'maybe'], { cwd: testEnv.tmpDir });

    const { exitCode, stderr } = run();

    assert.equal(exitCode, 1);
    assert.match(stderr, /Could not read crush-the-backlog.trackCosts/);
  });
});
