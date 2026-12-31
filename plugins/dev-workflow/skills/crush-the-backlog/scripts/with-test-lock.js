#!/usr/bin/env node

// Usage: with-test-lock.js [--wait <minutes>] -- <command> [args ...]
//
// Runs the command while no other session of the repository runs one through this script. All worktrees share
// the lock. Waits up to 15 minutes for it by default.
//
// Exits with the command's exit code, or 75 if it gave up waiting and never ran the command. Other failures
// of the script itself: reason on stderr, exit 1.
//
// The lock is a folder that holds one file, named after its owner's process. This makes both steps atomic:
// - Taking it renames a prepared folder onto it, which fails if the lock holds a file.
// - Clearing the lock of a dead process deletes that process's file by name, so it can't delete the file of a
//   session that took the lock in the meantime.

import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';

const GAVE_UP = 75;
const POLL_MS = 250;
const OWNER = `${process.pid}-${randomUUID()}`;

function parseOptions() {
  const { values, positionals } = parseArgs({
    options: { wait: { type: 'string', default: '15' } },
    allowPositionals: true
  });
  const minutes = Number(values.wait);
  if (!values.wait.trim() || !Number.isFinite(minutes) || minutes < 0) {
    throw new Error(`Invalid --wait "${values.wait}": use a number of minutes`);
  }
  if (positionals.length === 0) throw new Error('Missing command after "--"');
  return { minutes, command: positionals };
}

function lockPath() {
  const { status, stdout } = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    encoding: 'utf8'
  });
  if (status !== 0) throw new Error('Not in a git repository');
  return path.join(stdout.trim(), 'crush-the-backlog-tests.lock');
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}

function listOwners(lock) {
  try {
    return readdirSync(lock);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/** Take the lock and return null, or return the process ID of the session that has it. */
function tryLock(lock) {
  for (const owner of listOwners(lock)) {
    const pid = parseInt(owner, 10);
    if (isRunning(pid)) return pid;
    rmSync(path.join(lock, owner), { force: true });
  }

  const prepared = mkdtempSync(`${lock}.`);
  try {
    writeFileSync(path.join(prepared, OWNER), '');
    renameSync(prepared, lock);
    return null;
  } catch (error) {
    rmSync(prepared, { recursive: true, force: true });
    if (error.code === 'ENOTEMPTY' || error.code === 'EEXIST') return tryLock(lock);
    throw error;
  }
}

function unlock(lock) {
  rmSync(path.join(lock, OWNER), { force: true });
  try {
    rmdirSync(lock);
  } catch {
    // Another session already took the lock or removed the folder
  }
}

/** Wait for the lock. Returns whether it was taken in time. */
async function waitForLock(lock, minutes) {
  const deadline = Date.now() + minutes * 60_000;
  let announced = false;
  for (;;) {
    const pid = tryLock(lock);
    if (pid === null) return true;
    if (Date.now() >= deadline) {
      console.error(`Gave up after ${minutes} minutes: process ${pid} still has the test lock. The command did not run.`);
      return false;
    }
    if (!announced) console.error(`Waiting for the test lock, held by process ${pid}`);
    announced = true;
    await sleep(Math.min(POLL_MS, deadline - Date.now()));
  }
}

function runCommand([command, ...args]) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit' });
    // Outlive the command, so that the lock is held until it has really stopped
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
    child.on('error', reject);
    child.on('close', (code, signal) => resolve(code ?? 128 + constants.signals[signal]));
  });
}

try {
  const { minutes, command } = parseOptions();
  const lock = lockPath();
  if (await waitForLock(lock, minutes)) {
    try {
      process.exitCode = await runCommand(command);
    } finally {
      unlock(lock);
    }
  } else {
    process.exitCode = GAVE_UP;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
