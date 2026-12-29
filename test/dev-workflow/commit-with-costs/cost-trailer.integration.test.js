import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { setupTestEnv, teardownTestEnv, execGit } from '../../lib/helpers.js';
import { addWorktree, derivedSessionId, parseTrailer, runCostTrailer, setupGitRepo, stageFile, writeTranscript } from './helpers.js';

const PAST = '2026-01-01T00:00:00.000Z';

describe('commit-with-costs: cost-trailer.js integration tests', () => {
  let testEnv;

  beforeEach(() => {
    testEnv = setupTestEnv();
    setupGitRepo(testEnv);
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

  it('derives the session ID from the repository root', () => {
    writeTranscript(testEnv, derivedSessionId(testEnv), [{ timestamp: PAST }]);
    const subdir = join(testEnv.tmpDir, 'sub');
    mkdirSync(subdir);

    const result = runCostTrailer(testEnv, { cwd: subdir });

    assert.equal(parseTrailer(result.stdout).sessionId, derivedSessionId(testEnv));
  });

  it('keeps the note about an unpriced model out of the trailer', () => {
    writeTranscript(testEnv, derivedSessionId(testEnv), [{ timestamp: PAST, model: 'local-model' }]);

    const { stdout, stderr } = runCostTrailer(testEnv);

    assert.deepEqual(parseTrailer(stdout).cost.map(c => [c.model, c.cost]), [['local-model', 0]]);
    assert.match(stderr, /no price found for local-model/);
  });

  it('fails when the session has no usage', () => {
    writeTranscript(testEnv, '-another-session', [{ timestamp: PAST }]);

    assertFails(runCostTrailer(testEnv), /No valid usage found/);
  });

  it('fails when there is no usage since the last cost commit', () => {
    writeTranscript(testEnv, derivedSessionId(testEnv), [{ timestamp: PAST }]);
    const trailer = runCostTrailer(testEnv).stdout.trim();
    execGit(['commit', '--allow-empty', '-m', 'Add change', '--trailer', trailer], { cwd: testEnv.tmpDir });

    assertFails(runCostTrailer(testEnv), /No valid usage found for \S+ in the main checkout since/);
  });

  it('prints a line for the merged branch\'s worktree, and git keeps both lines as trailers', () => {
    const worktree = realpathSync(addWorktree(testEnv, 'feature'));
    writeTranscript(testEnv, derivedSessionId(testEnv), [{ timestamp: PAST }, { timestamp: PAST, cwd: worktree }]);

    const output = runCostTrailer(testEnv, { args: ['feature'] }).stdout.trim();
    execGit(['commit', '--allow-empty', '-m', 'Merge feature', '--trailer', output], { cwd: testEnv.tmpDir });

    assert.deepEqual(output.split('\n').map(line => parseTrailer(line).worktree), ['.', '.claude/worktrees/feature']);
    assert.equal(execGit(['log', '-1', '--format=%(trailers)'], { cwd: testEnv.tmpDir }).stdout.trim(), output);
  });

  it('anchors the next run to a commit made with git commit --trailer', () => {
    const cwd = testEnv.tmpDir;
    const sessionId = derivedSessionId(testEnv);
    const attribution = 'Co-Authored-By: Claude <noreply@anthropic.com>';
    writeTranscript(testEnv, sessionId, [{ timestamp: PAST }]);

    const first = runCostTrailer(testEnv).stdout.trim();
    assert.equal(parseTrailer(first).method, 'cum');

    stageFile(testEnv, 'change.txt');
    const commit = execGit(['commit', '-m', `Add change\n\n${attribution}`, '--trailer', first], { cwd });
    assert.equal(commit.exitCode, 0, commit.stderr);

    const trailers = execGit(['log', '-1', '--format=%(trailers)'], { cwd }).stdout.trim();
    assert.equal(trailers, `${attribution}\n${first}`);

    const later = new Date(Date.now() + 3_600_000).toISOString();
    writeTranscript(testEnv, sessionId, [{ timestamp: PAST }, { timestamp: later, input: 250_000 }]);

    const next = parseTrailer(runCostTrailer(testEnv).stdout);
    assert.equal(next.method, 'inc');
    assert.equal(next.since, execGit(['log', '-1', '--format=%aI'], { cwd }).stdout.trim());
    assert.equal(next.cost[0].cost, 0.25);
  });
});
