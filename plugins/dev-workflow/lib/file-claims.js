// Which issue of a crush-the-backlog run owns which files.
//
// A claim is a file or folder, saved with the agent or the queued issue that holds it. The most specific claim decides
// who owns a file, so one issue can own a folder and another a single file in it.

import path from 'node:path';
import { isMerged } from './run-state.js';

const ROOT = '.';

/** @returns {string} The path as git prints it, without a trailing slash. "." is the whole repository. */
export function normalizeClaim(file) {
  const normalized = path.posix.normalize(file).replace(/(?<=.)\/$/, '');
  if (path.isAbsolute(normalized) || normalized.split('/')[0] === '..') {
    throw new Error(`Invalid path "${file}": use a path relative to the repository's root`);
  }
  // It would be taken literally and match nothing
  if (normalized.includes('*')) throw new Error(`Invalid path "${file}": name a file or folder, not a pattern`);
  return normalized;
}

const contains = (claim, file) => claim === ROOT || claim === file || file.startsWith(`${claim}/`);
const specificity = claim => (claim === ROOT ? 0 : claim.length);

/** Agents and queued issues whose claims count. Files of a merged branch are free again. */
export function listHolders({ base, agents, queue }) {
  return [...agents.filter(agent => !isMerged(agent, base)), ...queue];
}

/** The agent or queue entry that holds the claims of an issue. */
export function findHolder(state, issue) {
  const holder = listHolders(state).find(held => held.issue === issue || held.issues?.includes(issue));
  if (!holder) throw new Error(`#${issue} is neither queued nor in progress`);
  return holder;
}

export const describeHolder = ({ issue, issues = [issue] }) => issues.map(number => `#${number}`).join(', ');

/**
 * Claims of others that touch these files.
 * @returns {{ conflicts: string[], overlaps: string[] }} conflicts are for the same path, overlaps for a folder and
 *   something in it
 */
export function compareClaims(state, holder, files) {
  const conflicts = [];
  const overlaps = [];
  for (const other of listHolders(state)) {
    if (other === holder) continue;
    for (const claim of other.files ?? []) {
      for (const file of files) {
        if (claim === file) conflicts.push(`${file} is owned by ${describeHolder(other)}`);
        else if (contains(claim, file)) overlaps.push(`${file} is an exception to ${claim} of ${describeHolder(other)}`);
        else if (contains(file, claim)) overlaps.push(`${claim} of ${describeHolder(other)} is an exception to ${file}`);
      }
    }
  }
  return { conflicts, overlaps };
}

/**
 * @param {Object[]} holders - From listHolders, which reads git, so call that once for many files
 * @returns {Object[]} The holders of the most specific claim on the file. Several if the user accepted a conflict.
 */
export function findOwners(holders, file) {
  const claims = holders.flatMap(holder =>
    (holder.files ?? []).filter(claim => contains(claim, file)).map(claim => ({ holder, claim })));
  const best = Math.max(...claims.map(({ claim }) => specificity(claim)));
  return claims.filter(({ claim }) => specificity(claim) === best).map(({ holder }) => holder);
}
