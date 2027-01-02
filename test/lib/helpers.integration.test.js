import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execGit, execNodeScript, setupTestEnv, teardownTestEnv } from './helpers.js';

describe('test helpers', () => {
  let testEnv;

  beforeEach(() => {
    testEnv = setupTestEnv();
  });

  afterEach(() => {
    teardownTestEnv(testEnv);
  });

  it('reports a killed script as a failure', () => {
    const script = join(testEnv.tmpDir, 'killed.js');
    writeFileSync(script, "process.kill(process.pid, 'SIGKILL');");

    assert.equal(execNodeScript(script).exitCode, 137);
  });

  it('throws when a command cannot start', () => {
    assert.throws(() => execGit(['status'], { cwd: join(testEnv.tmpDir, 'missing') }), /ENOENT/);
  });
});
