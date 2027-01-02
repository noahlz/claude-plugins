import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execNodeScript, getPluginLibPath } from '../../lib/helpers.js';

const SCRIPT = getPluginLibPath('dev-workflow', 'check-node-version.js');

/** Run the check as if Node.js had this version. */
function checkVersion(version) {
  const preload = `Object.defineProperty(process, 'version', { value: '${version}' });`;
  const env = { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(preload)}` };
  const { exitCode, stdout } = execNodeScript(SCRIPT, { env });
  // The skills read the output, and another exit code would abort them
  assert.equal(exitCode, 0);
  return stdout.trim();
}

describe('check-node-version.js', () => {
  it('accepts the minimum version', () => {
    assert.equal(checkVersion('v24.0.0'), '✓ Node.js v24.0.0');
  });

  it('reports an older version as an error', () => {
    assert.match(checkVersion('v23.11.1'), /^ERROR: Node\.js 24\+ required \(found: v23\.11\.1\)/);
  });
});
