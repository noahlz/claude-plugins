import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv, teardownTestEnv, execGit, execNodeScript, getPluginScriptPath } from '../../lib/helpers.js';
import { setupGitRepo, addWorktree } from '../commit-with-costs/helpers.js';

const SCRIPT = getPluginScriptPath('dev-workflow', 'crush-the-backlog', 'prepare-merge.js');

describe('crush-the-backlog: prepare-merge.js integration tests', () => {
  let testEnv;
  let repo;
  let throwaway;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
    repo = realpathSync(testEnv.tmpDir);
    throwaway = join(repo, 'throwaway');
  });

  afterEach(() => {
    teardownTestEnv(testEnv);
  });

  function git(args, cwd = repo) {
    const result = execGit(args, { cwd });
    assert.equal(result.exitCode, 0, result.stderr);
    return result.stdout.trim();
  }

  function commitFile(file, cwd = repo) {
    writeFileSync(join(cwd, file), file);
    git(['add', file], cwd);
    git(['commit', '-m', `Add ${file}`], cwd);
  }

  const trackCosts = enabled => git(['config', 'crush-the-backlog.trackCosts', String(enabled)]);

  /** Create a branch with one commit in its own worktree. Returns the worktree. */
  function startIssue(branch) {
    const worktree = addWorktree(testEnv, branch);
    commitFile(`${branch}.txt`, worktree);
    return worktree;
  }

  /** Merge the branches one after the other in a throwaway worktree. Returns the test merges. */
  function testMerges(...branches) {
    git(['worktree', 'add', '--detach', throwaway, 'main']);
    return branches.map(branch => {
      git(['merge', '--no-ff', '-m', `Merge ${branch}`, branch], throwaway);
      return git(['rev-parse', 'HEAD'], throwaway);
    });
  }

  const prepare = (branch, testMerge) => execNodeScript(SCRIPT, {
    cwd: repo,
    args: ['--base', 'main', '--branch', branch, '--test-merge', testMerge]
  });

  function assertFails(result, reason) {
    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, reason);
    assert.equal(result.stdout, '');
  }

  it('prints a fast-forward to the tested commit when costs are not tracked', () => {
    trackCosts(false);
    startIssue('issue-12');
    const [merge] = testMerges('issue-12');

    const { exitCode, stdout } = prepare('issue-12', merge);

    assert.equal(exitCode, 0);
    assert.equal(stdout.trim(), `Cost tracking: off\nCheckout: ${repo}\nNext: git merge --ff-only ${merge}`);
  });

  it('points to the merge with costs when costs are tracked', () => {
    trackCosts(true);
    startIssue('issue-12');
    const [merge] = testMerges('issue-12');

    const { exitCode, stdout } = prepare('issue-12', merge);

    assert.equal(exitCode, 0);
    assert.match(stdout, /^Cost tracking: on$/m);
    assert.match(stdout, /^Next: follow "Merge with Costs" for issue-12$/m);
  });

  it('changes neither branch', () => {
    trackCosts(false);
    startIssue('issue-12');
    const [merge] = testMerges('issue-12');
    const before = git(['show-ref']);

    prepare('issue-12', merge);

    assert.equal(git(['show-ref']), before);
  });

  it('accepts the second of two fast-forwards tested together', () => {
    trackCosts(false);
    startIssue('issue-12');
    startIssue('issue-15');
    const [first, second] = testMerges('issue-12', 'issue-15');
    git(['merge', '--ff-only', first]);

    assert.equal(prepare('issue-15', second).exitCode, 0);
    git(['merge', '--ff-only', second]);
  });

  it('accepts the second of two cost merges tested together, whose base is a different commit', () => {
    trackCosts(true);
    startIssue('issue-12');
    startIssue('issue-15');
    const [, second] = testMerges('issue-12', 'issue-15');
    git(['merge', '--no-ff', '-m', 'Merge issue-12 with costs', 'issue-12']);

    assert.equal(prepare('issue-15', second).exitCode, 0);
  });

  it('says to switch branches when no checkout has the default branch', () => {
    trackCosts(false);
    startIssue('issue-12');
    const [merge] = testMerges('issue-12');
    git(['switch', '-c', 'other']);

    assert.match(prepare('issue-12', merge).stdout, /^First run there: git switch main$/m);
  });

  it('fails when the branch changed since the test', () => {
    trackCosts(false);
    const worktree = startIssue('issue-12');
    const [merge] = testMerges('issue-12');
    commitFile('late.txt', worktree);

    assertFails(prepare('issue-12', merge), /issue-12 changed since the test/);
  });

  for (const enabled of [true, false]) {
    it(`fails when the default branch changed since the test, with cost tracking ${enabled ? 'on' : 'off'}`, () => {
      trackCosts(enabled);
      startIssue('issue-12');
      const [merge] = testMerges('issue-12');
      commitFile('new.txt');

      assertFails(prepare('issue-12', merge), /main changed since the test/);
    });
  }

  it('fails when the user has not chosen about costs', () => {
    startIssue('issue-12');
    const [merge] = testMerges('issue-12');

    assertFails(prepare('issue-12', merge), /Cost tracking is unset/);
  });

  it('fails when the test commit is not a merge', () => {
    trackCosts(false);
    startIssue('issue-12');

    assertFails(prepare('issue-12', 'issue-12'), /not a merge commit/);
  });
});
