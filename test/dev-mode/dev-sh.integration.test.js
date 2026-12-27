import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const pluginsDir = path.join(repoRoot, 'plugins');

describe('dev.sh', () => {
  let stubDir;
  let banner;
  let claudeArgs;

  before(() => {
    // A stand-in `claude` that prints one argument per line and exits with a known status.
    stubDir = mkdtempSync(path.join(tmpdir(), 'dev-sh-'));
    writeFileSync(path.join(stubDir, 'claude'), '#!/bin/bash\nprintf "%s\\n" "$@"\nexit 7\n', { mode: 0o755 });

    // Run from outside the repo, so a path relative to the working directory would fail.
    const result = spawnSync(path.join(repoRoot, 'dev.sh'), ['--resume', 'two words'], {
      cwd: stubDir,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${stubDir}${path.delimiter}${process.env.PATH}` },
    });
    assert.equal(result.status, 7, `expected the stub's exit status, stderr: ${result.stderr}`);
    [banner, ...claudeArgs] = result.stdout.trimEnd().split('\n');
  });

  after(() => rmSync(stubDir, { recursive: true, force: true }));

  it('prints a banner with the source path', () => {
    assert.equal(banner, `DEV MODE: plugins load from ${pluginsDir}`);
  });

  it('passes every plugin folder, then the caller\'s arguments', () => {
    const pluginArgs = readdirSync(pluginsDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort()
      .flatMap(name => ['--plugin-dir', path.join(pluginsDir, name)]);
    assert.deepEqual(claudeArgs, [...pluginArgs, '--resume', 'two words']);
  });
});
