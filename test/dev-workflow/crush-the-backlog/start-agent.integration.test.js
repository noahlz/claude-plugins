import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { setupTestEnv, teardownTestEnv, execGit, execNodeScript, getPluginScriptPath } from '../../lib/helpers.js';
import { setupGitRepo } from '../commit-with-costs/helpers.js';

const SCRIPT = getPluginScriptPath('dev-workflow', 'crush-the-backlog', 'start-agent.js');
const RULES = readFileSync(join(dirname(SCRIPT), '..', 'references', 'agent-rules.md'), 'utf8').trim();
const BRIEF = 'Fix #12.\n\nDon\'t run "$(whoami)" or `ls`; --bg is only text here.';

describe('crush-the-backlog: start-agent.js integration tests', () => {
  let testEnv;
  let repo;
  let bin;
  let callFile;
  let briefFile;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
    repo = realpathSync(testEnv.tmpDir);

    bin = join(repo, 'bin');
    mkdirSync(bin);
    callFile = join(repo, 'call.json');
    briefFile = join(repo, 'brief.md');
    writeFileSync(briefFile, `${BRIEF}\n`);
    stubClaude('console.log("backgrounded abc123")');
  });

  afterEach(() => {
    teardownTestEnv(testEnv);
  });

  function git(...args) {
    const result = execGit(args, { cwd: repo });
    assert.equal(result.exitCode, 0, result.stderr);
    return result.stdout.trim();
  }

  /** Put a `claude` first on PATH that records its arguments and directory, then runs `body`. */
  function stubClaude(body) {
    const file = join(bin, 'claude');
    writeFileSync(file, `#!/usr/bin/env node
require('fs').writeFileSync(${JSON.stringify(callFile)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }));
${body}
`);
    writeFileSync(join(bin, 'package.json'), '{"type":"commonjs"}');
    chmodSync(file, 0o755);
  }

  /** Run the script. `overrides` replaces its options by name, and undefined leaves one out. */
  function start(overrides = {}, { cwd = repo } = {}) {
    const values = { name: 'issue-12', base: 'main', brief: briefFile, ...overrides };
    return execNodeScript(SCRIPT, {
      cwd,
      args: Object.entries(values).filter(([, value]) => value !== undefined)
        .flatMap(([key, value]) => [`--${key}`, value]),
      env: { PATH: `${bin}${delimiter}${process.env.PATH}` }
    });
  }

  const claudeCall = () => JSON.parse(readFileSync(callFile, 'utf8'));
  const worktree = (name = 'issue-12') => join(repo, '.claude', 'worktrees', name);

  function assertNothingStarted(result, reason) {
    assert.equal(result.exitCode, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, reason);
    assert.equal(existsSync(worktree()), false);
    assert.equal(git('branch', '--list', 'issue-12'), '');
  }

  it('starts the session in the new worktree', () => {
    const result = start();

    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(claudeCall().cwd, worktree());
  });

  it('passes the brief unchanged, followed by the rules for all agents, as the last argument', () => {
    start();

    assert.deepEqual(claudeCall().args, ['--bg', '--name', 'issue-12', `${BRIEF}\n\n${RULES}`]);
  });

  it('passes the model and permission mode', () => {
    start({ model: 'sonnet', 'permission-mode': 'auto' });

    assert.deepEqual(claudeCall().args.slice(3, -1), ['--model', 'sonnet', '--permission-mode', 'auto']);
  });

  it('prints the worktree and the output of claude', () => {
    assert.equal(start().stdout, `Worktree: ${worktree()}\nbackgrounded abc123\n`);
  });

  it('branches from the local base, not from the branch checked out', () => {
    const base = git('rev-parse', 'main');
    git('switch', '-c', 'other');
    git('commit', '--allow-empty', '-m', 'Unrelated commit');

    start();

    assert.equal(git('rev-parse', 'issue-12'), base);
  });

  it('creates the worktree under the main checkout when run in another worktree', () => {
    start();

    start({ name: 'issue-15' }, { cwd: worktree() });

    assert.equal(claudeCall().cwd, worktree('issue-15'));
  });

  it('removes the worktree and branch when claude fails', () => {
    stubClaude('console.error("not trusted"); process.exit(1)');

    assertNothingStarted(start(), /claude --bg failed: not trusted/);
  });

  it('removes the branch when the main checkout lacks the commits of the base', () => {
    git('branch', 'behind');
    git('commit', '--allow-empty', '-m', 'New commit on main');
    git('switch', 'behind');
    stubClaude('process.exit(1)');

    assertNothingStarted(start(), /claude --bg failed/);
  });

  it('keeps the worktree when claude fails after writing to it', () => {
    stubClaude('require("fs").writeFileSync("work.txt", "in progress"); process.exit(1)');

    const result = start();

    assert.equal(existsSync(join(worktree(), 'work.txt')), true);
    assert.match(result.stderr, /claude --bg failed[^]*Could not clean up/);
  });

  it('leaves an existing worktree of the same name alone', () => {
    start();
    writeFileSync(join(worktree(), 'work.txt'), 'in progress');

    const result = start();

    assert.equal(result.exitCode, 1);
    assert.match(result.stderr, /already exists/);
    assert.equal(existsSync(join(worktree(), 'work.txt')), true);
  });

  it('rejects a name that leaves the worktrees folder', () => {
    assertNothingStarted(start({ name: '../issue-12' }), /Invalid --name/);
  });

  it('rejects an empty brief', () => {
    writeFileSync(briefFile, '\n');

    assertNothingStarted(start(), /is empty/);
  });

  it('rejects a missing base', () => {
    assertNothingStarted(start({ base: undefined }), /Missing --base/);
  });
});
