import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { execNodeScript, getPluginLibPath } from '../../lib/helpers.js';
import { setupTestEnv, teardownTestEnv } from './helpers.js';

describe('lib: check-dependencies.js', () => {
  let testEnv;

  beforeEach(() => {
    testEnv = setupTestEnv();
    writeFileSync(join(testEnv.tmpDir, 'package.json'), JSON.stringify({ dependencies: { '@scope/new': '1.0.0' } }));
    // Stands in for npm, so no test installs anything
    mkdirSync(join(testEnv.tmpDir, 'bin'));
    writeFileSync(join(testEnv.tmpDir, 'bin', 'npm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  });

  afterEach(() => teardownTestEnv(testEnv));

  const install = (name) => mkdirSync(join(testEnv.tmpDir, 'node_modules', name), { recursive: true });
  const run = () => execNodeScript(getPluginLibPath('dev-workflow', 'check-dependencies.js'), {
    args: [testEnv.tmpDir],
    env: { PATH: `${join(testEnv.tmpDir, 'bin')}${delimiter}${process.env.PATH}` }
  }).stdout;

  it('prints nothing when every dependency is installed', () => {
    install('@scope/new');
    assert.equal(run(), '');
  });

  it('installs when node_modules lacks a dependency', () => {
    install('old');
    assert.match(run(), /Plugin dependencies installed/);
  });
});
