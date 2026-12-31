import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, setupBacklogRepo } from './helpers.js';

describe('crush-the-backlog: prepare-merge.js integration tests', () => {
  let backlog;

  beforeEach(() => {
    backlog = setupBacklogRepo();
  });

  afterEach(() => {
    backlog.teardown();
  });

  const trackCosts = enabled => backlog.git(['config', 'crush-the-backlog.trackCosts', String(enabled)]);
  const prepare = branch => backlog.runScript('prepare-merge.js', ['--branch', branch]);

  /** An agent whose latest test merge passed and was approved, unless `changes` says otherwise. */
  const approvedAgent = (branch, commit, changes = {}) => ({
    branch, issues: [12], files: [], test: { commit, checks: 'passed' }, approved: commit, ...changes
  });

  /** Test the merges of the branches together, and save them as approved. Returns the test merges. */
  function approveTogether(...branches) {
    branches.forEach(branch => backlog.startIssue(branch));
    const merges = backlog.testMerges(...branches);
    backlog.saveAgents(...branches.map((branch, index) => approvedAgent(branch, merges[index])));
    return merges;
  }

  it('prints a fast-forward to the tested commit when costs are not tracked', () => {
    trackCosts(false);
    const [merge] = approveTogether('issue-12');

    const { exitCode, stdout } = prepare('issue-12');

    assert.equal(exitCode, 0);
    assert.equal(
      stdout.trim(),
      `Cost tracking: off\nTest merge: ${merge}\nCheckout: ${backlog.repo}\nNext: git merge --ff-only ${merge}`
    );
  });

  it('points to the merge with costs when costs are tracked', () => {
    trackCosts(true);
    approveTogether('issue-12');

    const { exitCode, stdout } = prepare('issue-12');

    assert.equal(exitCode, 0);
    assert.match(stdout, /^Cost tracking: on$/m);
    assert.match(stdout, /^Next: follow "Merge with Costs" for issue-12$/m);
  });

  it('changes neither branch', () => {
    trackCosts(false);
    approveTogether('issue-12');
    const before = backlog.git(['show-ref']);

    prepare('issue-12');

    assert.equal(backlog.git(['show-ref']), before);
  });

  it('accepts the second of two fast-forwards tested together', () => {
    trackCosts(false);
    const [first, second] = approveTogether('issue-12', 'issue-15');
    backlog.git(['merge', '--ff-only', first]);

    assert.equal(prepare('issue-15').exitCode, 0);
    backlog.git(['merge', '--ff-only', second]);
  });

  it('accepts the second of two cost merges tested together, whose base is a different commit', () => {
    trackCosts(true);
    approveTogether('issue-12', 'issue-15');
    backlog.git(['merge', '--no-ff', '-m', 'Merge issue-12 with costs', 'issue-12']);

    assert.equal(prepare('issue-15').exitCode, 0);
  });

  it('says to switch branches when no checkout has the default branch', () => {
    trackCosts(false);
    approveTogether('issue-12');
    backlog.git(['switch', '-c', 'other']);

    assert.match(prepare('issue-12').stdout, /^First run there: git switch main$/m);
  });

  for (const enabled of [true, false]) {
    it(`fails when the default branch changed since the test, with cost tracking ${enabled ? 'on' : 'off'}`, () => {
      trackCosts(enabled);
      approveTogether('issue-12');
      backlog.commitFile('new.txt');

      assertFails(prepare('issue-12'), /main changed since the test/);
    });
  }

  it('fails when the user has not chosen about costs', () => {
    approveTogether('issue-12');

    assertFails(prepare('issue-12'), /Cost tracking is unset/);
  });

  it('fails when no run is saved', () => {
    trackCosts(false);

    assertFails(prepare('issue-12'), /No saved run/);
  });

  it('fails when the merge was not tested', () => {
    trackCosts(false);
    backlog.startIssue('issue-12');
    backlog.saveAgents({ branch: 'issue-12', issues: [12], files: [] });

    assertFails(prepare('issue-12'), /no recorded test/);
  });

  it('fails when the merge was not approved', () => {
    trackCosts(false);
    backlog.startIssue('issue-12');
    const [merge] = backlog.testMerges('issue-12');
    backlog.saveAgents(approvedAgent('issue-12', merge, { approved: undefined }));

    assertFails(prepare('issue-12'), /not approved/);
  });

  it('fails when the branch changed since the test', () => {
    trackCosts(false);
    const worktree = backlog.startIssue('issue-12');
    const [merge] = backlog.testMerges('issue-12');
    backlog.saveAgents(approvedAgent('issue-12', merge));
    backlog.commitFile('late.txt', worktree);

    assertFails(prepare('issue-12'), /issue-12 changed since the test/);
  });

  it('fails when the branch changed since the approval and was tested again', () => {
    trackCosts(false);
    const worktree = backlog.startIssue('issue-12');
    const [approved] = backlog.testMerges('issue-12');
    backlog.commitFile('late.txt', worktree);
    const [merge] = backlog.testMerges('issue-12');
    backlog.saveAgents(approvedAgent('issue-12', merge, { approved }));

    assertFails(prepare('issue-12'), /changed since the user approved it/);
  });

  describe('when only the default branch changed since the approval and the merge was tested again', () => {
    function retest(checks) {
      trackCosts(false);
      backlog.startIssue('issue-12');
      const [approved] = backlog.testMerges('issue-12');
      backlog.commitFile('new.txt');
      const [commit] = backlog.testMerges('issue-12');
      backlog.saveAgents(approvedAgent('issue-12', commit, { approved, test: { commit, checks } }));
    }

    it('keeps the approval', () => {
      retest('passed');

      assert.equal(prepare('issue-12').exitCode, 0);
    });

    it('fails when the checks failed', () => {
      retest('failed');

      assertFails(prepare('issue-12'), /failed in a test after the approval/);
    });
  });

  it('fails when a conflict was resolved differently since the approval', () => {
    trackCosts(false);
    backlog.startIssue('issue-12', 'shared.txt');
    backlog.commitFile('shared.txt', backlog.repo, 'main');
    const approved = backlog.testConflictingMerge('issue-12', 'shared.txt', 'both');
    const merge = backlog.testConflictingMerge('issue-12', 'shared.txt', 'other');
    backlog.saveAgents(approvedAgent('issue-12', merge, { approved }));

    assertFails(prepare('issue-12'), /conflict resolution for issue-12 changed/);
  });
});
