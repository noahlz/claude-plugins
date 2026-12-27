import { execFileSync } from 'child_process';

/**
 * Run a git command with arguments passed verbatim (no shell).
 * execFileSync rather than execSync so branch names and format strings containing
 * shell metacharacters reach git unmangled.
 */
export function execGit(args, options = {}) {
  const { cwd = process.cwd(), input = '' } = options;

  try {
    const result = execFileSync('git', args, {
      cwd,
      input,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    return {
      stdout: result,
      stderr: '',
      exitCode: 0
    };
  } catch (error) {
    return {
      stdout: error.stdout || '',
      // ENOBUFS and spawn failures leave stderr empty; the message is the only clue
      stderr: error.stderr || error.message || '',
      exitCode: error.status || 1
    };
  }
}

/**
 * Absolute path of the repository working tree root.
 * @param {Object} options - { cwd }
 * @returns {string|null}
 */
export function getRepoRoot(options = {}) {
  const result = execGit(['rev-parse', '--show-toplevel'], options);
  return result.exitCode === 0 ? result.stdout.trim() || null : null;
}

const COMMIT_DELIMITER = '---COMMIT-END---';
const COST_TRAILER_PREFIX = 'Claude-Cost-Metrics: ';

/**
 * Get the ISO 8601 author date of the latest commit, on any ref, whose Claude-Cost-Metrics
 * trailer names the given sessionId.
 *
 * - Commits without a matching trailer are skipped: their costs were never recorded.
 * - Every ref counts, because worktrees and branches of a repository share one pool of usage.
 *   `--all` also covers remote branches (a merged PR not pulled yet) and detached worktrees.
 * - Dates are compared rather than taking the first match: a rebase puts older commits on top
 *   and keeps their author dates.
 *
 * --grep narrows the log to commits mentioning both the trailer and the quoted session id.
 * Quoting keeps "-Users-me-proj" from matching "-Users-me-proj--claude-worktrees-x". A grep hit
 * is only a candidate: the first trailer line must parse and carry this session.
 *
 * @param {string} sessionId - The session ID to match (e.g. "-Users-foo-bar")
 * @param {Object} options - { cwd }
 * @returns {string|null} ISO 8601 date string, or null if no matching commit (or no commits) exist
 * @throws {Error} when git fails while reading history, so a failure can't pass for "no anchor"
 */
export function getLastCostCommitDate(sessionId, options = {}) {
  if (execGit(['rev-parse', '--verify', '--quiet', 'HEAD'], options).exitCode !== 0) {
    return null;
  }

  const result = execGit([
    'log', '--all', '--all-match', '--fixed-strings',
    `--grep=${COST_TRAILER_PREFIX}`,
    `--grep=${JSON.stringify(sessionId)}`,
    `--format=%aI%n%B${COMMIT_DELIMITER}`
  ], options);

  if (result.exitCode !== 0) {
    throw new Error(`git log failed while looking for the last cost commit: ${result.stderr.trim()}`);
  }

  let latest = null;
  for (const block of result.stdout.split(COMMIT_DELIMITER)) {
    const [date, ...message] = block.trim().split('\n');
    // --grep matches anywhere in a line; a mid-line mention has no trailer line to read
    const trailerLine = message.map(l => l.trim()).find(l => l.startsWith(COST_TRAILER_PREFIX));
    if (!trailerLine) continue;

    let trailer;
    try {
      trailer = JSON.parse(trailerLine.slice(COST_TRAILER_PREFIX.length));
    } catch {
      continue;
    }
    // Compared as instants because author dates carry different timezone offsets
    if (trailer?.sessionId === sessionId && (!latest || Date.parse(date) > Date.parse(latest))) {
      latest = date;
    }
  }
  return latest;
}

/**
 * Absolute paths of the repository's worktrees, main worktree first.
 * @param {Object} options - { cwd }
 * @returns {Array<string>} Empty outside a repository
 */
export function listWorktreePaths(options = {}) {
  return execGit(['worktree', 'list', '--porcelain'], options).stdout
    .split('\n')
    .filter(line => line.startsWith('worktree '))
    .map(line => line.slice('worktree '.length).trim());
}

/**
 * True when cwd is a linked worktree rather than the main working tree.
 * A linked worktree's own git dir sits under the main repository's common dir,
 * so the two paths differ only there.
 * @param {Object} options - { cwd }
 * @returns {boolean}
 */
export function isLinkedWorktree(options = {}) {
  const gitDir = execGit(['rev-parse', '--absolute-git-dir'], options);
  const commonDir = execGit(['rev-parse', '--path-format=absolute', '--git-common-dir'], options);
  if (gitDir.exitCode !== 0 || commonDir.exitCode !== 0) return false;
  return gitDir.stdout.trim() !== commonDir.stdout.trim();
}
