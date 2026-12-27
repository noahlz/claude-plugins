#!/usr/bin/env node

// Prints the repository's costs as Markdown: since the last cost commit, and in total.
// Always exits 0 and prints errors as text: SKILL.md injects the output, and a non-zero exit would
// abort the whole skill.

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

function formatReport({ sessionId, since, incremental, cumulative }, cleanupPeriodDays) {
  const sinceLastCommit = !since
    ? 'No cost commit yet.'
    : incremental.length > 0 ? costTable(incremental) : 'No usage.';
  return [
    `Project: \`${sessionId}\``,
    `**Since the last cost commit${since ? ` (${since})` : ''}**`,
    sinceLastCommit,
    `**All recorded usage (last ${cleanupPeriodDays} days)**`,
    costTable(cumulative)
  ].join('\n\n');
}

try {
  // Imported here so that a missing dependency is also printed as text
  const { computeRepoCosts } = await import('../../../lib/repo-costs.js');
  const { getCleanupPeriodDays } = await import('../../../lib/transcripts.js');
  console.log(formatReport(await computeRepoCosts(), getCleanupPeriodDays()));
} catch (error) {
  console.log(`Could not compute costs: ${error.message}`);
}
