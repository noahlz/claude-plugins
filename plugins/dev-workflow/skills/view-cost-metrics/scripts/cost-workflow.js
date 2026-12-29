#!/usr/bin/env node

// Prints the cost of each worktree since its last cost commit as Markdown.
// `ext`, `extended` or `full` on stdin adds all recorded usage. SKILL.md passes the user's text through a quoted
// heredoc, because quotes in it would break a command-line argument.
// Always exits 0 and prints errors as text: SKILL.md injects the output, and a non-zero exit would
// abort the whole skill.

import fs from 'fs';

function readRequest() {
  // On a terminal, reading would wait for input
  if (process.stdin.isTTY) return '';
  try {
    return fs.readFileSync(0, 'utf-8');
  } catch {
    return '';
  }
}

function costTable(rows) {
  const count = (tokens) => tokens.toLocaleString('en-US');
  const total = rows.reduce((sum, { cost }) => sum + cost, 0);
  return [
    '| Model | Cost | In | Out | Cache writes | Cache reads |',
    '|---|--:|--:|--:|--:|--:|',
    ...rows.map(row => `| ${row.model} | $${row.cost.toFixed(2)} | ${count(row.in)} | ${count(row.out)} | ${row.cacheWrites} | ${row.cacheReads} |`),
    `| **Total** | **$${total.toFixed(2)}** | | | | |`
  ].join('\n');
}

function formatWorktree({ worktree, since, cost }) {
  const place = worktree === '.' ? 'Main checkout' : `Worktree \`${worktree}\``;
  const window = since ? `since the last cost commit (${since})` : 'no cost commit yet, all recorded usage';
  return [`**${place}: ${window}**`, cost.length > 0 ? costTable(cost) : 'No usage.'];
}

function formatReport({ sessionId, unrecorded, cumulative }, { extended }) {
  return [
    `Project: \`${sessionId}\``,
    ...unrecorded.flatMap(formatWorktree),
    ...(extended ? ['**Extended: all recorded usage of the repository**', costTable(cumulative)] : [])
  ].join('\n\n');
}

try {
  // Imported here so that a missing dependency is also printed as text
  const { computeRepoCosts } = await import('../../../lib/repo-costs.js');
  const extended = /\b(ext|extended|full)\b/i.test(readRequest());
  console.log(formatReport(await computeRepoCosts(), { extended }));
} catch (error) {
  console.log(`Could not compute costs: ${error.message}`);
}
