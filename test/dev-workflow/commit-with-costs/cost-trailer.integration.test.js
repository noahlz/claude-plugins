import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv, teardownTestEnv, execGit } from '../../lib/helpers.js';
import { derivedSessionId, parseTrailer, runCostTrailer, setupGitRepo, stageFile, writeTranscript } from './helpers.js';

const PAST = '2026-01-01T00:00:00.000Z';

describe('commit-with-costs: cost-trailer.js integration tests', () => {
  let testEnv;
  let configPath;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
    configPath = join(testEnv.tmpDir, '.claude', 'settings.plugins.commit-with-costs.json');
  });

  afterEach(() => {
    teardownTestEnv(testEnv);
  });

  /** Assert the contract that makes `COST=$(...) && git commit` stop. */
  function assertFails(result, reason) {
    assert.equal(result.exitCode, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, reason);
  }

  it('derives the session ID from the project root and writes no config', () => {
    writeTranscript(testEnv, derivedSessionId(testEnv), [{ timestamp: PAST }]);
    const subdir = join(testEnv.tmpDir, 'sub');
    mkdirSync(subdir);

    const result = runCostTrailer(testEnv, { cwd: subdir });

    assert.equal(parseTrailer(result.stdout).sessionId, derivedSessionId(testEnv));
    assert.equal(existsSync(configPath), false);
  });

  it('prefers the session ID from an existing config', () => {
    writeFileSync(configPath, JSON.stringify({ sessionId: '-configured' }));
    writeTranscript(testEnv, '-configured', [{ timestamp: PAST }]);

    assert.equal(parseTrailer(runCostTrailer(testEnv).stdout).sessionId, '-configured');
  });

  it('leaves out models with zero usage', () => {
    writeTranscript(testEnv, derivedSessionId(testEnv), [
      { timestamp: PAST, model: 'used' },
      { timestamp: PAST, model: 'unused', cost: 0, input: 0, output: 0 }
    ]);

    const { cost } = parseTrailer(runCostTrailer(testEnv).stdout);

    assert.deepEqual(cost.map(c => c.model), ['used']);
  });

  it('fails when the session has no usage', () => {
    writeTranscript(testEnv, '-another-session', [{ timestamp: PAST }]);

    assertFails(runCostTrailer(testEnv), /No valid usage found/);
  });

  it('fails when the config has no sessionId', () => {
    writeFileSync(configPath, '{}');

    assertFails(runCostTrailer(testEnv), /missing sessionId/);
  });

  it('anchors the next run to a commit made with git commit --trailer', () => {
    const cwd = testEnv.tmpDir;
    const sessionId = derivedSessionId(testEnv);
    const attribution = 'Co-Authored-By: Claude <noreply@anthropic.com>';
    writeTranscript(testEnv, sessionId, [{ timestamp: PAST, cost: 0.5 }]);

    const first = runCostTrailer(testEnv).stdout.trim();
    assert.equal(parseTrailer(first).method, 'cum');

    stageFile(testEnv, 'change.txt');
    const commit = execGit(['commit', '-m', `Add change\n\n${attribution}`, '--trailer', first], { cwd });
    assert.equal(commit.exitCode, 0, commit.stderr);

    const trailers = execGit(['log', '-1', '--format=%(trailers)'], { cwd }).stdout.trim();
    assert.equal(trailers, `${attribution}\n${first}`);

    const later = new Date(Date.now() + 3_600_000).toISOString();
    writeTranscript(testEnv, sessionId, [{ timestamp: PAST, cost: 0.5 }, { timestamp: later, cost: 0.25 }]);

    const next = parseTrailer(runCostTrailer(testEnv).stdout);
    assert.equal(next.method, 'inc');
    assert.equal(next.since, execGit(['log', '-1', '--format=%aI'], { cwd }).stdout.trim());
    assert.equal(next.cost[0].cost, 0.25);
  });
});
