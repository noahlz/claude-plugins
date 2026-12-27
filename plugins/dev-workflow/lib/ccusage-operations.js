import fs from 'fs';
import path from 'path';
import os from 'os';

/**
 * ccusage-operations.js
 * Abstraction layer for all ccusage operations
 *
 * ARCHITECTURE NOTES:
 * ==================
 * This module wraps the ccusage library with a stable API for dev-workflow skills.
 *
 * TERMINOLOGY NOTE:
 * ==================
 * ccusage calls a project directory a "session" (keyed by filesystem path, e.g. "-Users-foo-bar").
 * Claude Code calls the same thing a "project" (stored in ~/.claude/projects/).
 * The cost trailer's `sessionId` is therefore a project path identifier (ccusage terminology),
 * NOT a Claude Code session UUID (which identifies an individual conversation).
 */

/**
 * Load block data for a session from ccusage
 * Direct wrapper around ccusage/data-loader.loadSessionBlockData()
 *
 * Internally, ccusage globs **\/*.jsonl recursively under the session directory, which includes
 * both top-level conversation files and nested subagent files (<uuid>/subagents/agent-*.jsonl).
 * Duplicate entries (same API call echoed in parent and subagent files) are deduplicated by
 * messageId:requestId hash before being returned. No extra filtering is needed here.
 *
 * @param {string} sessionId - Session ID (project path)
 * @returns {Promise<Array>} Array of block data entries with timestamps
 */
/* node:coverage disable */
export async function loadBlockData(sessionId) {
  const { loadSessionBlockData } = await import('ccusage/data-loader');
  return await loadSessionBlockData({ project: sessionId });
}
/* node:coverage enable */

/**
 * List sessions recorded in this repository's `.claude/worktrees/`, whose directories may be gone:
 * transcripts outlive the worktree they were recorded in.
 *
 * @param {string} repoSessionId - The main checkout's session ID
 * @returns {Array<string>}
 */
export function listClaudeWorktreeSessions(repoSessionId) {
  // CLAUDE_CONFIG_DIR may hold several comma-separated paths, as in ccusage
  const claudeDirs = process.env.CLAUDE_CONFIG_DIR?.split(',').map(dir => dir.trim()).filter(Boolean)
    ?? [path.join(os.homedir(), '.claude')];

  return claudeDirs
    .map(dir => path.join(dir, 'projects'))
    .filter(dir => fs.existsSync(dir))
    .flatMap(dir => fs.readdirSync(dir))
    .filter(name => name.startsWith(`${repoSessionId}--claude-worktrees-`));
}

/**
 * Convert a directory path to session ID format
 * Example: /Users/foo/bar -> -Users-foo-bar
 *
 * Each git worktree has its own path, so its own session ID
 * (e.g. -Users-foo-project--claude-worktrees-feature-x). repo-costs.js pools them.
 *
 * @param {string} dirPath - Directory path
 * @returns {string} - Session ID
 */
export function pwdToSessionId(dirPath) {
  // Claude Code encodes a project path by replacing every non-alphanumeric character with a
  // dash, not just separators: "/repo/.claude/worktrees/x" becomes "-repo--claude-worktrees-x".
  // Dropping the dot would miss every worktree living under a dot-directory.
  const encode = (segment) => segment.replace(/[^A-Za-z0-9]/g, '-');

  // Windows: C:\Users\foo -> C--Users-foo (drive letter; no leading dash)
  if (/^[A-Za-z]:/.test(dirPath)) {
    return encode(dirPath);
  }
  // Unix: /Users/foo -> -Users-foo
  return `-${encode(dirPath.replace(/^\//, ''))}`;
}

/**
 * Check if a cost entry has any non-zero usage
 * @param {object} cost - Cost object
 * @returns {boolean}
 */
function hasUsage(cost) {
  return (typeof cost.in === 'number' && cost.in > 0)
    || (typeof cost.out === 'number' && cost.out > 0)
    || (typeof cost.cost === 'number' && cost.cost > 0);
}

/**
 * Filter out cost entries with zero usage (no tokens and no cost)
 * @param {Array} costsArray - Array of cost objects
 * @returns {Object} - { filtered, removed }
 */
export function filterZeroUsageCosts(costsArray) {
  if (!Array.isArray(costsArray)) {
    return { filtered: [], removed: [] };
  }

  const filtered = [];
  const removed = [];

  for (const cost of costsArray) {
    if (hasUsage(cost)) {
      filtered.push(cost);
    } else {
      removed.push(cost);
    }
  }

  return { filtered, removed };
}

/**
 * Get the cleanup period in days from Claude settings.
 * Reads cleanupPeriodDays from ~/.claude/settings.json, with project-level
 * .claude/settings.json taking precedence. Defaults to 30 if unset or unparseable.
 * @returns {number} - Cleanup period in days
 */
export function getCleanupPeriodDays() {
  const DEFAULT_DAYS = 30;

  const settingsFiles = [
    path.join(os.homedir(), '.claude', 'settings.json'),
    path.join('.claude', 'settings.json')
  ];

  let result = DEFAULT_DAYS;

  for (const filePath of settingsFiles) {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      const value = parsed.cleanupPeriodDays;
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        result = value;
      }
    } catch {
      // File missing or unparseable — skip
    }
  }

  return result;
}

/**
 * Validate that cost metrics are real and complete
 * Rejects empty arrays, all-zero costs, missing fields, or invalid data
 * @param {Array} costsArray - Array of cost objects to validate
 * @returns {boolean} - true if metrics are valid, false otherwise
 */
export function validateCostMetrics(costsArray) {
  // Must be non-empty array
  if (!Array.isArray(costsArray) || costsArray.length === 0) {
    return false;
  }

  // Check each cost object
  for (const cost of costsArray) {
    // Must have required fields
    if (!cost.model || typeof cost.cost !== 'number') {
      return false;
    }

    // Must have at least one token or cost value
    if (!hasUsage(cost)) {
      return false;
    }
  }

  return true;
}
