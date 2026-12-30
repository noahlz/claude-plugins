// Cost of each worktree of a repository since its last cost commit.
//
// Claude Code files a transcript under the directory a session runs in, and moves it when the session
// enters or leaves a worktree. The transcript's location therefore doesn't tell which worktree a
// message belongs to. Instead all transcripts of the repository are read together, and each message
// goes to the worktree that contains its working directory (`cwd`). The `gitBranch` next to it is
// often out of date.
//
// A subagent dispatched from the main checkout to work in a worktree often keeps the main checkout as its
// `cwd` and reaches the worktree by path. Its messages go to the worktree its dispatch prompt names.
//
// Each worktree has its own starting point, so parallel worktrees don't record each other's usage.
// To count everything exactly once, a message must always go to the same worktree, even after that
// worktree is removed.
//
// A worktree's folder name doesn't identify one piece of work. When a session is archived, Claude Desktop
// can give its clean folder to a later session, on a new branch but under the old name. Trailers therefore
// also name the branch. It is only a label: usage is matched by folder, because the transcripts'
// `gitBranch` is unreliable. Usage from after a session's last cost commit gets the next branch's label if
// the folder is reused before that usage is recorded.

import os from 'os';
import path from 'path';
import { computeCosts } from './cost-computation.js';
import { getRepoRoot, listCostTrailers, listWorktrees } from './git-operations.js';
import { loadPrices } from './pricing.js';
import { listClaudeWorktreeSessions, pwdToSessionId, readMessages } from './transcripts.js';

/** Name of the main checkout. Other worktrees are named by their path relative to it. */
const MAIN_CHECKOUT = '.';

/**
 * A repository's worktrees and the session IDs that hold its usage.
 *
 * Existing worktrees come from git. Sessions of removed ones are found by name, which works only for
 * worktrees under `.claude/worktrees/`: any other path could belong to an unrelated repository.
 *
 * @param {object} options - { cwd }
 * @returns {{ main: string, current: string, worktrees: Array<{ name: string, branch: string|null, exists: boolean }>,
 *   sessionId: string, sessionIds: string[] }}
 *   main is the main checkout's path and current the name of the worktree containing cwd. sessionId is
 *   the main checkout's, even inside a worktree, and comes first in sessionIds.
 */
export function resolveRepo({ cwd = process.cwd() } = {}) {
  const listed = listWorktrees({ cwd });
  const root = getRepoRoot({ cwd }) ?? path.resolve(cwd);
  // In a submodule, git lists the main worktree as its git directory, so the root is not in the list
  const main = listed.some(worktree => worktree.path === root) ? listed[0].path : root;
  const sessionId = pwdToSessionId(main);
  const nameOf = (dir) => path.relative(main, dir) || MAIN_CHECKOUT;

  return {
    main,
    current: nameOf(root),
    worktrees: listed.map(({ path: dir, ...rest }) => ({ name: nameOf(dir), ...rest })),
    sessionId,
    sessionIds: [...new Set([
      sessionId,
      ...listed.map(worktree => pwdToSessionId(worktree.path)),
      ...listClaudeWorktreeSessions(sessionId)
    ])]
  };
}

/**
 * Build a function that names the worktree a directory belongs to.
 *
 * The innermost known worktree wins. A removed one is recognized by its `.claude/worktrees/<name>` path.
 * Everything else, including directories outside the repository, belongs to the main checkout.
 *
 * @param {string} main - The main checkout's path
 * @param {Array<string>} names - Known worktrees, including removed ones that have cost commits
 * @returns {(dir: string) => string}
 */
function worktreeMatcher(main, names) {
  const known = [...new Set(names)]
    .filter(name => name !== MAIN_CHECKOUT)
    .map(name => ({ name, dir: path.resolve(main, name) }))
    .sort((a, b) => b.dir.length - a.dir.length);
  const claudeWorktrees = path.join(main, '.claude', 'worktrees') + path.sep;

  return (dir) => {
    const match = known.find(worktree => dir === worktree.dir || dir.startsWith(worktree.dir + path.sep));
    if (match) return match.name;
    if (!dir.startsWith(claudeWorktrees)) return MAIN_CHECKOUT;
    const [name] = dir.slice(claudeWorktrees.length).split(path.sep);
    return name ? path.join('.claude', 'worktrees', name) : MAIN_CHECKOUT;
  };
}

/**
 * Name the worktree a message belongs to.
 *
 * The prompt counts only when it names exactly one worktree. With several, such as a comparison, there
 * is no telling them apart. It is fixed when the subagent starts, unlike the files the subagent opens,
 * so its messages can't change worktree between cost commits.
 *
 * @param {{ cwd: string, prompt: string }} message - From readMessages
 * @param {string} main - The main checkout's path
 * @param {(dir: string) => string} worktreeOf - From worktreeMatcher
 * @returns {string}
 */
function messageWorktree({ cwd, prompt }, main, worktreeOf) {
  const name = worktreeOf(cwd);
  if (name !== MAIN_CHECKOUT || !prompt) return name;

  // Shortened to `./` first, because the main checkout's path may contain spaces
  const text = prompt.replaceAll('~/', `${os.homedir()}/`).replaceAll(`${main}/`, './');
  // Paths starting with `/`, `./` or `.claude/worktrees/`, and not in the middle of another path
  const paths = text.match(/(?<![\w./-])(?:\.?\/|\.claude\/worktrees\/)[\w.+@/-]+/g) ?? [];
  const named = new Set(paths
    .map(match => worktreeOf(path.resolve(main, match.replace(/[./]+$/, '')))) // the end of a sentence
    .filter(candidate => candidate !== MAIN_CHECKOUT));
  return named.size === 1 ? [...named][0] : MAIN_CHECKOUT;
}

/** The trailer that records the worktree's usage up to the latest time, or null. */
function latestTrailer(trailers, name) {
  return trailers
    .filter(({ worktree }) => worktree === null || worktree === name)
    // Compared as instants because the dates carry different timezone offsets, and not by position
    // in the log because a rebase puts older commits on top
    .reduce((latest, trailer) => (!latest || Date.parse(trailer.date) > Date.parse(latest.date) ? trailer : latest), null);
}

/**
 * Time of the latest message, or null without messages.
 *
 * Used as a trailer's `until` instead of the current time, so that a message which reaches the transcripts
 * only after they were read is still counted by the next cost commit.
 */
function latestTimestamp(messages) {
  if (messages.length === 0) return null;
  return new Date(messages.reduce((latest, { timestamp }) => Math.max(latest, timestamp), -Infinity)).toISOString();
}

/**
 * Compute what each worktree cost since its last cost commit, and the repository in total.
 *
 * @param {object} options - { cwd, mergedBranch, deps } mergedBranch is the branch being merged, if any
 * @returns {Promise<{ sessionId: string, unrecorded: Array<{ worktree: string, branch: string|null,
 *   since: string|null, until: string|null, cost: Array, next: boolean }>, cumulative: Array }>}
 *   `cost` and `cumulative` are rows from computeCosts. `since` is null when no cost commit covers the
 *   worktree, and `cost` is then all its usage. `until` is the time of the worktree's latest message.
 *   `branch` is the one checked out in the worktree. If it is removed or detached, `branch` is the one in its
 *   latest trailer, whose work the leftover usage most likely belongs to, or null.
 *   `next` marks what a cost commit in cwd records: the current worktree, the merged branch's, the main
 *   checkout and removed ones. The last two are recorded by any cost commit, because there may never be one
 *   in the main checkout: fast-forward merges don't make a commit.
 *   The current worktree comes first and is always listed. Others are listed only if they have usage.
 * @throws {Error} when costs can't be computed or there is no usage at all
 */
export async function computeRepoCosts({ cwd = process.cwd(), mergedBranch, deps = {} } = {}) {
  const ops = { listCostTrailers, readMessages, loadPrices, ...deps };
  const { main, current, worktrees, sessionId, sessionIds } = resolveRepo({ cwd });

  const trailers = ops.listCostTrailers(sessionId, { cwd });
  const messages = ops.readMessages(sessionIds);
  if (messages.length > 0) await ops.loadPrices(messages.map(({ model }) => model));

  const cumulative = computeCosts(messages, null);
  if (cumulative.length === 0) throw new Error(`No valid usage found for ${sessionId}`);

  const worktreeOf = worktreeMatcher(main, [
    ...worktrees.map(({ name }) => name),
    ...trailers.map(({ worktree }) => worktree).filter(name => name !== null)
  ]);
  const byWorktree = Map.groupBy(messages, message => messageWorktree(message, main, worktreeOf));

  const checkedOut = new Map(worktrees.map(({ name, branch }) => [name, branch]));
  const existing = new Set(worktrees.filter(({ exists }) => exists).map(({ name }) => name));
  const merged = mergedBranch && worktrees.find(({ branch }) => branch === mergedBranch)?.name;
  const isNext = (name) => name === current || name === merged || name === MAIN_CHECKOUT || !existing.has(name);

  const unrecorded = [...new Set([current, ...[...byWorktree.keys()].sort()])]
    .map(name => {
      const last = latestTrailer(trailers, name);
      const since = last?.date ?? null;
      const own = byWorktree.get(name) ?? [];
      return {
        worktree: name,
        branch: checkedOut.get(name) ?? last?.branch ?? null,
        since,
        until: latestTimestamp(own),
        cost: computeCosts(own, since),
        next: isNext(name)
      };
    })
    .filter(({ worktree, cost }) => worktree === current || cost.length > 0);

  return { sessionId, unrecorded, cumulative };
}

/**
 * Format the cost trailers of the next cost commit, one line per worktree, without a trailing newline.
 * A trailer covers usage since the worktree's last cost commit. Without one, it covers all the worktree's
 * usage and has no `since`. The next trailer starts at `until`.
 * @param {object} repoCosts - From computeRepoCosts
 * @returns {string}
 * @throws {Error} when there is no usage to record
 */
export function formatCostTrailers({ sessionId, unrecorded }) {
  const recorded = unrecorded.filter(({ next, cost }) => next && cost.length > 0);
  if (recorded.length === 0) {
    const [{ worktree, since }] = unrecorded;
    const place = worktree === MAIN_CHECKOUT ? 'the main checkout' : `worktree ${worktree}`;
    throw new Error(`No valid usage found for ${sessionId} in ${place}${since ? ` since ${since}` : ''}`);
  }

  return recorded
    // JSON.stringify leaves out undefined values
    .map(({ worktree, branch, since, until, cost }) => JSON.stringify({
      cost, since: since ?? undefined, until, worktree, branch: branch ?? undefined, sessionId
    }))
    .map(json => `Claude-Cost-Metrics: ${json}`)
    .join('\n');
}
