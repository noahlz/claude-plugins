// Finds and reads Claude Code transcripts.
//
// Claude Code files transcripts under `<claude dir>/projects/<session ID>/`, where the session ID is
// the project's path (e.g. "-Users-foo-bar"), not the UUID of a single conversation. The cost
// trailer's `sessionId` is this ID.
//
// Transcripts are used rather than Claude Code's OpenTelemetry metrics, because those need a collector
// running beforehand and don't include the working directory, so they can't be split by worktree.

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
  // Every non-alphanumeric character becomes a dash, not just separators: "/repo/.claude" is "-repo--claude"
  return dirPath.replace(/[^A-Za-z0-9]/g, '-');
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

/**
 * The prompt a subagent was dispatched with: the first user message of its transcript.
 * @param {string} file
 * @param {Array<string>} lines
 * @returns {string} '' for a transcript that isn't a subagent's
 */
function dispatchPrompt(file, lines) {
  if (!file.split(path.sep).includes('subagents')) return '';

  for (const line of lines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry?.type !== 'user') continue;
    const content = entry.message?.content ?? '';
    return typeof content === 'string' ? content : content.map(block => block.text ?? '').join('\n');
  }
  return '';
}

/** @returns {{ key: string, model: string, timestamp: number, cwd: string, usage: object }|null} null when the line has no usage to count */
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
  return { key: id ? `${id}:${entry.requestId}` : line, model, timestamp, cwd: entry.cwd ?? '', usage };
}

/** Whether `a` rather than its copy `b` tells when and where the message was sent. */
function isOriginal(a, b) {
  if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp;
  if (a.prompt !== b.prompt) return a.prompt < b.prompt; // '' sorts first
  return a.cwd < b.cwd;
}

/**
 * Read the usage of every message in the given sessions, each message once.
 *
 * Claude Code logs one line per content block, and copies lines into other files when a conversation
 * is resumed or a subagent starts. Of a message's lines, this keeps:
 * - the usage with the most output tokens, since earlier lines can hold a partial count
 * - the earliest timestamp, so that a message never falls on both sides of a cost commit
 * - the working directory and dispatch prompt at that time. Between equal times, a copy outside a
 *   subagent's transcript wins, since that is where the message was sent. The choice must not depend on
 *   the order of the files, or the message could change worktree between cost commits
 *
 * @param {Array<string>} sessionIds
 * @returns {Array<{ model: string, timestamp: number, cwd: string, prompt: string, usage: object }>}
 *   usage as Claude Code logs it. cwd is '' when the line has none. prompt is what the subagent that sent
 *   the message was dispatched with, or '' outside subagents.
 */
export function readMessages(sessionIds) {
  const messages = new Map();

  for (const file of sessionIds.flatMap(listTranscripts)) {
    const lines = fs.readFileSync(file, 'utf-8').split('\n');
    const prompt = dispatchPrompt(file, lines);
    for (const line of lines) {
      const parsed = parseUsageLine(line);
      if (!parsed) continue;

      const { key, ...rest } = parsed;
      const message = { ...rest, prompt };
      const seen = messages.get(key);
      if (!seen) {
        messages.set(key, message);
        continue;
      }
      if (isOriginal(message, seen)) {
        seen.timestamp = message.timestamp;
        seen.cwd = message.cwd;
        seen.prompt = message.prompt;
      }
      if (message.usage.output_tokens > seen.usage.output_tokens) seen.usage = message.usage;
    }
  }

  return [...messages.values()];
}
