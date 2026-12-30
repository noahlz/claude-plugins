import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { appendFileSync, copyFileSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { setupTestEnv, teardownTestEnv, setupGitRepo, writePriceCache } from './helpers.js';
import { parseTrailer } from '../commit-with-costs/helpers.js';
import { pwdToSessionId } from '../../../plugins/dev-workflow/lib/transcripts.js';
import { computeRepoCosts, formatCostTrailers, resolveRepo } from '../../../plugins/dev-workflow/lib/repo-costs.js';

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

  /** Record usage in `cwd` by a conversation whose transcript is filed under `dir`. */
  use(tokens, dir = this.repo, conversation = 'main', cwd = dir) {
    this.now += 600_000;
    this.count++;
    this.used += tokens;
    appendFileSync(this.transcript(dir, conversation), JSON.stringify({
      timestamp: new Date(this.now).toISOString(),
      cwd,
      requestId: `req-${this.count}`,
      message: { id: `msg-${this.count}`, model: 'claude-test', usage: { input_tokens: tokens, output_tokens: 0 } }
    }) + '\n');
  }

  /** Record usage in `cwd` by a session of the main checkout, which is where most worktree usage is filed. */
  useIn(cwd, tokens) {
    this.use(tokens, this.repo, 'main', cwd);
  }

  /** Record usage by a subagent of the main checkout that was dispatched with `prompt`. */
  dispatch(prompt, tokens, cwd = this.repo) {
    const agent = join('main', 'subagents', `agent-${this.count + 1}`);
    const file = this.transcript(this.repo, agent);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ type: 'user', message: { content: prompt } }) + '\n');
    this.use(tokens, this.repo, agent, cwd);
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

  /** Amend the last commit with costs. The author date stays, as it does without --date. */
  async costAmend(cwd = this.repo) {
    this.now += 60_000;
    this.git(['commit', '-q', '--amend', '--no-edit', ...await this.trailerArgs(cwd)], cwd);
  }

  /** Squash-merge a branch, keeping its commit messages as git proposes them. */
  squashMerge(branch) {
    this.now += 60_000;
    this.git(['merge', '-q', '--squash', branch]);
    this.git(['commit', '-q', '--no-edit']);
  }

  async costMerge(branch) {
    this.now += 60_000;
    this.git(['merge', '-q', '--no-ff', '--no-commit', branch]);
    this.git(['commit', '-qm', `Merge ${branch}`, ...await this.trailerArgs(this.repo, branch)]);
  }

  /** Commit in the branch's worktree without costs, then merge with costs. */
  async costMergeOf(branch, worktree) {
    this.commit(worktree);
    await this.costMerge(branch);
  }

  plainMerge(branch) {
    this.now += 60_000;
    this.git(['merge', '-q', '--no-ff', '-m', `Merge pull request from ${branch}`, branch]);
  }

  async trailerArgs(cwd = this.repo, mergedBranch) {
    return ['--trailer', formatCostTrailers(await computeRepoCosts({ cwd, mergedBranch }))];
  }

  /** Cost commit as made before costs were split by worktree: one trailer for all usage, without `worktree`. */
  pooledCostCommit(tokens) {
    const trailer = { method: 'inc', cost: [{ model: 'claude-test', in: tokens }], sessionId: pwdToSessionId(this.repo) };
    this.commit(this.repo, ['--trailer', `Claude-Cost-Metrics: ${JSON.stringify(trailer)}`]);
  }

  /** Tokens by worktree in every trailer reachable from `rev`. */
  recordedByWorktree(rev = 'main') {
    const sums = {};
    for (const line of this.git(['log', rev, '--format=%(trailers:key=Claude-Cost-Metrics)']).split('\n').filter(Boolean)) {
      const { worktree, cost } = parseTrailer(line);
      sums[worktree] = (sums[worktree] ?? 0) + cost.reduce((sum, row) => sum + row.in, 0);
    }
    return sums;
  }

  recorded() {
    return Object.values(this.recordedByWorktree()).reduce((sum, tokens) => sum + tokens, 0);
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
        ws.useIn(worktree, 1000);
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
      },
      'commit without costs, amended with costs': async () => {
        ws.commit();
        ws.use(1000);
        await ws.costAmend();
        ws.use(200);
        await ws.costCommit();
      },
      'cost commit amended with costs several times': async () => {
        ws.use(1000);
        await ws.costCommit();
        ws.use(200);
        await ws.costAmend();
        ws.use(30);
        await ws.costAmend();
        ws.use(4);
        await ws.costCommit();
      },
      'usage recorded between reading costs and committing': async () => {
        ws.use(1000);
        const trailerArgs = await ws.trailerArgs();
        ws.use(200);
        ws.commit(ws.repo, trailerArgs);
        await ws.costCommit();
      },
      'worktree with unrecorded usage from before and after another branch\'s cost commit': async () => {
        const [a, b] = [ws.addWorktree('a'), ws.addWorktree('b')];
        ws.useIn(b, 500);
        ws.useIn(a, 1000);
        await ws.costMergeOf('a', a);
        ws.useIn(b, 300);
        await ws.costMergeOf('b', b);
      },
      'worktree removed without any cost commit': async () => {
        const worktree = ws.addWorktree('feature');
        ws.useIn(worktree, 1000);
        ws.use(50);
        await ws.costCommit();
        ws.git(['worktree', 'remove', '--force', worktree]);
        ws.use(20);
        await ws.costCommit();
      },
      'worktree directory deleted without git worktree remove': async () => {
        const worktree = ws.addWorktree('feature');
        ws.useIn(worktree, 1000);
        rmSync(worktree, { recursive: true });
        await ws.costCommit();
      },
      'worktree name used again after removal': async () => {
        const first = ws.addWorktree('feature');
        ws.useIn(first, 1000);
        await ws.costMergeOf('feature', first);
        ws.git(['worktree', 'remove', '--force', first]);
        ws.git(['branch', '-D', 'feature']);
        const second = ws.addWorktree('feature');
        ws.useIn(second, 300);
        await ws.costMergeOf('feature', second);
      },
      'worktree outside .claude/worktrees, removed after its cost commit': async () => {
        const worktree = ws.addWorktree('feature', join(ws.repo, 'trees', 'feature'));
        ws.useIn(worktree, 1000);
        await ws.costCommit(worktree);
        ws.plainMerge('feature');
        ws.git(['worktree', 'remove', '--force', worktree]);
        ws.use(50);
        await ws.costCommit();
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

    it('branch squash-merged after more usage', async () => {
      const worktree = ws.addWorktree('feature');
      ws.useIn(worktree, 1000);
      await ws.costCommit(worktree);
      ws.useIn(worktree, 200);
      ws.squashMerge('feature');
      ws.git(['worktree', 'remove', '--force', worktree]);
      ws.git(['branch', '-D', 'feature']);

      const { unrecorded } = await computeRepoCosts({ cwd: ws.repo });

      assert.equal(unrecorded.find(({ worktree: name }) => name.endsWith('feature')).cost[0].in, 200);
    });

    it('conversation copied into a worktree\'s session', async () => {
      const worktree = ws.addWorktree('feature');
      ws.use(100);
      copyFileSync(ws.transcript(ws.repo, 'main'), ws.transcript(worktree, 'main'));

      await ws.costCommit();

      assert.equal(ws.recorded(), 100);
    });
  });

  describe('splits usage by worktree', () => {
    const [A, B] = ['.claude/worktrees/a', '.claude/worktrees/b'];
    let a;
    let b;

    beforeEach(() => {
      [a, b] = [ws.addWorktree('a'), ws.addWorktree('b')];
    });

    it('records the current worktree, the main checkout and removed worktrees in a worktree', async () => {
      ws.use(1);
      ws.useIn(a, 1000);
      ws.useIn(join(ws.repo, '.claude', 'worktrees', 'removed'), 30);
      ws.useIn(b, 500);
      await ws.costCommit(b);
      assert.deepEqual(ws.recordedByWorktree('b'), { '.': 1, '.claude/worktrees/removed': 30, [B]: 500 });
    });

    it('records the main checkout and the merged worktree separately in a merge', async () => {
      ws.use(1);
      ws.useIn(a, 1000);
      ws.useIn(b, 500);
      await ws.costMergeOf('a', a);
      assert.deepEqual(ws.recordedByWorktree(), { '.': 1, [A]: 1000 });
    });

    it('leaves existing worktrees out of a commit in the main checkout', async () => {
      ws.use(1);
      ws.useIn(a, 1000);
      await ws.costCommit();
      assert.deepEqual(ws.recordedByWorktree(), { '.': 1 });
    });

    it('records branches without a worktree under the main checkout', async () => {
      ws.git(['switch', '-qc', 'serial']);
      ws.use(70);
      await ws.costCommit();
      assert.deepEqual(ws.recordedByWorktree('serial'), { '.': 70 });
    });

    it('records the main checkout once when worktrees are only fast-forwarded', async () => {
      ws.use(1);
      ws.useIn(a, 1000);
      await ws.costCommit(a);
      ws.git(['merge', '-q', '--ff-only', 'a']);
      ws.git(['reset', '-q', '--hard', 'main'], b);
      ws.use(2);
      ws.useIn(b, 500);
      await ws.costCommit(b);
      ws.git(['merge', '-q', '--ff-only', 'b']);
      assert.deepEqual(ws.recordedByWorktree(), { '.': 3, [A]: 1000, [B]: 500 });
    });

    it('splits subagents dispatched from the main checkout to several worktrees', async () => {
      ws.use(1);
      ws.dispatch(`Work in ${a}.`, 1000);
      ws.dispatch(`Work in ${b}.`, 500);
      await ws.costMergeOf('a', a);
      await ws.costMergeOf('b', b);
      assert.deepEqual(ws.recordedByWorktree(), { '.': 1, [A]: 1000, [B]: 500 });
    });

    const prompts = {
      'an absolute path at the end of a sentence': [() => `Work in ${a}.`, A],
      'a file in the worktree, in backticks': [() => `Fix \`${a}/src/x.js\``, A],
      'a relative path': [() => 'cd .claude/worktrees/a && npm test', A],
      'one worktree twice': [() => `Work in ${a}. Run tests in ${a}/test`, A],
      'a removed worktree': [() => 'Work in .claude/worktrees/gone', '.claude/worktrees/gone'],
      'a worktree outside .claude/worktrees': [() => `Work in ${ws.addWorktree('c', join(ws.repo, 'trees', 'c'))}`, 'trees/c'],
      'several worktrees': [() => `Compare ${a} and ${b}`, '.'],
      'no worktree': [() => `Read ${ws.repo}/README.md`, '.'],
      'a worktree of the parent directory': [() => 'Read ../.claude/worktrees/a/x.js', '.'],
      'another repository\'s worktree': [() => 'Read /other/.claude/worktrees/a/x.js', '.']
    };
    for (const [name, [prompt, expected]] of Object.entries(prompts)) {
      it(`assigns a subagent whose prompt names ${name} to ${expected}`, async () => {
        ws.dispatch(prompt(), 10);
        const { unrecorded } = await computeRepoCosts({ cwd: ws.repo });
        assert.deepEqual(unrecorded.filter(({ cost }) => cost.length > 0).map(({ worktree }) => worktree), [expected]);
      });
    }

    it('prefers a subagent\'s working directory over its prompt', async () => {
      ws.dispatch(`Compare with ${b}`, 10, a);
      const { unrecorded } = await computeRepoCosts({ cwd: a });
      assert.deepEqual(unrecorded.map(({ worktree }) => worktree), [A]);
    });

    it('starts every worktree at a trailer from before the split', async () => {
      ws.use(100);
      ws.useIn(a, 1000);
      ws.pooledCostCommit(1100);
      ws.use(1);
      ws.useIn(a, 20);
      const { unrecorded } = await computeRepoCosts({ cwd: ws.repo, mergedBranch: 'a' });
      assert.deepEqual(unrecorded.map(({ worktree, cost }) => [worktree, cost[0].in]), [['.', 1], [A, 20]]);
    });

    const places = {
      'a subdirectory of a worktree': [() => join(a, 'src', 'lib'), A],
      'a worktree whose name extends another\'s': [() => ws.addWorktree('a-2'), '.claude/worktrees/a-2'],
      'a removed worktree whose name extends an existing one\'s': [() => join(ws.repo, '.claude', 'worktrees', 'a-gone'), '.claude/worktrees/a-gone'],
      'a worktree inside a worktree': [() => ws.addWorktree('inner', join(a, 'inner')), `${A}/inner`],
      'a removed worktree': [() => join(ws.repo, '.claude', 'worktrees', 'gone', 'src'), '.claude/worktrees/gone'],
      'a subdirectory of the main checkout': [() => join(ws.repo, 'src'), '.'],
      'a directory outside the repository': [() => '/somewhere/else', '.']
    };
    for (const [name, [dir, expected]] of Object.entries(places)) {
      it(`assigns usage in ${name} to ${expected}`, async () => {
        ws.useIn(dir(), 10);
        const { unrecorded } = await computeRepoCosts({ cwd: ws.repo });
        assert.deepEqual(unrecorded.filter(({ cost }) => cost.length > 0).map(({ worktree }) => worktree), [expected]);
      });
    }
  });

  describe('names the branch', () => {
    const branches = async (options) => {
      const { unrecorded } = await computeRepoCosts({ cwd: ws.repo, ...options });
      return Object.fromEntries(unrecorded.map(({ worktree, branch }) => [worktree, branch]));
    };
    const FEATURE = '.claude/worktrees/feature';
    let worktree;

    beforeEach(() => {
      worktree = ws.addWorktree('feature');
    });

    it('checked out in each worktree', async () => {
      ws.git(['switch', '-qc', 'serial']);
      ws.use(1);
      ws.useIn(worktree, 10);
      assert.deepEqual(await branches(), { '.': 'serial', [FEATURE]: 'feature' });
    });

    it('of each session when a folder is reused on a new branch', async () => {
      ws.useIn(worktree, 1000);
      await ws.costMergeOf('feature', worktree);
      ws.git(['switch', '-q', '--detach'], worktree);
      ws.git(['switch', '-qc', 'later', 'main'], worktree);
      ws.useIn(worktree, 300);
      await ws.costMergeOf('later', worktree);

      const trailers = ws.git(['log', 'main', '--format=%(trailers:key=Claude-Cost-Metrics)']).split('\n').filter(Boolean).map(parseTrailer);
      assert.deepEqual(
        trailers.map(({ worktree: name, branch, cost }) => [name, branch, cost[0].in]),
        [[FEATURE, 'later', 300], [FEATURE, 'feature', 1000]]
      );
    });

    const leftovers = {
      'removed': () => ws.git(['worktree', 'remove', '--force', worktree]),
      'detached': () => ws.git(['switch', '-q', '--detach'], worktree)
    };
    for (const [state, change] of Object.entries(leftovers)) {
      it(`in the latest trailer of a ${state} worktree`, async () => {
        ws.useIn(worktree, 1000);
        await ws.costCommit(worktree);
        ws.useIn(worktree, 20);
        change();
        assert.equal((await branches())[FEATURE], 'feature');
      });
    }

    it('as null for a removed worktree without a trailer', async () => {
      ws.useIn(worktree, 1000);
      ws.git(['worktree', 'remove', '--force', worktree]);
      assert.equal((await branches())[FEATURE], null);
    });
  });

  describe('resolveRepo', () => {
    it('uses the main checkout\'s ID inside a worktree', () => {
      const worktree = ws.addWorktree('feature');
      const { sessionId, sessionIds, current } = resolveRepo({ cwd: worktree });

      assert.equal(sessionId, pwdToSessionId(ws.repo));
      assert.deepEqual(sessionIds, [pwdToSessionId(ws.repo), pwdToSessionId(worktree)]);
      assert.equal(current, '.claude/worktrees/feature');
    });

    it('includes a worktree outside the repository', () => {
      const outside = `${ws.repo}-outside`;
      try {
        ws.addWorktree('feature', outside);
        assert.ok(resolveRepo({ cwd: ws.repo }).sessionIds.includes(pwdToSessionId(outside)));
      } finally {
        ws.git(['worktree', 'remove', '--force', outside]);
      }
    });

    it('leaves out a repository whose path starts with this one\'s', () => {
      ws.use(1, `${ws.repo}-other`);
      assert.deepEqual(resolveRepo({ cwd: ws.repo }).sessionIds, [pwdToSessionId(ws.repo)]);
    });

    it('uses the working directory outside a repository', () => {
      assert.deepEqual(resolveRepo({ cwd: '/' }), { main: '/', current: '.', worktrees: [], sessionId: '-', sessionIds: ['-'] });
    });
  });

  describe('computeRepoCosts', () => {
    const inputs = (rows) => rows.map(row => row.in);

    it('returns usage since the last cost commit and in total', async () => {
      ws.use(100);
      await ws.costCommit();
      ws.use(20);

      const { unrecorded: [{ cost }], cumulative } = await computeRepoCosts({ cwd: ws.repo });

      assert.deepEqual([inputs(cost), inputs(cumulative)], [[20], [120]]);
    });

    it('returns all usage without a cost commit', async () => {
      ws.use(100);

      const { unrecorded: [{ since, cost }] } = await computeRepoCosts({ cwd: ws.repo });

      assert.deepEqual([since, inputs(cost)], [null, [100]]);
    });

    it('lists the current worktree even without usage since the last cost commit', async () => {
      ws.use(100);
      await ws.costCommit();

      const { unrecorded } = await computeRepoCosts({ cwd: ws.repo });

      assert.deepEqual(unrecorded.map(({ worktree, cost }) => [worktree, cost]), [['.', []]]);
    });

    const LATE = '2026-01-05T09:00:00-05:00';
    const EARLY = '2026-01-05T10:00:00+00:00'; // later than LATE as text
    for (const dates of [[LATE, EARLY], [EARLY, LATE]]) {
      it(`starts at the latest cost commit when the log lists ${dates.join(' before ')}`, async () => {
        ws.use(100);
        const deps = { listCostTrailers: () => dates.map(date => ({ date, worktree: '.' })) };
        const { unrecorded: [{ since }] } = await computeRepoCosts({ cwd: ws.repo, deps });
        assert.equal(since, LATE);
      });
    }

    const failing = (message) => () => { throw new Error(message); };

    it('rejects when there is no usage at all', async () => {
      await assert.rejects(computeRepoCosts({ cwd: ws.repo }), /No valid usage found for -/);
    });

    it('rejects when prices can\'t be loaded', async () => {
      ws.use(100);
      const deps = { loadPrices: async () => failing('no prices')() };
      await assert.rejects(computeRepoCosts({ cwd: ws.repo, deps }), /no prices/);
    });

    it('rejects instead of counting all usage when the last cost commit can\'t be read', async () => {
      const deps = { listCostTrailers: failing('git log failed') };
      await assert.rejects(computeRepoCosts({ cwd: ws.repo, deps }), /git log failed/);
    });
  });

  describe('formatCostTrailers', () => {
    const row = (cost) => ({ model: 'm', cost, in: 10, out: 20, cacheWrites: '2k', cacheReads: 0 });
    const since = '2026-03-05T10:00:00Z';
    const until = '2026-03-05T11:00:00.000Z';
    const format = (...unrecorded) => formatCostTrailers({ sessionId: '-p', unrecorded });

    it('records usage since the last cost commit, with keys in the established order', () => {
      const trailer = parseTrailer(format({ worktree: '.', branch: 'main', since, until, cost: [row(1.5)], next: true }));

      assert.deepEqual(trailer, { cost: [row(1.5)], since, until, worktree: '.', branch: 'main', sessionId: '-p' });
      assert.deepEqual(Object.keys(trailer), ['cost', 'since', 'until', 'worktree', 'branch', 'sessionId']);
    });

    it('leaves out since and branch when they are null', () => {
      const trailer = parseTrailer(format({ worktree: '.', branch: null, since: null, cost: [row(9)], next: true }));
      assert.deepEqual(trailer, { cost: [row(9)], worktree: '.', sessionId: '-p' });
    });

    it('writes one line for each worktree that is next and has usage', () => {
      const lines = format(
        { worktree: '.', since, cost: [], next: true },
        { worktree: 'a', since, cost: [row(1)], next: true },
        { worktree: 'b', since, cost: [row(2)], next: false },
        { worktree: 'c', since, cost: [row(3)], next: true }
      ).split('\n');
      assert.deepEqual(lines.map(line => parseTrailer(line).worktree), ['a', 'c']);
    });

    it('throws and names the worktree when there is no usage to record', () => {
      const other = { worktree: '.', since, cost: [row(1)], next: false };
      assert.throws(() => format({ worktree: 'a', since, cost: [], next: true }, other), /No valid usage found for -p in worktree a since 2026/);
    });
  });
});
