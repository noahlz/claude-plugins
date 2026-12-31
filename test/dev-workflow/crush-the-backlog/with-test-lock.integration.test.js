import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { setupTestEnv, teardownTestEnv, execGit, getPluginScriptPath } from '../../lib/helpers.js';
import { setupGitRepo } from '../commit-with-costs/helpers.js';

const SCRIPT = getPluginScriptPath('dev-workflow', 'crush-the-backlog', 'with-test-lock.js');

describe('crush-the-backlog: with-test-lock.js integration tests', () => {
  let testEnv;
  let repo;
  let lock;
  let children;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
    repo = realpathSync(testEnv.tmpDir);
    lock = join(repo, '.git', 'crush-the-backlog-tests.lock');
    children = [];
  });

  afterEach(async () => {
    for (const { child, done } of children) {
      child.kill();
      await done;
    }
    teardownTestEnv(testEnv);
  });

  /** Start the script with `code` as a Node command. `done` resolves to its exit code and stderr. */
  function start(code, { wait = '1', cwd = repo } = {}) {
    const child = spawn(process.execPath, [SCRIPT, '--wait', wait, '--', process.execPath, '-e', code], {
      cwd,
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';
    child.stderr.on('data', data => { stderr += data; });
    const done = once(child, 'close').then(([exitCode]) => ({ exitCode, stderr }));
    children.push({ child, done });
    return { child, done };
  }

  async function waitForFile(file) {
    const deadline = Date.now() + 5000;
    while (!existsSync(file)) {
      assert.ok(Date.now() < deadline, `${file} was not created`);
      await sleep(10);
    }
  }

  /** Start a command that holds the lock until it is stopped, and wait until it has the lock. */
  async function holdLock(code = '') {
    const ready = join(repo, 'ready');
    const holder = start(`${code}; fs.writeFileSync(${JSON.stringify(ready)}, ""); setInterval(() => {}, 1000)`);
    await waitForFile(ready);
    return holder;
  }

  /** A lock file left behind by a process that no longer runs. */
  function leaveStaleLock() {
    const { pid } = spawnSync(process.execPath, ['-e', '']);
    mkdirSync(lock);
    writeFileSync(join(lock, `${pid}-stale`), '');
  }

  const append = (file, text) => `fs.appendFileSync(${JSON.stringify(file)}, ${JSON.stringify(text)})`;

  /** Commands that log when they start and end. Overlapping runs show up as two starts in a row. */
  async function runAtOnce(count) {
    const log = join(repo, 'log');
    const code = `${append(log, 'start ')}; setTimeout(() => ${append(log, 'end ')}, 30)`;
    const results = await Promise.all(Array.from({ length: count }, () => start(code).done));
    assert.deepEqual(results.map(({ exitCode }) => exitCode), Array(count).fill(0));
    return readFileSync(log, 'utf8');
  }

  it('exits with the exit code of the command', async () => {
    assert.equal((await start('process.exit(3)').done).exitCode, 3);
  });

  it('runs commands that start together one at a time', async () => {
    assert.equal(await runAtOnce(4), 'start end '.repeat(4));
  });

  it('runs one command at a time after a lock was left behind', async () => {
    leaveStaleLock();

    assert.equal(await runAtOnce(4), 'start end '.repeat(4));
  });

  it('shares the lock between worktrees', async () => {
    const worktree = join(repo, 'other');
    assert.equal(execGit(['worktree', 'add', worktree], { cwd: repo }).exitCode, 0);
    await holdLock();

    assert.equal((await start('', { wait: '0', cwd: worktree }).done).exitCode, 75);
  });

  it('does not run the command when it gives up waiting', async () => {
    const { child } = await holdLock();
    const file = join(repo, 'ran');

    const { exitCode, stderr } = await start(append(file, 'x'), { wait: '0.001' }).done;

    assert.equal(exitCode, 75);
    assert.match(stderr, new RegExp(`process ${child.pid} still has the test lock`));
    assert.equal(existsSync(file), false);
  });

  it('leaves nothing behind when the command fails', async () => {
    await start('process.exit(1)').done;

    assert.deepEqual(readdirSync(join(repo, '.git')).filter(name => name.includes('crush')), []);
  });

  it('frees the lock when the command cannot be started', async () => {
    const result = spawnSync(process.execPath, [SCRIPT, '--', 'no-such-command'], { cwd: repo, encoding: 'utf8' });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /ENOENT/);
    assert.equal(existsSync(lock), false);
  });

  it('holds the lock until a stopped command has ended', async () => {
    const ended = join(repo, 'ended');
    const { child, done } = await holdLock(
      `process.on("SIGTERM", () => setTimeout(() => { ${append(ended, 'x')}; process.exit(0) }, 100))`
    );

    child.kill('SIGTERM');
    await done;

    assert.equal(existsSync(ended), true);
    assert.equal(existsSync(lock), false);
  });

  it('rejects an invalid wait', async () => {
    const { exitCode, stderr } = await start('', { wait: 'soon' }).done;

    assert.equal(exitCode, 1);
    assert.match(stderr, /Invalid --wait "soon"/);
  });

  it('rejects a missing command', () => {
    const result = spawnSync(process.execPath, [SCRIPT], { cwd: repo, encoding: 'utf8' });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Missing command/);
  });
});
