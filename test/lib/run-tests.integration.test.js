import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execGit, execNodeScript, setupTestEnv, teardownTestEnv } from './helpers.js';

describe('run-tests.js', () => {
  let testEnv;
  let runner;

  beforeEach(() => {
    testEnv = setupTestEnv();
    // A copy writes its results to its own dist/, not over those of the current run
    mkdirSync(join(testEnv.tmpDir, 'test'));
    runner = join(testEnv.tmpDir, 'test', 'run-tests.js');
    copyFileSync(join(import.meta.dirname, '..', 'run-tests.js'), runner);
    writeFileSync(join(testEnv.tmpDir, 'package.json'), '{ "type": "module" }');
  });

  afterEach(() => {
    teardownTestEnv(testEnv);
  });

  /** Run one test with this body. */
  function runTest(body, env = {}) {
    writeFileSync(join(testEnv.tmpDir, 'test', 'sample.test.js'), `
      import { it } from 'node:test';
      import { strict as assert } from 'node:assert';
      import { spawnSync } from 'node:child_process';
      it('sample', () => { ${body} });
    `);
    // Without NODE_TEST_CONTEXT, which would make the inner run report to the outer one,
    // and without npm's silent mode, which would hide the output
    const cleared = { NODE_TEST_CONTEXT: undefined, npm_config_loglevel: undefined, npm_config_silent: undefined };
    return execNodeScript(runner, { cwd: testEnv.tmpDir, env: { ...cleared, ...env } });
  }

  it('succeeds when the tests pass', () => {
    const { exitCode, stdout } = runTest('');

    assert.equal(exitCode, 0, stdout);
    assert.match(stdout, /tests 1/);
  });

  it('fails when a failing test prints more than 1 MB', () => {
    // Silent, because the helper that runs it has an output limit too
    const env = { npm_config_loglevel: 'silent' };

    const { exitCode, stderr } = runTest("assert.fail('x'.repeat(3_000_000));", env);

    assert.equal(exitCode, 1);
    assert.equal(stderr, '');
  });

  it('fails when the test run is killed', () => {
    const { exitCode, stderr } = runTest("process.kill(process.ppid, 'SIGKILL');");

    assert.equal(exitCode, 1);
    assert.match(stderr, /did not finish: killed by SIGKILL/);
  });

  it('keeps the repository of a git hook away from the tests', () => {
    const repo = join(testEnv.tmpDir, 'outer');
    execGit(['init', repo]);

    const { exitCode, stdout } = runTest(
      "assert.notEqual(spawnSync('git', ['rev-parse', '--git-dir']).status, 0);",
      { GIT_DIR: join(repo, '.git') }
    );

    assert.equal(exitCode, 0, stdout);
  });

  it("keeps the user's git config away from the tests", () => {
    const config = join(testEnv.tmpDir, 'gitconfig');
    writeFileSync(config, '[commit]\n\tgpgsign = true\n');

    const { exitCode, stdout } = runTest(
      "assert.equal(spawnSync('git', ['config', 'commit.gpgsign'], { encoding: 'utf8' }).stdout, '');",
      { GIT_CONFIG_GLOBAL: config }
    );

    assert.equal(exitCode, 0, stdout);
  });
});
