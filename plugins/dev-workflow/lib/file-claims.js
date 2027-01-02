// Which issue of a crush-the-backlog run owns which files.
//
// A claim is a file or folder, saved with the agent or the queued issue that holds it. The most specific claim decides
// who owns a file, so one issue can own a folder and another a single file in it.
//
// Issues can share a path if each claim names the part it covers, saved in the holder's `parts` by path. A claim without
// a part covers the whole path. Scripts can't check who changed which part.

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

const describeHolder = ({ issue, issues = [issue] }) => issues.map(number => `#${number}`).join(', ');

const describeClaim = (holder, claim) => {
  const part = holder.parts?.[claim];
  return `${describeHolder(holder)}${part ? ` (${part})` : ''}`;
};

/** Add a claim, or replace the holder's earlier claim on the same path. */
export function saveClaim(holder, file, part) {
  holder.files = [...new Set([...(holder.files ?? []), file])];
  if (part) holder.parts = { ...holder.parts, [file]: part };
  else delete holder.parts?.[file];
}

export function removeClaim(holder, file) {
  holder.files = holder.files.filter(claim => claim !== file);
  delete holder.parts?.[file];
}

/** Give the agent the claims of a queued issue. It covers both parts of a path that both hold. */
export function takeClaims(agent, { files = [], parts = {} }) {
  for (const file of files) {
    const held = agent.files.includes(file);
    const ownPart = agent.parts?.[file];
    const bothParts = ownPart && parts[file] && `${ownPart}, ${parts[file]}`;
    saveClaim(agent, file, held ? bothParts : parts[file]);
  }
}

/**
 * Claims of others that touch these files.
 * @param {string} [part] - The part of the files that is claimed, or nothing for all of them
 * @returns {{ conflicts: string[], shared: string[], overlaps: string[] }} conflicts and shared are for the same path,
 *   shared if both claims name a part. overlaps are for a folder and something in it.
 */
export function compareClaims(state, holder, files, part) {
  const conflicts = [];
  const shared = [];
  const overlaps = [];
  for (const other of listHolders(state)) {
    if (other === holder) continue;
    for (const claim of other.files ?? []) {
      for (const file of files) {
        if (claim === file && part && other.parts?.[claim]) shared.push(`${file} is shared with ${describeClaim(other, claim)}`);
        else if (claim === file) conflicts.push(`${file} is owned by ${describeClaim(other, claim)}`);
        else if (contains(claim, file)) overlaps.push(`${file} is an exception to ${claim} of ${describeHolder(other)}`);
        else if (contains(file, claim)) overlaps.push(`${claim} of ${describeHolder(other)} is an exception to ${file}`);
      }
    }
  }
  return { conflicts, shared, overlaps };
}

/**
 * @param {Object[]} holders - From listHolders, which reads git, so call that once for many files
 * @returns {{ holder: Object, description: string, part: string|undefined }[]} The holders of the most specific claim on
 *   the file. Several if they share it or the user accepted a conflict.
 */
export function findOwners(holders, file) {
  const claims = holders.flatMap(holder =>
    (holder.files ?? []).filter(claim => contains(claim, file)).map(claim => ({ holder, claim })));
  const best = Math.max(...claims.map(({ claim }) => specificity(claim)));
  return claims.filter(({ claim }) => specificity(claim) === best).map(({ holder, claim }) => ({
    holder,
    description: describeClaim(holder, claim),
    part: holder.parts?.[claim]
  }));
}
