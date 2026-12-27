import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execGit, execNodeScript, getPluginScriptPath } from '../../lib/helpers.js';
import { pwdToSessionId } from '../../../plugins/dev-workflow/lib/ccusage-operations.js';

const TRAILER_PREFIX = 'Claude-Cost-Metrics: ';

/**
 * Initialize a git repository in test environment
 * @param {Object} testEnv - Test environment from setupTestEnv
 */
export function setupGitRepo(testEnv) {
  // Pin the branch name: without it the initial branch follows the machine's
  // init.defaultBranch, which is unset on CI runners and falls back to 'master'.
  execGit(['init', '--initial-branch=main'], { cwd: testEnv.tmpDir });
  execGit(['config', 'user.email', 'test@example.com'], { cwd: testEnv.tmpDir });
  execGit(['config', 'user.name', 'Test User'], { cwd: testEnv.tmpDir });

  // Create initial commit
  writeFileSync(join(testEnv.tmpDir, 'initial.txt'), 'initial');
  execGit(['add', 'initial.txt'], { cwd: testEnv.tmpDir });
  execGit(['commit', '-m', 'initial commit'], { cwd: testEnv.tmpDir });
}

/**
 * Write a file and stage it with git
 * @param {Object} testEnv - Test environment
 * @param {string} filename - File name to create
 * @param {string} content - File content
 */
export function stageFile(testEnv, filename, content = 'test content') {
  writeFileSync(join(testEnv.tmpDir, filename), content);
  execGit(['add', filename], { cwd: testEnv.tmpDir });
}

/** Add a linked worktree on a new branch and return its path. */
export function addWorktree(testEnv, branch) {
  const path = join(testEnv.tmpDir, '.claude', 'worktrees', branch);
  execGit(['worktree', 'add', '-b', branch, path], { cwd: testEnv.tmpDir });
  return path;
}

/** Session ID Claude Code would give the test repo. git reports the symlink-free path. */
export function derivedSessionId(testEnv) {
  return pwdToSessionId(realpathSync(testEnv.tmpDir));
}

/**
 * Write a transcript for a session under the test's own Claude directory.
 * `costUSD` on each entry keeps ccusage from fetching prices over the network.
 * @param {Object} testEnv
 * @param {string} sessionId
 * @param {Array<{timestamp: string, model?: string, cost?: number, input?: number, output?: number}>} entries
 */
export function writeTranscript(testEnv, sessionId, entries) {
  const dir = join(testEnv.tmpDir, '.claude', 'projects', sessionId);
  mkdirSync(dir, { recursive: true });
  const lines = entries.map(({ timestamp, model = 'test-model', cost = 0.5, input = 10, output = 20 }, i) => JSON.stringify({
    timestamp,
    requestId: `req-${i}`,
    costUSD: cost,
    message: { id: `msg-${i}`, model, usage: { input_tokens: input, output_tokens: output } }
  }));
  writeFileSync(join(dir, 'transcript.jsonl'), lines.join('\n') + '\n');
}

/** Run cost-trailer.js against the test's own Claude directory. */
export function runCostTrailer(testEnv, { cwd = testEnv.tmpDir } = {}) {
  return execNodeScript(getPluginScriptPath('dev-workflow', 'commit-with-costs', 'cost-trailer.js'), {
    cwd,
    env: { CLAUDE_CONFIG_DIR: join(testEnv.tmpDir, '.claude') }
  });
}

/** Parse a single `Claude-Cost-Metrics: {...}` line, rejecting any other output around it. */
export function parseTrailer(output) {
  const line = output.replace(/\n$/, '');
  if (!line.startsWith(TRAILER_PREFIX) || line.includes('\n')) {
    throw new Error(`Expected exactly one trailer line, got: ${JSON.stringify(output)}`);
  }
  return JSON.parse(line.slice(TRAILER_PREFIX.length));
}
