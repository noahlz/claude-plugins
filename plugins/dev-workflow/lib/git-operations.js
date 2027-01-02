import { execFileSync } from 'child_process';

/**
 * Run a git command with arguments passed verbatim (no shell).
 * execFileSync rather than execSync so branch names and format strings containing
 * shell metacharacters reach git unmangled.
 * @returns {{ stdout: string, stderr: string, exitCode: number }}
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
 * Cost trailers of the given session, on any ref.
 *
 * - Every ref counts, because a worktree's cost commits may not be merged yet. `--all` also covers
 *   remote branches (a merged PR not pulled yet) and detached worktrees.
 * - A commit can hold several trailers: one per worktree, or those of the commits it squashed.
 *
 * --grep narrows the log to commits mentioning both the trailer and the quoted session id.
 * Quoting keeps "-Users-me-proj" from matching "-Users-me-proj--claude-worktrees-x". A grep hit
 * is only a candidate: a trailer line must parse and carry this session.
 *
 * @param {string} sessionId - The session ID to match (e.g. "-Users-foo-bar")
 * @param {Object} options - { cwd }
 * @returns {Array<{ date: string, worktree: string|null, branch: string|null }>}
 *   date is the ISO 8601 time up to which the trailer records usage: its `until`, or the author date for older trailers, which have none. The author date is
 *   only an estimate, because an amend keeps the old one and a squash merge sets a new one.
 *   worktree is null for trailers from before costs were split by worktree, which cover all of them.
 *   branch is null for trailers that don't name one.
 * @throws {Error} when git fails while reading history, so a failure can't pass for "no cost commits"
 */
export function listCostTrailers(sessionId, options = {}) {
  if (execGit(['rev-parse', '--verify', '--quiet', 'HEAD'], options).exitCode !== 0) {
    return [];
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

  const found = [];
  for (const block of result.stdout.split(COMMIT_DELIMITER)) {
    const [date, ...message] = block.trim().split('\n');
    for (const line of message.map(l => l.trim())) {
      // --grep matches anywhere in a line; a mid-line mention is not a trailer
      if (!line.startsWith(COST_TRAILER_PREFIX)) continue;

      let trailer;
      try {
        trailer = JSON.parse(line.slice(COST_TRAILER_PREFIX.length));
      } catch {
        continue;
      }
      if (trailer?.sessionId !== sessionId) continue;
      const hasUntil = !Number.isNaN(Date.parse(trailer.until));
      found.push({
        date: hasUntil ? trailer.until : date,
        worktree: trailer.worktree ?? null,
        branch: trailer.branch ?? null
      });
    }
  }
  return found;
}

/**
 * The repository's worktrees, main worktree first.
 * @param {Object} options - { cwd }
 * @returns {Array<{ path: string, branch: string|null, exists: boolean }>} Empty outside a repository.
 *   exists is false when the directory was deleted without `git worktree remove`.
 */
export function listWorktrees(options = {}) {
  return execGit(['worktree', 'list', '--porcelain'], options).stdout
    .split('\n\n')
    .map(block => block.split('\n'))
    .filter(([first]) => first.startsWith('worktree '))
    .map(([first, ...attributes]) => ({
      path: first.slice('worktree '.length).trim(),
      branch: attributes.find(line => line.startsWith('branch '))?.slice('branch refs/heads/'.length) ?? null,
      exists: !attributes.some(line => line.startsWith('prunable'))
    }));
}

const COST_TRACKING_KEY = 'crush-the-backlog.trackCosts';
const UNCHECKED_FILES_KEY = 'crush-the-backlog.uncheckedFiles';

/**
 * Whether crush-the-backlog records costs in this repository. Kept in the repository's git config, which all
 * worktrees share and which is never committed.
 * @param {Object} options - { cwd }
 * @returns {boolean|null} null when the user hasn't chosen yet
 * @throws {Error} outside a repository, or when the value isn't a boolean
 */
export function getCostTracking(options = {}) {
  const result = execGit(['config', '--local', '--type=bool', '--get', COST_TRACKING_KEY], options);
  if (result.exitCode === 0) return result.stdout.trim() === 'true';
  // git exits with 1 when the key is unset, and with higher codes for real errors
  if (result.exitCode === 1) return null;
  throw new Error(`Could not read ${COST_TRACKING_KEY}: ${result.stderr.trim()}`);
}

/**
 * @param {boolean} enabled
 * @param {Object} options - { cwd }
 * @throws {Error} when git can't write the setting
 */
export function setCostTracking(enabled, options = {}) {
  const result = execGit(['config', '--local', COST_TRACKING_KEY, String(enabled)], options);
  if (result.exitCode !== 0) throw new Error(`Could not save ${COST_TRACKING_KEY}: ${result.stderr.trim()}`);
}

/**
 * The files that none of the project's checks read, as globs from the repository's root. Kept like the cost setting.
 * @param {Object} options - { cwd }
 * @returns {string[]|null} null when the user hasn't chosen yet
 * @throws {Error} outside a repository
 */
export function getUncheckedFiles(options = {}) {
  const result = execGit(['config', '--local', '--get', UNCHECKED_FILES_KEY], options);
  if (result.exitCode === 0) return result.stdout.split('\n').filter(Boolean);
  if (result.exitCode === 1) return null;
  throw new Error(`Could not read ${UNCHECKED_FILES_KEY}: ${result.stderr.trim()}`);
}

/**
 * @param {string[]} globs
 * @param {Object} options - { cwd }
 * @throws {Error} when git can't write the setting
 */
export function setUncheckedFiles(globs, options = {}) {
  const result = execGit(['config', '--local', UNCHECKED_FILES_KEY, globs.join('\n')], options);
  if (result.exitCode !== 0) throw new Error(`Could not save ${UNCHECKED_FILES_KEY}: ${result.stderr.trim()}`);
}

/**
 * @param {string} revision
 * @param {Object} options - { cwd }
 * @returns {string|null} The commit's full hash, or null when the revision isn't a commit
 */
export function resolveCommit(revision, options = {}) {
  const result = execGit(['rev-parse', '--verify', '--quiet', '--end-of-options', `${revision}^{commit}`], options);
  return result.exitCode === 0 ? result.stdout.trim() : null;
}

/**
 * How many commits of the branch the base doesn't have.
 * @throws {Error} when git can't compare them, so a failure can't pass for "merged"
 */
export function countUnmergedCommits(base, branch, options = {}) {
  const result = execGit(['rev-list', '--count', `refs/heads/${base}..refs/heads/${branch}`], options);
  if (result.exitCode !== 0) throw new Error(`Could not compare ${branch} with ${base}: ${result.stderr.trim()}`);
  return Number(result.stdout);
}

/**
 * What a merge commit changed beyond git's own merge result: its conflict resolutions and manual edits.
 * @returns {string} Empty for a clean merge
 * @throws {Error} when git can't redo the merge
 */
export function showMergeResolution(commit, options = {}) {
  const result = execGit(['show', '--remerge-diff', '--format=', '--no-color', '--no-ext-diff', commit], options);
  if (result.exitCode !== 0) throw new Error(`Could not read the merge ${commit}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/**
 * Files that a branch changed since it left the base, relative to the repository's root.
 * @param {string} base
 * @param {string} branch
 * @param {string|null} worktree - The branch's worktree, to include uncommitted and untracked files
 * @throws {Error} when git can't compare them, so a failure can't pass for "no changes"
 */
export function listChangedFiles(base, branch, worktree, options = {}) {
  // Without rename detection, a moved file counts under both its old and its new path
  const diff = ['diff', '--name-only', '--no-renames', '--no-relative', '-z'];
  const commands = worktree
    ? [[...diff, '--merge-base', `refs/heads/${base}`], ['ls-files', '--others', '--exclude-standard', '-z']]
    : [[...diff, `refs/heads/${base}...refs/heads/${branch}`]];
  const files = commands.flatMap(args => {
    const result = execGit(args, worktree ? { ...options, cwd: worktree } : options);
    if (result.exitCode !== 0) throw new Error(`Could not list the changes of ${branch}: ${result.stderr.trim()}`);
    return result.stdout.split('\0').filter(Boolean);
  });
  return [...new Set(files)].sort();
}
