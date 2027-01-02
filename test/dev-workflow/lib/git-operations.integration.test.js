import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdirSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  setupTestEnv,
  teardownTestEnv,
  setupGitRepo,
  stageFile,
  addWorktree,
  execGit
} from './helpers.js';
import {
  getRepoRoot,
  listCostTrailers,
  listWorktrees
} from '../../../plugins/dev-workflow/lib/git-operations.js';

// On stdin, because a huge message is too long for an argument
const commit = (message, { cwd }) => execGit(['commit', '-F', '-'], { cwd, input: message });

/**
 * git-operations integration tests
 *
 * Tests real git subprocess execution using the production git-operations.js functions.
 * Each test initializes a real git repository with proper setup/teardown.
 */

describe('lib/git-operations: integration tests', () => {
  let testEnv;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
  });

  afterEach(() => {
    teardownTestEnv(testEnv);
  });

  describe('listCostTrailers', () => {
    // Session IDs are path-derived with a leading dash, e.g. /Users/test/project → -Users-test-project
    const SESSION = '-Users-test-project';
    const OTHER_SESSION = '-Users-other-project';

    const datesOf = (sessionId, options) => listCostTrailers(sessionId, options).map(({ date }) => date);

    function makeTrailer(sessionId, costs = [{ model: 'claude-sonnet-4-6', in: 10, out: 5, cost: 0.10 }]) {
      return `Co-Authored-By: Claude Code <noreply@anthropic.com>\nClaude-Cost-Metrics: ${JSON.stringify({ sessionId, cost: costs })}`;
    }

    const headDate = () => execGit(['log', '-1', '--format=%aI'], { cwd: testEnv.tmpDir }).stdout.trim();

    it('returns the ISO 8601 author date of a commit with a matching sessionId', () => {
      commitFile('file1.txt', `Add file\n\n${makeTrailer(SESSION)}`);

      assert.deepEqual(datesOf(SESSION, { cwd: testEnv.tmpDir }), [headDate()]);
    });

    it('skips commits without a trailer and those of other sessions', () => {
      commitFile('file1.txt', `Session A\n\n${makeTrailer(SESSION)}`);
      const date = headDate();
      commitFile('file2.txt', 'Ad-hoc commit without trailer');
      commitFile('file3.txt', `Session B\n\n${makeTrailer(OTHER_SESSION)}`);

      assert.deepEqual(datesOf(SESSION, { cwd: testEnv.tmpDir }), [date]);
    });

    it('returns the worktree of each trailer in a commit, and null for a trailer without one', () => {
      const lines = [{ sessionId: SESSION, worktree: '.' }, { sessionId: SESSION, worktree: 'a' }, { sessionId: SESSION }]
        .map(trailer => `Claude-Cost-Metrics: ${JSON.stringify(trailer)}`);
      commitFile('file1.txt', `Merge a\n\n${lines.join('\n')}`);

      const found = listCostTrailers(SESSION, { cwd: testEnv.tmpDir });
      assert.deepEqual(found.map(({ worktree }) => worktree), ['.', 'a', null]);
    });

    it('returns the branch of each trailer, and null for a trailer without one', () => {
      const lines = [{ sessionId: SESSION, branch: 'feature' }, { sessionId: SESSION }]
        .map(trailer => `Claude-Cost-Metrics: ${JSON.stringify(trailer)}`);
      commitFile('file1.txt', `Merge feature\n\n${lines.join('\n')}`);

      const found = listCostTrailers(SESSION, { cwd: testEnv.tmpDir });
      assert.deepEqual(found.map(({ branch }) => branch), ['feature', null]);
    });

    const untilCases = {
      'the trailer\'s until instead of the author date': ['2026-01-02T03:04:05.678Z', () => '2026-01-02T03:04:05.678Z'],
      'the author date when until is not a date': ['soon', () => headDate()]
    };
    for (const [name, [until, expected]] of Object.entries(untilCases)) {
      it(`returns ${name}`, () => {
        commitFile('file1.txt', `Add file\n\nClaude-Cost-Metrics: ${JSON.stringify({ sessionId: SESSION, until })}`);

        assert.deepEqual(datesOf(SESSION, { cwd: testEnv.tmpDir }), [expected()]);
      });
    }

    it('is empty when no commits have a matching trailer', () => {
      assert.deepEqual(datesOf(SESSION, { cwd: testEnv.tmpDir }), []);
    });

    it('is empty outside a repository', () => {
      assert.deepEqual(datesOf(SESSION, { cwd: '/tmp' }), []);
    });

    function commitFile(filename, message) {
      stageFile(testEnv, filename);
      assert.equal(commit(message, { cwd: testEnv.tmpDir }).exitCode, 0, `commit "${filename}" should succeed`);
    }

    it('skips a trailer that names the session but is not valid JSON', () => {
      // The session ID gets the commit past --grep, so the parser sees it
      commitFile('file1.txt', `Truncated\n\nClaude-Cost-Metrics: {"sessionId":"${SESSION}"`);

      assert.deepEqual(datesOf(SESSION, { cwd: testEnv.tmpDir }), []);
    });

    it('finds a trailer when the git log output exceeds 1 MiB', () => {
      // In the commit with the trailer, because git log leaves out the others
      commitFile('huge.txt', `Huge message\n\n${'x'.repeat(1100000)}\n\n${makeTrailer(SESSION)}`);

      assert.deepEqual(datesOf(SESSION, { cwd: testEnv.tmpDir }), [headDate()]);
    });

    it('finds this session\'s trailer after another session\'s, as in a squashed commit', () => {
      commitFile('squash.txt', `Squash\n\n${makeTrailer(OTHER_SESSION)}\n${makeTrailer(SESSION).split('\n')[1]}`);

      assert.deepEqual(datesOf(SESSION, { cwd: testEnv.tmpDir }), [headDate()]);
    });

    it('ignores a trailer quoted in the middle of a line', () => {
      commitFile('file1.txt', `Quote\n\nSee ${makeTrailer(SESSION).split('\n')[1]}`);

      assert.deepEqual(datesOf(SESSION, { cwd: testEnv.tmpDir }), []);
    });

    describe('across refs', () => {
      const EARLY = '2026-01-02T09:00:00Z';
      const LATE = '2026-01-05T09:00:00Z';
      const git = (...args) => {
        const result = execGit(args, { cwd: testEnv.tmpDir });
        assert.equal(result.exitCode, 0, `git ${args.join(' ')}: ${result.stderr}`);
        return result.stdout.trim();
      };
      const costCommitAt = (filename, date, sessionId = SESSION) => {
        stageFile(testEnv, filename);
        git('commit', '-q', `--date=${date}`, '-m', `${filename}\n\n${makeTrailer(sessionId)}`);
      };
      const times = () => datesOf(SESSION, { cwd: testEnv.tmpDir }).map(date => Date.parse(date));

      it('finds a cost commit on another local branch', () => {
        git('switch', '-qc', 'feature');
        costCommitAt('a.txt', LATE);
        git('switch', '-q', 'main');

        assert.deepEqual(times(), [Date.parse(LATE)]);
      });

      it('finds a cost commit that only a remote branch still has', () => {
        git('switch', '-qc', 'feature');
        costCommitAt('a.txt', LATE);
        git('update-ref', 'refs/remotes/origin/main', 'HEAD');
        git('switch', '-q', 'main');
        git('branch', '-D', 'feature');

        assert.deepEqual(times(), [Date.parse(LATE)]);
      });

      it('does not match a worktree session whose ID extends this one', () => {
        costCommitAt('project.txt', EARLY);
        costCommitAt('worktree.txt', LATE, `${SESSION}--claude-worktrees-x`);

        assert.deepEqual(times(), [Date.parse(EARLY)]);
      });
    });

    it('is empty in a repository with no commits', () => {
      const emptyRepo = join(testEnv.tmpDir, 'empty');
      mkdirSync(emptyRepo);
      execGit(['init', '-q'], { cwd: emptyRepo });

      assert.deepEqual(datesOf(SESSION, { cwd: emptyRepo }), []);
    });

    it('throws instead of returning nothing when git cannot walk the history', () => {
      commitFile('file1.txt', 'Parent');
      const parent = execGit(['rev-parse', 'HEAD'], { cwd: testEnv.tmpDir }).stdout.trim();
      commitFile('file2.txt', `Child\n\n${makeTrailer(OTHER_SESSION)}`);
      rmSync(join(testEnv.tmpDir, '.git', 'objects', parent.slice(0, 2), parent.slice(2)), { force: true });

      assert.throws(() => listCostTrailers(SESSION, { cwd: testEnv.tmpDir }), /git log failed/);
    });
  });
});

describe('lib/git-operations: worktrees', () => {
  let testEnv;
  let cwd;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
    cwd = testEnv.tmpDir;
  });

  afterEach(() => teardownTestEnv(testEnv));

  describe('getRepoRoot', () => {
    it('returns the working tree root', () => {
      assert.equal(getRepoRoot({ cwd }), realpathSync(cwd));
    });

    it('returns null outside a repository', () => {
      assert.equal(getRepoRoot({ cwd: '/' }), null);
    });
  });

  describe('listWorktrees', () => {
    it('lists the main worktree first, also from inside a linked one', () => {
      const worktree = addWorktree(testEnv, 'feature-a');
      assert.deepEqual(listWorktrees({ cwd: worktree }), [
        { path: realpathSync(cwd), branch: 'main', exists: true },
        { path: realpathSync(worktree), branch: 'feature-a', exists: true }
      ]);
    });

    it('has no branch for a detached worktree', () => {
      execGit(['switch', '-q', '--detach'], { cwd: addWorktree(testEnv, 'feature-a') });
      assert.equal(listWorktrees({ cwd })[1].branch, null);
    });

    it('marks a worktree whose directory was deleted', () => {
      rmSync(addWorktree(testEnv, 'feature-a'), { recursive: true });
      assert.deepEqual(listWorktrees({ cwd }).map(({ exists }) => exists), [true, false]);
    });

    it('is empty outside a repository', () => {
      assert.deepEqual(listWorktrees({ cwd: '/' }), []);
    });
  });
});
