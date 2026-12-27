import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { execNodeScript, getPluginScriptPath, setupTestEnv, teardownTestEnv } from '../../lib/helpers.js';
import { derivedSessionId, setupGitRepo, writeTranscript } from '../commit-with-costs/helpers.js';

describe('view-cost-metrics: cost-workflow.js', () => {
  let testEnv;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
  });

  afterEach(() => teardownTestEnv(testEnv));

  const run = (...args) => {
    const { stdout, exitCode } = execNodeScript(getPluginScriptPath('dev-workflow', 'view-cost-metrics', 'cost-workflow.js'), {
      args, cwd: testEnv.tmpDir, env: { CLAUDE_CONFIG_DIR: join(testEnv.tmpDir, '.claude'), HOME: testEnv.tmpDir }
    });
    return { exitCode, json: JSON.parse(stdout) };
  };

  it('prints the repository\'s costs without any config', () => {
    writeTranscript(testEnv, derivedSessionId(testEnv), [{ timestamp: '2026-01-01T00:00:00Z' }]);

    const { json, exitCode } = run('cumulative');

    assert.equal(exitCode, 0);
    assert.equal(json.data.current_cost[0].cost, 0.5);
    assert.deepEqual({ ...json.data, current_cost: undefined }, {
      session_id: derivedSessionId(testEnv), method: 'cum', since: null, current_cost: undefined, cleanup_period_days: 30
    });
  });

  it('reports an error as JSON when there is no usage', () => {
    writeTranscript(testEnv, '-another-session', [{ timestamp: '2026-01-01T00:00:00Z' }]);
    const { json, exitCode } = run();

    assert.equal(exitCode, 1);
    assert.equal(json.status, 'error');
    assert.match(json.message, /No valid usage found/);
  });
});
