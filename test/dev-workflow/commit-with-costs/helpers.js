import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execGit, execNodeScript, getPluginScriptPath } from '../../lib/helpers.js';
import { pwdToSessionId } from '../../../plugins/dev-workflow/lib/transcripts.js';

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

/** Units and extractors as genai-prices publishes them, reduced to what the tests use. */
const TOKENS = { family: 'tokens' };
const INPUT = { ...TOKENS, direction: 'input' };
const PRICE_UNITS = {
  input_tokens: { per: 1e6, price_key: 'input_mtok', dimensions: INPUT },
  output_tokens: { per: 1e6, price_key: 'output_mtok', dimensions: { ...TOKENS, direction: 'output' } },
  cache_read_tokens: { per: 1e6, price_key: 'cache_read_mtok', dimensions: { ...INPUT, token_type: 'cache_read' } },
  cache_write_tokens: { per: 1e6, price_key: 'cache_write_mtok', dimensions: { ...INPUT, token_type: 'cache_write' } },
  cache_write_5m_tokens: { per: 1e6, price_key: 'cache_write_5m_mtok', dimensions: { ...INPUT, token_type: 'cache_write', cache_ttl: '5m' } },
  cache_write_1h_tokens: { per: 1e6, price_key: 'cache_write_1h_mtok', dimensions: { ...INPUT, token_type: 'cache_write', cache_ttl: '1h' } }
};
const USAGE_MAPPINGS = [
  ['input_tokens', 'input_tokens'],
  ['cache_creation_input_tokens', 'input_tokens'],
  ['cache_read_input_tokens', 'input_tokens'],
  ['cache_creation_input_tokens', 'cache_write_tokens'],
  [['cache_creation', 'ephemeral_5m_input_tokens'], 'cache_write_5m_tokens'],
  [['cache_creation', 'ephemeral_1h_input_tokens'], 'cache_write_1h_tokens'],
  ['cache_read_input_tokens', 'cache_read_tokens'],
  ['output_tokens', 'output_tokens']
].map(([path, dest]) => ({ path, dest, required: false }));

/** A `claude-test` model at $1 per million input tokens and $10 per million output tokens. */
export const TEST_MODEL = {
  id: 'claude-test',
  match: { equals: 'claude-test' },
  prices: { input_mtok: 1, output_mtok: 10, cache_write_mtok: 2, cache_write_1h_mtok: 3, cache_read_mtok: 0.1 }
};

/** Price data in the published format, with Anthropic as its only provider. */
export function priceData(models = [TEST_MODEL]) {
  const extractors = [{ api_flavor: 'default', root: 'usage', model_path: 'model', mappings: USAGE_MAPPINGS }];
  return {
    units: PRICE_UNITS,
    providers: [{ id: 'anthropic', name: 'Anthropic', api_pattern: 'https://api\\.anthropic\\.com', extractors, models }]
  };
}

export function priceCachePath(cacheHome) {
  return join(cacheHome, 'dev-workflow', 'claude-prices.json');
}

/** Write a price cache under `cacheHome`. A fresh one keeps the scripts off the network. */
export function writePriceCache(cacheHome, { fetchedAt = Date.now(), data = priceData() } = {}) {
  mkdirSync(join(cacheHome, 'dev-workflow'), { recursive: true });
  writeFileSync(priceCachePath(cacheHome), JSON.stringify({ fetchedAt, data }));
}

/**
 * Write a transcript for a session under the test's own Claude directory.
 * @param {Object} testEnv
 * @param {string} sessionId
 * @param {Array<{timestamp: string, cwd?: string, model?: string, input?: number, output?: number, usage?: object}>} entries
 *   `usage` holds further usage fields. By default an entry costs $0.50.
 */
export function writeTranscript(testEnv, sessionId, entries) {
  const dir = join(testEnv.tmpDir, '.claude', 'projects', sessionId);
  mkdirSync(dir, { recursive: true });
  const lines = entries.map(({ timestamp, cwd = realpathSync(testEnv.tmpDir), model = 'claude-test', input = 500_000, output = 0, usage = {} }, i) => JSON.stringify({
    timestamp,
    cwd,
    requestId: `req-${i}`,
    message: { id: `msg-${i}`, model, usage: { input_tokens: input, output_tokens: output, ...usage } }
  }));
  writeFileSync(join(dir, 'transcript.jsonl'), lines.join('\n') + '\n');
}

/** Run a cost script against the test's own Claude directory and price cache, away from the real ones. */
export function runCostScript(testEnv, skill, script, { cwd = testEnv.tmpDir, input = '', args = [] } = {}) {
  const cacheHome = join(testEnv.tmpDir, '.cache');
  writePriceCache(cacheHome);
  return execNodeScript(getPluginScriptPath('dev-workflow', skill, script), {
    cwd,
    input,
    args,
    env: { CLAUDE_CONFIG_DIR: join(testEnv.tmpDir, '.claude'), XDG_CACHE_HOME: cacheHome, HOME: testEnv.tmpDir }
  });
}

export function runCostTrailer(testEnv, options) {
  return runCostScript(testEnv, 'commit-with-costs', 'cost-trailer.js', options);
}

/** Parse a single `Claude-Cost-Metrics: {...}` line, rejecting any other output around it. */
export function parseTrailer(output) {
  const line = output.replace(/\n$/, '');
  if (!line.startsWith(TRAILER_PREFIX) || line.includes('\n')) {
    throw new Error(`Expected exactly one trailer line, got: ${JSON.stringify(output)}`);
  }
  return JSON.parse(line.slice(TRAILER_PREFIX.length));
}
