import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { writeFileSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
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
  execGit as prodExecGit,
  getLastCostCommitDate,
  getRepoRoot,
  listWorktreePaths,
  isLinkedWorktree
} from '../../../plugins/dev-workflow/lib/git-operations.js';

const commit = (message, { cwd }) => execGit(['commit', '-m', message], { cwd });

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

  describe("execGit", () => {
    it('executes git commands successfully', () => {
      const result = prodExecGit(['status'], { cwd: testEnv.tmpDir });

      assert.equal(result.exitCode, 0, 'Should succeed with exit code 0');
      assert.ok(typeof result.stdout === 'string', 'Should return stdout as string');
      assert.ok(result.stdout.includes('On branch'), 'Should contain branch info');
    });

    it('returns a non-zero exit code when the command fails', () => {
      const result = prodExecGit(['commit', '-m', 'empty commit'], { cwd: testEnv.tmpDir });

      assert.notEqual(result.exitCode, 0, 'Should fail with non-zero exit code');
      assert.match(result.stdout, /nothing to commit/, 'git reports an empty commit on stdout');
    });

    it('captures stderr for a fatal git error', () => {
      const result = prodExecGit(['rev-parse', '--verify', 'no-such-ref'], { cwd: testEnv.tmpDir });

      assert.notEqual(result.exitCode, 0, 'Should fail with non-zero exit code');
      assert.match(result.stderr, /fatal/, 'Should have error message');
    });

    it('respects cwd option', () => {
      writeFileSync(join(testEnv.tmpDir, 'test.txt'), 'test content');

      const resultWithCwd = prodExecGit(['ls-files'], { cwd: testEnv.tmpDir });
      assert.equal(resultWithCwd.exitCode, 0, 'Should succeed with specified cwd');
      assert.ok(resultWithCwd.stdout.includes('initial.txt'), 'Should list files from cwd');
    });
  });

  describe("getLastCostCommitDate", () => {
    // Session IDs are path-derived with a leading dash, e.g. /Users/test/project → -Users-test-project
    const SESSION = '-Users-test-project';
    const OTHER_SESSION = '-Users-other-project';

    function makeTrailer(sessionId, costs = [{ model: 'claude-sonnet-4-6', in: 10, out: 5, cost: 0.10 }]) {
      return `Co-Authored-By: Claude Code <noreply@anthropic.com>\nClaude-Cost-Metrics: ${JSON.stringify({ sessionId, cost: costs })}`;
    }

    it('returns ISO 8601 date of most recent commit with matching sessionId', () => {
      stageFile(testEnv, 'file1.txt');
      commit(`Add file\n\n${makeTrailer(SESSION)}`, { cwd: testEnv.tmpDir });

      const result = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });
      assert.ok(typeof result === 'string', 'Should return a string');
      // Full ISO 8601 datetime with timezone, as produced by git %aI format.
      // Accepts both 'Z' (UTC, as seen in CI) and '±HH:MM' offset (local timezone).
      assert.match(result, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}([+-]\d{2}:\d{2}|Z)$/, 'Should be full ISO 8601 datetime with timezone');
    });

    it('skips commits without cost trailer and returns date of older matching commit', () => {
      stageFile(testEnv, 'file1.txt');
      commit(`First\n\n${makeTrailer(SESSION)}`, { cwd: testEnv.tmpDir });

      const dateAfterFirst = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });

      stageFile(testEnv, 'file2.txt');
      commit('Ad-hoc commit without trailer', { cwd: testEnv.tmpDir });

      const result = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });
      assert.equal(result, dateAfterFirst, 'Should return date of older trailered commit, not the ad-hoc one');
    });

    it('skips commits with a different sessionId and returns date of matching commit', () => {
      stageFile(testEnv, 'file1.txt');
      commit(`Session A commit\n\n${makeTrailer(SESSION)}`, { cwd: testEnv.tmpDir });

      const dateAfterSessionA = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });

      stageFile(testEnv, 'file2.txt');
      commit(`Session B commit\n\n${makeTrailer(OTHER_SESSION)}`, { cwd: testEnv.tmpDir });

      const result = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });
      assert.equal(result, dateAfterSessionA, 'Should ignore commits from other session IDs');

      // Verify the inverse: OTHER_SESSION finds its own commit
      // Capture Session B's date directly — don't use notEqual, since git timestamps have
      // 1-second precision and both commits may land in the same second in a fast test env
      const sessionBLog = execGit(['log', '-1', '--format=%aI'], { cwd: testEnv.tmpDir });
      const sessionBDate = sessionBLog.stdout.trim();

      const resultOther = getLastCostCommitDate(OTHER_SESSION, { cwd: testEnv.tmpDir });
      assert.ok(resultOther !== null, 'OTHER_SESSION should find its commit');
      assert.equal(resultOther, sessionBDate, 'OTHER_SESSION should return its own commit date');
    });

    it('returns null when no commits have a matching trailer', () => {
      const result = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });
      assert.equal(result, null, 'Should return null when no matching trailer found');
    });

    it('returns null when cwd is not a git repo', () => {
      const result = getLastCostCommitDate(SESSION, { cwd: '/tmp' });
      assert.equal(result, null, 'Should return null for non-git directory');
    });

    it('skips commits with malformed JSON and continues searching', () => {
      stageFile(testEnv, 'file1.txt');
      commit(`Good commit\n\n${makeTrailer(SESSION)}`, { cwd: testEnv.tmpDir });

      const dateAfterGood = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });

      stageFile(testEnv, 'file2.txt');
      commit('Bad JSON commit\n\nCo-Authored-By: Claude Code <noreply@anthropic.com>\nClaude-Cost-Metrics: not-valid-json', { cwd: testEnv.tmpDir });

      const result = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });
      assert.equal(result, dateAfterGood, 'Should skip malformed JSON and find older valid commit');
    });

    it('skips commits with valid JSON but missing sessionId field', () => {
      stageFile(testEnv, 'file1.txt');
      commit(`Good commit\n\n${makeTrailer(SESSION)}`, { cwd: testEnv.tmpDir });

      const dateAfterGood = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });

      stageFile(testEnv, 'file2.txt');
      // Valid JSON but no sessionId key — distinct from wrong session and malformed JSON
      commit('No sessionId commit\n\nCo-Authored-By: Claude Code <noreply@anthropic.com>\nClaude-Cost-Metrics: {"cost":[{"model":"claude-sonnet-4-6","cost":0.10}]}', { cwd: testEnv.tmpDir });

      const result = getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir });
      assert.equal(result, dateAfterGood, 'Should skip trailer with no sessionId and find older valid commit');
    });

    function commitFile(filename, message) {
      stageFile(testEnv, filename);
      assert.equal(commit(message, { cwd: testEnv.tmpDir }).exitCode, 0, `commit "${filename}" should succeed`);
    }

    it('finds the anchor when full git log output exceeds 1 MiB', () => {
      commitFile('huge.txt', `Huge message\n\n${'x'.repeat(1100000)}`);
      commitFile('file1.txt', `Anchored\n\n${makeTrailer(SESSION)}`);
      const headDate = execGit(['log', '-1', '--format=%aI'], { cwd: testEnv.tmpDir }).stdout.trim();

      assert.equal(getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir }), headDate);
    });

    it('ignores commits that mention the session after another session\'s trailer', () => {
      commitFile('file1.txt', `Anchored\n\n${makeTrailer(SESSION)}`);
      const anchorDate = execGit(['log', '-1', '--format=%aI'], { cwd: testEnv.tmpDir }).stdout.trim();

      // Squash-style messages: another session's trailer comes first, so only that one counts
      const squashed = `${makeTrailer(OTHER_SESSION)}\n${makeTrailer(SESSION).split('\n')[1]}`;
      commitFile('squash.txt', `Squash\n\n${squashed}`);

      assert.equal(getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir }), anchorDate);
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
      const anchorTime = () => Date.parse(getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir }));

      it('returns the latest author date when an older commit is on top', () => {
        costCommitAt('late.txt', LATE);
        costCommitAt('early.txt', EARLY);

        assert.equal(anchorTime(), Date.parse(LATE));
      });

      it('compares author dates as instants, not as text', () => {
        costCommitAt('later.txt', '2026-01-05T09:00:00-05:00');
        costCommitAt('earlier.txt', '2026-01-05T10:00:00+00:00');

        assert.equal(anchorTime(), Date.parse('2026-01-05T14:00:00Z'));
      });

      it('finds a cost commit on another local branch', () => {
        git('switch', '-qc', 'feature');
        costCommitAt('a.txt', LATE);
        git('switch', '-q', 'main');

        assert.equal(anchorTime(), Date.parse(LATE));
      });

      it('finds a cost commit that only a remote branch still has', () => {
        git('switch', '-qc', 'feature');
        costCommitAt('a.txt', LATE);
        git('update-ref', 'refs/remotes/origin/main', 'HEAD');
        git('switch', '-q', 'main');
        git('branch', '-D', 'feature');

        assert.equal(anchorTime(), Date.parse(LATE));
      });

      it('does not match a worktree session whose ID extends this one', () => {
        costCommitAt('project.txt', EARLY);
        costCommitAt('worktree.txt', LATE, `${SESSION}--claude-worktrees-x`);

        assert.equal(anchorTime(), Date.parse(EARLY));
      });
    });

    it('returns null in a repository with no commits', () => {
      const emptyRepo = join(testEnv.tmpDir, 'empty');
      mkdirSync(emptyRepo);
      execGit(['init', '-q'], { cwd: emptyRepo });

      assert.equal(getLastCostCommitDate(SESSION, { cwd: emptyRepo }), null);
    });

    it('throws instead of returning null when git cannot walk the history', () => {
      commitFile('file1.txt', 'Parent');
      const parent = execGit(['rev-parse', 'HEAD'], { cwd: testEnv.tmpDir }).stdout.trim();
      commitFile('file2.txt', `Child\n\n${makeTrailer(OTHER_SESSION)}`);
      rmSync(join(testEnv.tmpDir, '.git', 'objects', parent.slice(0, 2), parent.slice(2)), { force: true });

      assert.throws(() => getLastCostCommitDate(SESSION, { cwd: testEnv.tmpDir }), /git log failed/);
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

  describe('execGit', () => {
    it('passes an argument containing shell metacharacters through unchanged', () => {
      const result = prodExecGit(['log', '-1', '--format=%s; echo pwned'], { cwd });
      assert.equal(result.stdout.trim(), 'initial commit; echo pwned',
        'the semicolon is data, not a command separator');
    });
  });

  describe('getRepoRoot', () => {
    it('returns the working tree root', () => {
      assert.equal(getRepoRoot({ cwd }), realpathSync(cwd));
    });

    it('returns null outside a repository', () => {
      assert.equal(getRepoRoot({ cwd: '/' }), null);
    });
  });

  describe('listWorktreePaths', () => {
    it('lists the main worktree first, also from inside a linked one', () => {
      const worktree = addWorktree(testEnv, 'feature-a');
      assert.deepEqual(listWorktreePaths({ cwd: worktree }), [realpathSync(cwd), realpathSync(worktree)]);
    });

    it('is empty outside a repository', () => {
      assert.deepEqual(listWorktreePaths({ cwd: '/' }), []);
    });
  });

  describe('isLinkedWorktree', () => {
    it('is false in the main working tree', () => {
      assert.equal(isLinkedWorktree({ cwd }), false);
    });

    it('is true inside a linked worktree', () => {
      assert.equal(isLinkedWorktree({ cwd: addWorktree(testEnv, 'feature-a') }), true);
    });
  });
});
