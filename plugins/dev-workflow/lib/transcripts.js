// Finds and reads Claude Code transcripts.
//
// Claude Code files transcripts under `<claude dir>/projects/<session ID>/`, where the session ID is
// the project's path (e.g. "-Users-foo-bar"), not the UUID of a single conversation. The cost
// trailer's `sessionId` is this ID.

import fs from 'fs';
import path from 'path';
import os from 'os';

/** Existing `projects` directories. CLAUDE_CONFIG_DIR may hold several comma-separated paths. */
function projectsDirs() {
  const configured = (process.env.CLAUDE_CONFIG_DIR ?? '').split(',').map(dir => dir.trim()).filter(Boolean);
  const claudeDirs = configured.length > 0 ? configured : [path.join(os.homedir(), '.claude')];
  return claudeDirs.map(dir => path.join(dir, 'projects')).filter(dir => fs.existsSync(dir));
}

/**
 * List sessions recorded in this repository's `.claude/worktrees/`, whose directories may be gone:
 * transcripts outlive the worktree they were recorded in.
 *
 * @param {string} repoSessionId - The main checkout's session ID
 * @returns {Array<string>}
 */
export function listClaudeWorktreeSessions(repoSessionId) {
  return projectsDirs()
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
 * Transcript files of a session, including subagents' (`<uuid>/subagents/agent-*.jsonl`).
 * @param {string} sessionId
 * @returns {Array<string>}
 */
function listTranscripts(sessionId) {
  return projectsDirs()
    .map(dir => path.join(dir, sessionId))
    .filter(dir => fs.existsSync(dir))
    .flatMap(dir => fs.readdirSync(dir, { recursive: true })
      .filter(name => name.endsWith('.jsonl'))
      .map(name => path.join(dir, name)));
}

/** @returns {{ key: string, model: string, timestamp: number, usage: object }|null} null when the line has no usage to count */
function parseUsageLine(line) {
  // Most lines carry no usage, and parsing them is slow
  if (!line.includes('"usage"')) return null;

  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    return null;
  }

  const { id, model = 'unknown', usage } = entry?.message ?? {};
  const timestamp = Date.parse(entry?.timestamp);
  if (model === '<synthetic>' || Number.isNaN(timestamp)) return null;
  if (typeof usage?.input_tokens !== 'number' || typeof usage.output_tokens !== 'number') return null;

  // Without an ID, only an identical line counts as a copy
  return { key: id ? `${id}:${entry.requestId}` : line, model, timestamp, usage };
}

/**
 * Read the usage of every message in the given sessions, each message once.
 *
 * Claude Code logs one line per content block, and copies lines into other files when a conversation
 * is resumed or a subagent starts. Of a message's lines, this keeps:
 * - the usage with the most output tokens, since earlier lines can hold a partial count
 * - the earliest timestamp, so that a message never falls on both sides of a cost commit
 *
 * @param {Array<string>} sessionIds
 * @returns {Array<{ model: string, timestamp: number, usage: object }>} usage as Claude Code logs it
 */
export function readMessages(sessionIds) {
  const messages = new Map();

  for (const file of sessionIds.flatMap(listTranscripts)) {
    for (const line of fs.readFileSync(file, 'utf-8').split('\n')) {
      const parsed = parseUsageLine(line);
      if (!parsed) continue;

      const { key, ...message } = parsed;
      const seen = messages.get(key);
      if (!seen) {
        messages.set(key, message);
        continue;
      }
      seen.timestamp = Math.min(seen.timestamp, message.timestamp);
      if (message.usage.output_tokens > seen.usage.output_tokens) seen.usage = message.usage;
    }
  }

  return [...messages.values()];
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
