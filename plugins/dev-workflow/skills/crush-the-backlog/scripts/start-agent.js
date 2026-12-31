#!/usr/bin/env node

// Usage: start-agent.js --name <name> --base <branch> --brief <file> [--model <model>] [--permission-mode <mode>]
//
// Creates .claude/worktrees/<name> on a new branch <name> from the local <base>, then starts a background
// session in it with the brief and references/agent-rules.md as its prompt. Prints the worktree's path and what `claude --bg` prints.
//
// The worktree is created here because one that Claude Code creates starts from the remote's default
// branch by default, and would miss merges that aren't pushed yet.
//
// On failure: reason on stderr, exit 1. A new worktree and branch are removed again, unless they already hold work.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { listWorktrees } from '../../../lib/git-operations.js';

// Added to the prompt here, because reading a file outside its worktree can need the user's approval
const RULES_FILE = fileURLToPath(new URL('../references/agent-rules.md', import.meta.url));

function run(command, args, cwd) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd, encoding: 'utf8' });
  if (error || status !== 0) {
    throw new Error(`${command} ${args[0]} failed: ${error?.message ?? (stderr.trim() || stdout.trim())}`);
  }
  return stdout.trim();
}

function parseOptions() {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      base: { type: 'string' },
      brief: { type: 'string' },
      model: { type: 'string' },
      'permission-mode': { type: 'string' }
    }
  });
  for (const required of ['name', 'base', 'brief']) {
    if (!values[required]) throw new Error(`Missing --${required}`);
  }
  // The name becomes a folder and a branch, and must not reach outside .claude/worktrees/
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(values.name)) {
    throw new Error(`Invalid --name "${values.name}": use letters, digits, "-" and "_"`);
  }
  return values;
}

/**
 * Remove the new worktree and branch, unless something was already written there.
 *
 * `branch -d` would refuse when the main checkout's branch lacks the base's commits. Deleting the ref only
 * if it still points at `start` is just as safe.
 */
function undo({ name, worktree, start, main }, cause) {
  try {
    run('git', ['worktree', 'remove', worktree], main);
    run('git', ['update-ref', '-d', `refs/heads/${name}`, start], main);
  } catch (error) {
    cause.message += `\nCould not clean up ${worktree}: ${error.message}`;
  }
}

function startAgent({ name, base, brief, model, 'permission-mode': permissionMode }) {
  const issueBrief = readFileSync(brief, 'utf8').trim();
  if (!issueBrief) throw new Error(`The brief ${brief} is empty`);
  const prompt = `${issueBrief}\n\n${readFileSync(RULES_FILE, 'utf8').trim()}`;

  const main = listWorktrees()[0]?.path;
  if (!main) throw new Error('Not in a git repository');

  const worktree = path.join(main, '.claude', 'worktrees', name);
  run('git', ['worktree', 'add', '-b', name, worktree, `refs/heads/${base}`], main);
  const start = run('git', ['rev-parse', `refs/heads/${name}`], main);

  try {
    const started = run('claude', [
      '--bg',
      '--name', name,
      ...(model ? ['--model', model] : []),
      ...(permissionMode ? ['--permission-mode', permissionMode] : []),
      prompt
    ], worktree);
    return `Worktree: ${worktree}\n${started}`;
  } catch (error) {
    undo({ name, worktree, start, main }, error);
    throw error;
  }
}

try {
  console.log(startAgent(parseOptions()));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
