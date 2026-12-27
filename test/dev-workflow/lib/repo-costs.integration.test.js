import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { appendFileSync, copyFileSync, mkdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { setupTestEnv, teardownTestEnv, setupGitRepo, writePriceCache } from './helpers.js';
import { parseTrailer } from '../commit-with-costs/helpers.js';
import { pwdToSessionId } from '../../../plugins/dev-workflow/lib/transcripts.js';
import { computeRepoCosts, formatCostTrailer, resolveRepoSessions } from '../../../plugins/dev-workflow/lib/repo-costs.js';

/**
 * A repository plus Claude's transcripts for it, on a simulated clock.
 * Every usage entry has a known token count, so trailers can be checked against the true total.
 */
class Workspace {
  constructor(testEnv) {
    this.repo = realpathSync(testEnv.tmpDir);
    this.projects = join(process.env.CLAUDE_CONFIG_DIR, 'projects');
    // In the past, so entries never postdate commits made with the real clock
    this.now = Date.parse('2026-01-01T09:00:00Z');
    this.count = 0;
    this.used = 0;
  }

  git(args, cwd = this.repo) {
    const date = new Date(this.now).toISOString();
    return execFileSync('git', args, {
      cwd, encoding: 'utf8', stdio: 'pipe',
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }
    });
  }

  transcript(dir, conversation) {
    const sessionDir = join(this.projects, pwdToSessionId(dir));
    mkdirSync(sessionDir, { recursive: true });
    return join(sessionDir, `${conversation}.jsonl`);
  }

  /** Record usage by a conversation whose transcript is filed under `dir`. */
  use(tokens, dir = this.repo, conversation = 'main') {
    this.now += 600_000;
    this.count++;
    this.used += tokens;
    appendFileSync(this.transcript(dir, conversation), JSON.stringify({
      timestamp: new Date(this.now).toISOString(),
      requestId: `req-${this.count}`,
      message: { id: `msg-${this.count}`, model: 'claude-test', usage: { input_tokens: tokens, output_tokens: 0 } }
    }) + '\n');
  }

  /** What EnterWorktree and ExitWorktree do to the transcript. */
  moveTranscript(from, to) {
    renameSync(this.transcript(from, 'main'), this.transcript(to, 'main'));
  }

  addWorktree(branch, path = join(this.repo, '.claude', 'worktrees', branch)) {
    this.git(['worktree', 'add', '-q', '-b', branch, path]);
    return path;
  }

  commit(cwd = this.repo, trailerArgs = []) {
    this.now += 60_000;
    const file = `file-${this.now}.txt`;
    writeFileSync(join(cwd, file), file);
    this.git(['add', file], cwd);
    this.git(['commit', '-qm', file, ...trailerArgs], cwd);
  }

  async costCommit(cwd = this.repo) {
    this.commit(cwd, await this.trailerArgs(cwd));
  }

  async costMerge(branch) {
    this.now += 60_000;
    this.git(['merge', '-q', '--no-ff', '--no-commit', branch]);
    this.git(['commit', '-qm', `Merge ${branch}`, ...await this.trailerArgs()]);
  }

  plainMerge(branch) {
    this.now += 60_000;
    this.git(['merge', '-q', '--no-ff', '-m', `Merge pull request from ${branch}`, branch]);
  }

  async trailerArgs(cwd = this.repo) {
    return ['--trailer', formatCostTrailer(await computeRepoCosts({ cwd }))];
  }

  /** Tokens in every trailer reachable from main. */
  recorded() {
    return this.git(['log', 'main', '--format=%(trailers:key=Claude-Cost-Metrics)']).split('\n').filter(Boolean)
      .flatMap(line => parseTrailer(line).cost)
      .reduce((sum, row) => sum + row.in, 0);
  }
}

describe('lib: repo-costs.js', () => {
  let testEnv;
  let ws;
  let savedEnv;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
    savedEnv = { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME };
    process.env.CLAUDE_CONFIG_DIR = join(testEnv.tmpDir, '.claude');
    process.env.XDG_CACHE_HOME = join(testEnv.tmpDir, '.cache');
    writePriceCache(process.env.XDG_CACHE_HOME);
    ws = new Workspace(testEnv);
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    teardownTestEnv(testEnv);
  });

  describe('counts all usage exactly once', () => {
    const scenarios = {
      'session in the main checkout, subagent commits in a worktree': async () => {
        const worktree = ws.addWorktree('feature');
        ws.use(1000);
        ws.commit(worktree);
        await ws.costMerge('feature');
      },
      'session in the main checkout, cost commit inside the worktree': async () => {
        const worktree = ws.addWorktree('feature');
        ws.use(1000);
        await ws.costCommit(worktree);
        ws.use(200);
        await ws.costMerge('feature');
      },
      'cost commit on a branch before its merge': async () => {
        ws.git(['switch', '-qc', 'feature']);
        ws.use(1000);
        await ws.costCommit();
        ws.git(['switch', '-q', 'main']);
        ws.use(200);
        await ws.costMerge('feature');
      },
      'session launched in a worktree that is removed before the next cost commit': async () => {
        const worktree = ws.addWorktree('feature');
        ws.use(1000, worktree);
        await ws.costCommit(worktree);
        ws.use(200, worktree);
        ws.commit(worktree);
        ws.plainMerge('feature');
        ws.git(['worktree', 'remove', '--force', worktree]);
        ws.use(50, ws.repo, 'second');
        await ws.costCommit();
      },
      'session that enters a worktree, commits with costs there and exits': async () => {
        const worktree = ws.addWorktree('feature');
        ws.moveTranscript(ws.repo, worktree);
        ws.use(1000, worktree);
        await ws.costCommit(worktree);
        ws.use(200, worktree);
        ws.moveTranscript(worktree, ws.repo);
        await ws.costMerge('feature');
        ws.use(50);
        await ws.costCommit();
      },
      'two worktrees in parallel': async () => {
        const [a, b] = [ws.addWorktree('a'), ws.addWorktree('b')];
        ws.use(1000, a, 'a');
        ws.use(500, b, 'b');
        await ws.costCommit(a);
        ws.use(300, b, 'b');
        await ws.costCommit(b);
        ws.use(20);
        await ws.costMerge('a');
        ws.use(40);
        await ws.costMerge('b');
      },
      'branch rebased onto a newer cost commit (#53)': async () => {
        ws.git(['switch', '-qc', 'older']);
        ws.use(1000);
        await ws.costCommit();
        ws.git(['switch', '-qc', 'newer', 'main']);
        ws.use(500);
        await ws.costCommit();
        ws.git(['switch', '-q', 'main']);
        ws.plainMerge('newer');
        ws.git(['switch', '-q', 'older']);
        ws.git(['rebase', '-q', 'main']);
        ws.use(50);
        await ws.costCommit();
        ws.git(['switch', '-q', 'main']);
        ws.plainMerge('older');
      }
    };

    for (const [name, run] of Object.entries(scenarios)) {
      it(name, async () => {
        ws.use(100);
        await ws.costCommit();
        await run();
        assert.equal(ws.recorded(), ws.used);
      });
    }

    it('conversation copied into a worktree\'s session', async () => {
      const worktree = ws.addWorktree('feature');
      ws.use(100);
      copyFileSync(ws.transcript(ws.repo, 'main'), ws.transcript(worktree, 'main'));

      await ws.costCommit();

      assert.equal(ws.recorded(), 100);
    });
  });

  describe('resolveRepoSessions', () => {
    it('uses the main checkout\'s ID inside a worktree', () => {
      const worktree = ws.addWorktree('feature');
      const { sessionId, sessionIds } = resolveRepoSessions({ cwd: worktree });

      assert.equal(sessionId, pwdToSessionId(ws.repo));
      assert.deepEqual(sessionIds, [pwdToSessionId(ws.repo), pwdToSessionId(worktree)]);
    });

    it('includes a worktree outside the repository', () => {
      const outside = `${ws.repo}-outside`;
      try {
        ws.addWorktree('feature', outside);
        assert.ok(resolveRepoSessions({ cwd: ws.repo }).sessionIds.includes(pwdToSessionId(outside)));
      } finally {
        ws.git(['worktree', 'remove', '--force', outside]);
      }
    });

    it('leaves out a repository whose path starts with this one\'s', () => {
      ws.use(1, `${ws.repo}-other`);
      assert.deepEqual(resolveRepoSessions({ cwd: ws.repo }).sessionIds, [pwdToSessionId(ws.repo)]);
    });

    it('uses the working directory outside a repository', () => {
      assert.deepEqual(resolveRepoSessions({ cwd: '/' }), { sessionId: '-', sessionIds: ['-'] });
    });
  });

  describe('computeRepoCosts', () => {
    const inputs = (rows) => rows.map(row => row.in);

    it('returns usage since the last cost commit and in total', async () => {
      ws.use(100);
      await ws.costCommit();
      ws.use(20);

      const { incremental, cumulative } = await computeRepoCosts({ cwd: ws.repo });

      assert.deepEqual([inputs(incremental), inputs(cumulative)], [[20], [120]]);
    });

    it('has no incremental window without a cost commit', async () => {
      ws.use(100);

      const { since, incremental, cumulative } = await computeRepoCosts({ cwd: ws.repo });

      assert.deepEqual([since, incremental, inputs(cumulative)], [null, null, [100]]);
    });

    it('returns an empty incremental window when there is no usage since the last cost commit', async () => {
      ws.use(100);
      await ws.costCommit();

      assert.deepEqual((await computeRepoCosts({ cwd: ws.repo })).incremental, []);
    });

    const failing = (message) => () => { throw new Error(message); };

    it('rejects when there is no usage at all', async () => {
      await assert.rejects(computeRepoCosts({ cwd: ws.repo }), /No valid usage found for -/);
    });

    it('rejects when prices can\'t be loaded', async () => {
      ws.use(100);
      const deps = { loadPrices: async () => failing('no prices')() };
      await assert.rejects(computeRepoCosts({ cwd: ws.repo, deps }), /no prices/);
    });

    it('rejects instead of falling back to cumulative when the last cost commit can\'t be read', async () => {
      const deps = { getLastCostCommitDate: failing('git log failed') };
      await assert.rejects(computeRepoCosts({ cwd: ws.repo, deps }), /git log failed/);
    });
  });

  describe('formatCostTrailer', () => {
    const row = (cost) => ({ model: 'm', cost, in: 10, out: 20, cacheWrites: '2k', cacheReads: 0 });
    const since = '2026-03-05T10:00:00Z';
    const cumulative = [row(9)];

    it('records usage since the last cost commit, with keys in the established order', () => {
      const incremental = [row(1.5)];
      const trailer = parseTrailer(formatCostTrailer({ sessionId: '-p', since, incremental, cumulative }));

      assert.deepEqual(trailer, { method: 'inc', cost: incremental, since, sessionId: '-p' });
      assert.deepEqual(Object.keys(trailer), ['method', 'cost', 'since', 'sessionId']);
    });

    it('records all usage, without since, when there is no cost commit', () => {
      const trailer = parseTrailer(formatCostTrailer({ sessionId: '-p', since: null, incremental: null, cumulative }));
      assert.deepEqual(trailer, { method: 'cum', cost: cumulative, sessionId: '-p' });
    });

    it('throws when there is no usage since the last cost commit', () => {
      assert.throws(() => formatCostTrailer({ sessionId: '-p', since, incremental: [], cumulative }), /No valid usage found for -p since 2026/);
    });
  });
});
