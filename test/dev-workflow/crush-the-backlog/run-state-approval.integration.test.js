import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, setupBacklogRepo } from './helpers.js';

describe('crush-the-backlog: run-state.js approval integration tests', () => {
  let backlog;

  beforeEach(() => {
    backlog = setupBacklogRepo();
  });

  afterEach(() => {
    backlog.teardown();
  });

  const run = (...args) => backlog.runScript('run-state.js', args);

  function save(...args) {
    const result = run(...args);
    assert.equal(result.exitCode, 0, result.stderr);
    return result.stdout.trim();
  }

  const show = () => JSON.parse(save('show'));

  /** A branch with a recorded test merge. Returns the test merge. */
  function recordTest(checks = 'passed') {
    backlog.startIssue('issue-12');
    const [merge] = backlog.testMerges('issue-12');
    backlog.saveAgents(backlog.agentOn('issue-12'));
    save('tested', 'issue-12', '--test-merge', merge, '--checks', checks);
    return merge;
  }

  describe('show', () => {
    it('reports an approved merge', () => {
      const merge = recordTest();
      save('approve', 'issue-12', '--test-merge', merge);

      assert.equal(show().agents[0].merge, 'approved');
    });

    it('tells a merged branch from one without commits', () => {
      const merge = recordTest();
      backlog.git(['merge', '--ff-only', merge]);
      backlog.git(['branch', 'issue-15']);
      save('agent', 'issue-15', '--issue', '15');

      assert.deepEqual(show().agents.map(({ git }) => git.merged), [true, false]);
    });
  });

  describe('tested', () => {
    it('saves the test merge and its results', () => {
      const commit = recordTest();

      assert.deepEqual(show().agents[0].test, { commit, checks: 'passed' });
    });

    it('refuses a merge of an older commit of the branch', () => {
      const worktree = backlog.startIssue('issue-12');
      const [merge] = backlog.testMerges('issue-12');
      backlog.saveAgents(backlog.agentOn('issue-12'));
      backlog.commitFile('late.txt', worktree);

      assertFails(run('tested', 'issue-12', '--test-merge', merge, '--checks', 'passed'), /latest commit of issue-12/);
    });

    it('refuses a commit that is not a merge', () => {
      backlog.startIssue('issue-12');
      backlog.saveAgents(backlog.agentOn('issue-12'));

      assertFails(run('tested', 'issue-12', '--test-merge', 'issue-12', '--checks', 'passed'), /not a merge commit/);
    });
  });

  describe('approve', () => {
    it('refuses a test merge other than the latest one', () => {
      const old = recordTest();
      backlog.commitFile('new.txt');
      const [merge] = backlog.testMerges('issue-12');
      save('tested', 'issue-12', '--test-merge', merge, '--checks', 'passed');

      assertFails(run('approve', 'issue-12', '--test-merge', old), /not the latest recorded test/);
    });

    it('refuses failed checks', () => {
      const merge = recordTest('failed');

      assertFails(run('approve', 'issue-12', '--test-merge', merge), /checks of issue-12 failed/);
    });

    it('accepts failed checks when the user did', () => {
      const merge = recordTest('failed');

      save('approve', 'issue-12', '--test-merge', merge, '--accept-failed-checks');

      assert.equal(show().agents[0].merge, 'approved');
    });

    it('can be withdrawn', () => {
      const merge = recordTest();
      save('approve', 'issue-12', '--test-merge', merge);

      save('withdraw', 'issue-12');

      assert.match(show().agents[0].merge, /not approved/);
    });
  });
});
