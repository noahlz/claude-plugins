import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertFails, setupBacklogRepo } from './helpers.js';

describe('crush-the-backlog: test-merge.js integration tests', () => {
  let backlog;
  let temporary;

  beforeEach(() => {
    backlog = setupBacklogRepo();
    temporary = join(backlog.repo, '.git', 'temporary');
    mkdirSync(temporary);
  });

  afterEach(() => {
    backlog.teardown();
  });

  const run = (args, cwd) => backlog.runScript('test-merge.js', args, cwd, { TMPDIR: temporary });
  const check = (...args) => run(['check', 'issue-12', ...args]);
  const worktreeIn = output => output.match(/^Worktree: (.+)$/m)[1];
  const testMergeIn = (output, branch) => output.match(new RegExp(`^Test merge of ${branch}: (.+)$`, 'm'))[1];

  function create(args = ['issue-12'], cwd = backlog.repo) {
    const { exitCode, stdout, stderr } = run(['create', '--base', 'main', ...args], cwd);
    assert.equal(exitCode, 0, stderr);
    return stdout;
  }

  /** Start a merge of issue-12 that conflicts in shared.txt. Returns the result and the throwaway worktree. */
  function createConflict(...laterBranches) {
    backlog.startIssue('issue-12', 'shared.txt');
    backlog.commitFile('shared.txt', backlog.repo, 'main');
    const result = run(['create', 'issue-12', ...laterBranches, '--base', 'main']);
    return { result, worktree: result.stderr.match(/needs your work in (.+)$/m)[1] };
  }

  function resolveConflict(worktree) {
    writeFileSync(join(worktree, 'shared.txt'), 'both');
    backlog.git(['add', 'shared.txt'], worktree);
  }

  describe('create', () => {
    it('merges the branch into the base in a detached worktree', () => {
      backlog.startIssue('issue-12');

      const output = create();

      const merge = testMergeIn(output, 'issue-12');
      const worktree = worktreeIn(output);
      assert.equal(backlog.git(['rev-parse', 'HEAD'], worktree), merge);
      assert.equal(backlog.git(['rev-parse', '--abbrev-ref', 'HEAD'], worktree), 'HEAD');
      assert.equal(
        backlog.git(['rev-parse', `${merge}^1`, `${merge}^2`]),
        backlog.git(['rev-parse', 'main', 'issue-12'])
      );
    });

    it('moves no branch', () => {
      backlog.startIssue('issue-12');
      const before = backlog.git(['show-ref']);

      create();

      assert.equal(backlog.git(['show-ref']), before);
    });

    it('takes the base and the issue numbers from the saved run', () => {
      backlog.startIssue('issue-12');
      backlog.saveAgents(backlog.agentOn('issue-12', { issues: [12, 15] }));

      const { stdout } = run(['create', 'issue-12']);

      const message = backlog.git(['log', '-1', '--format=%B', testMergeIn(stdout, 'issue-12')]);
      assert.equal(message, 'Merge issue-12 (#12, #15)');
    });

    it('adds trailers that git recognizes', () => {
      backlog.startIssue('issue-12');

      const output = create(['issue-12', '--trailer', 'Issue: 12', '--trailer', 'Reviewed-by: A']);

      const trailers = backlog.git(['log', '-1', '--format=%(trailers)', testMergeIn(output, 'issue-12')]);
      assert.equal(trailers, 'Issue: 12\nReviewed-by: A');
    });

    it('creates a test merge that run-state.js accepts', () => {
      backlog.startIssue('issue-12');
      backlog.saveAgents(backlog.agentOn('issue-12'));
      const merge = testMergeIn(create(), 'issue-12');

      const { exitCode } = backlog.runScript(
        'run-state.js', ['tested', 'issue-12', '--test-merge', merge, '--checks', 'passed']
      );

      assert.equal(exitCode, 0);
    });

    it('replaces the earlier test merge of the branch', () => {
      const issue = backlog.startIssue('issue-12');
      const first = create();
      writeFileSync(join(worktreeIn(first), 'left-over.txt'), '');
      backlog.commitFile('late.txt', issue);

      const second = create();

      assert.equal(worktreeIn(second), worktreeIn(first));
      assert.ok(existsSync(join(worktreeIn(second), 'late.txt')));
      assert.ok(!existsSync(join(worktreeIn(second), 'left-over.txt')));
    });

    it('replaces a test merge whose folder was deleted', () => {
      backlog.startIssue('issue-12');
      rmSync(worktreeIn(create()), { recursive: true });

      assert.ok(existsSync(worktreeIn(create())));
    });

    it('merges several branches one after the other', () => {
      backlog.startIssue('issue-12');
      backlog.startIssue('issue-15');

      const output = create(['issue-12', 'issue-15']);

      const second = testMergeIn(output, 'issue-15');
      assert.equal(backlog.git(['rev-parse', `${second}^1`]), testMergeIn(output, 'issue-12'));
      assert.equal(backlog.git(['rev-parse', `${second}^2`]), backlog.git(['rev-parse', 'issue-15']));
    });

    it('keeps the test merges of different checkouts apart', () => {
      const issue = backlog.startIssue('issue-12');

      const orchestrator = worktreeIn(create());
      const agent = worktreeIn(create(['issue-12'], issue));

      assert.notEqual(agent, orchestrator);
      assert.ok(existsSync(orchestrator));
    });

    it('fails without a saved run or --base', () => {
      backlog.startIssue('issue-12');

      assertFails(run(['create', 'issue-12']), /Pass --base/);
    });

    it('fails when a branch does not exist', () => {
      assertFails(run(['create', 'issue-12', '--base', 'main']), /No such branch: issue-12/);
    });

    it('fails when the branch has nothing to merge', () => {
      backlog.git(['branch', 'issue-12']);

      assertFails(run(['create', 'issue-12', '--base', 'main']), /issue-12 has nothing to merge/);
    });
  });

  describe('when the merge conflicts', () => {
    it('lists the conflicting files and keeps the worktree', () => {
      const { result, worktree } = createConflict();

      assertFails(result, /^shared\.txt$/m);
      assert.ok(existsSync(worktree));
    });

    it('commits the staged resolution with the standard message', () => {
      const { worktree } = createConflict();
      resolveConflict(worktree);

      const { stdout } = run(['continue', 'issue-12']);

      const merge = testMergeIn(stdout, 'issue-12');
      assert.equal(backlog.git(['show', `${merge}:shared.txt`]), 'both');
      assert.equal(backlog.git(['log', '-1', '--format=%B', merge]), 'Merge issue-12');
    });

    it('merges the remaining branches afterwards', () => {
      backlog.startIssue('issue-15');
      const { worktree } = createConflict('issue-15');
      resolveConflict(worktree);

      const { stdout } = run(['continue', 'issue-12']);

      assert.equal(
        backlog.git(['rev-parse', `${testMergeIn(stdout, 'issue-15')}^1`]), testMergeIn(stdout, 'issue-12')
      );
    });

    it('does not continue while the file is unresolved', () => {
      createConflict();

      assertFails(run(['continue', 'issue-12']), /Not staged[^]*shared\.txt/);
    });

    it('does not run checks before the merge is finished', () => {
      createConflict();

      assertFails(check('--check', 'true'), /is not finished/);
    });
  });

  describe('check', () => {
    let worktree;

    beforeEach(() => {
      backlog.startIssue('issue-12');
      worktree = worktreeIn(create());
    });

    it('runs the setup and then the checks in the worktree', () => {
      const { exitCode, stdout } = check(
        '--setup', 'echo ready > setup.tmp', '--check', 'test -f issue-12.txt', '--check', 'grep -q "ready" setup.tmp'
      );

      assert.equal(exitCode, 0);
      assert.match(stdout, /^passed: test -f issue-12\.txt$/m);
      assert.match(stdout, /^passed: grep -q "ready" setup\.tmp$/m);
    });

    it('prints the exit code and output of a failed check, and still runs the others', () => {
      const { exitCode, stdout } = check('--check', 'echo broken; exit 3', '--check', 'true');

      assert.equal(exitCode, 1);
      assert.match(stdout, /^FAILED \(exit code 3\): echo broken; exit 3\nLog: .+\n {2}broken$/m);
      assert.match(stdout, /^passed: true$/m);
    });

    it('does not run the checks when the setup failed', () => {
      const { exitCode, stdout } = check('--setup', 'exit 4', '--check', 'touch ran');

      assert.equal(exitCode, 1);
      assert.match(stdout, /^FAILED \(exit code 4\): exit 4$/m);
      assert.ok(!existsSync(join(worktree, 'ran')));
    });

    it('holds the test lock while the checks run', () => {
      const lock = join(backlog.repo, '.git', 'crush-the-backlog-tests.lock');

      assert.equal(check('--check', `test -d '${lock}'`).exitCode, 0);
    });

    it('exits with 75 when it gives up waiting for the lock', () => {
      const lock = join(backlog.repo, '.git', 'crush-the-backlog-tests.lock');
      mkdirSync(lock);
      writeFileSync(join(lock, `${process.pid}-test`), '');

      const { exitCode } = check('--wait', '0', '--check', 'touch ran');

      assert.equal(exitCode, 75);
      assert.ok(!existsSync(join(worktree, 'ran')));
    });

    it('names files that the checks changed', () => {
      const { stdout } = check('--check', 'echo new > issue-12.txt');

      assert.match(stdout, /not part of the test merge:\n ?M issue-12\.txt/);
    });

    it('fails without a check', () => {
      assertFails(check(), /Missing --check/);
    });
  });

  describe('check after an earlier pass', () => {
    const CHECK = ['--check', 'echo run >> "$RUNS"'];
    let issue;

    beforeEach(() => {
      issue = backlog.startIssue('issue-12');
      backlog.runScript('unchecked-files.js', ['docs/**']);
      mkdirSync(join(issue, 'docs'));
    });

    /** Test the merge again. Returns whether the checks ran. */
    function runsChecks(args = CHECK, branches = ['issue-12']) {
      create(branches);
      const runs = join(temporary, 'runs');
      rmSync(runs, { force: true });
      const { exitCode, stderr } = run(['check', 'issue-12', ...args.map(arg => arg.replace('$RUNS', runs))]);
      assert.equal(exitCode, 0, stderr);
      return existsSync(runs);
    }

    it('carries the result over when only unchecked files changed', () => {
      assert.ok(runsChecks());
      backlog.commitFile('docs/guide.md', issue);

      assert.ok(!runsChecks());
    });

    it('names the tested commit and the changed files', () => {
      const tested = testMergeIn(create(), 'issue-12');
      check('--check', 'true');
      backlog.commitFile('docs/guide.md', issue);
      create();

      const { stdout } = check('--check', 'true');

      assert.match(stdout, new RegExp(`carried over from ${tested}[^]*^docs/guide\\.md$`, 'm'));
    });

    it('runs the checks when another file changed too', () => {
      runsChecks();
      backlog.commitFile('docs/guide.md', issue);
      backlog.commitFile('code.js', issue);

      assert.ok(runsChecks());
    });

    it('runs the checks when the base brought in another file', () => {
      runsChecks();
      backlog.commitFile('docs/guide.md', issue);
      backlog.commitFile('code.js');

      assert.ok(runsChecks());
    });

    it('runs the checks when code was renamed to an unchecked file', () => {
      runsChecks();
      backlog.git(['mv', 'issue-12.txt', 'docs/issue-12.txt'], issue);
      backlog.git(['commit', '-m', 'Move'], issue);

      assert.ok(runsChecks());
    });

    it('runs the checks when no unchecked files are saved', () => {
      backlog.git(['config', '--unset', 'crush-the-backlog.uncheckedFiles']);
      runsChecks();
      backlog.commitFile('docs/guide.md', issue);

      assert.ok(runsChecks());
    });

    it('runs the checks when the commands differ', () => {
      runsChecks();

      assert.ok(runsChecks([...CHECK, '--check', 'true']));
    });

    it('runs the checks after a failure', () => {
      create();
      assert.equal(check('--check', 'exit 3').exitCode, 1);
      backlog.commitFile('docs/guide.md', issue);
      create();

      assert.equal(check('--check', 'exit 3').exitCode, 1);
    });

    it('runs the checks again after remove', () => {
      runsChecks();
      run(['remove', 'issue-12']);

      assert.ok(runsChecks());
    });

    it('compares the final results when several branches are tested together', () => {
      backlog.startIssue('issue-15');
      runsChecks(CHECK, ['issue-12', 'issue-15']);

      assert.ok(runsChecks(CHECK, ['issue-12']));
    });
  });

  describe('remove', () => {
    it('removes the worktree, even with changes in it', () => {
      backlog.startIssue('issue-12');
      const worktree = worktreeIn(create());
      writeFileSync(join(worktree, 'issue-12.txt'), 'changed');

      assert.equal(run(['remove', 'issue-12']).exitCode, 0);

      assert.ok(!existsSync(worktree));
      assert.ok(!backlog.git(['worktree', 'list']).includes(worktree));
    });

    it('keeps the test merge commit, which the real merge needs', () => {
      backlog.startIssue('issue-12');
      const merge = testMergeIn(create(), 'issue-12');

      run(['remove', 'issue-12']);

      assert.equal(backlog.git(['cat-file', '-t', merge]), 'commit');
    });

    it('fails when there is no test merge', () => {
      assertFails(run(['remove', 'issue-12']), /No test merge for issue-12/);
    });
  });
});
