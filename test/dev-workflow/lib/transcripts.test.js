import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { setupTestEnv, teardownTestEnv } from '../../lib/helpers.js';

import {
  pwdToSessionId,
  getCleanupPeriodDays,
  listClaudeWorktreeSessions,
  readMessages
} from '../../../plugins/dev-workflow/lib/transcripts.js';

describe('lib: transcripts.js', () => {
  describe('pwdToSessionId', () => {
    it('converts absolute path to session ID format', () => {
      const result = pwdToSessionId('/Users/noahlz/projects/claude-plugins');
      assert.equal(result, '-Users-noahlz-projects-claude-plugins');
    });

    it('converts path without leading slash', () => {
      const result = pwdToSessionId('Users/noahlz/projects/test');
      assert.equal(result, '-Users-noahlz-projects-test');
    });

    it('handles paths with trailing slash', () => {
      const result = pwdToSessionId('/Users/noahlz/projects/test/');
      assert.equal(result, '-Users-noahlz-projects-test-');
    });

    it('handles single-level paths', () => {
      const result = pwdToSessionId('/home');
      assert.equal(result, '-home');
    });

    it('handles root path', () => {
      const result = pwdToSessionId('/');
      assert.equal(result, '-');
    });

    it('replaces all forward slashes with dashes', () => {
      const result = pwdToSessionId('/a/b/c/d/e');
      assert.equal(result, '-a-b-c-d-e');
      assert.equal((result.match(/-/g) || []).length, 5);
    });

    it('converts a Windows drive path (backslashes) without a leading dash', () => {
      const result = pwdToSessionId('C:\\Users\\foo\\bar');
      assert.equal(result, 'C--Users-foo-bar');
    });

    it('converts a Windows drive path with forward slashes', () => {
      const result = pwdToSessionId('C:/Users/foo');
      assert.equal(result, 'C--Users-foo');
    });
  });

  describe('getCleanupPeriodDays', () => {
    let testEnv;
    let origHome;
    let origCwd;

    beforeEach(() => {
      testEnv = setupTestEnv();
      origHome = process.env.HOME;
      origCwd = process.cwd();
    });

    afterEach(() => {
      process.env.HOME = origHome;
      process.chdir(origCwd);
      teardownTestEnv(testEnv);
    });

    it('returns default 30 when no settings files exist', () => {
      process.env.HOME = testEnv.tmpDir;
      process.chdir(testEnv.tmpDir);
      assert.equal(getCleanupPeriodDays(), 30);
    });

    it('reads cleanupPeriodDays from global settings file', () => {
      const globalClaudeDir = join(testEnv.tmpDir, '.claude');
      mkdirSync(globalClaudeDir, { recursive: true });
      writeFileSync(join(globalClaudeDir, 'settings.json'), JSON.stringify({ cleanupPeriodDays: 60 }));
      process.env.HOME = testEnv.tmpDir;
      process.chdir(testEnv.tmpDir);
      assert.equal(getCleanupPeriodDays(), 60);
    });

    it('project settings override global settings', () => {
      // Global settings: 60 days
      const globalClaudeDir = join(testEnv.tmpDir, '.claude');
      mkdirSync(globalClaudeDir, { recursive: true });
      writeFileSync(join(globalClaudeDir, 'settings.json'), JSON.stringify({ cleanupPeriodDays: 60 }));
      process.env.HOME = testEnv.tmpDir;

      // Project settings: 14 days (already has .claude dir from setupTestEnv)
      writeFileSync(join(testEnv.tmpDir, '.claude', 'settings.json'), JSON.stringify({ cleanupPeriodDays: 14 }));
      process.chdir(testEnv.tmpDir);

      assert.equal(getCleanupPeriodDays(), 14);
    });

    it('ignores non-positive values (returns default 30)', () => {
      const globalClaudeDir = join(testEnv.tmpDir, '.claude');
      mkdirSync(globalClaudeDir, { recursive: true });
      writeFileSync(join(globalClaudeDir, 'settings.json'), JSON.stringify({ cleanupPeriodDays: -5 }));
      process.env.HOME = testEnv.tmpDir;
      process.chdir(testEnv.tmpDir);
      assert.equal(getCleanupPeriodDays(), 30);
    });

    it('ignores non-numeric values (returns default 30)', () => {
      const globalClaudeDir = join(testEnv.tmpDir, '.claude');
      mkdirSync(globalClaudeDir, { recursive: true });
      writeFileSync(join(globalClaudeDir, 'settings.json'), JSON.stringify({ cleanupPeriodDays: 'thirty' }));
      process.env.HOME = testEnv.tmpDir;
      process.chdir(testEnv.tmpDir);
      assert.equal(getCleanupPeriodDays(), 30);
    });

    it('ignores malformed JSON files (returns default 30)', () => {
      const globalClaudeDir = join(testEnv.tmpDir, '.claude');
      mkdirSync(globalClaudeDir, { recursive: true });
      writeFileSync(join(globalClaudeDir, 'settings.json'), '{ not valid json }');
      process.env.HOME = testEnv.tmpDir;
      process.chdir(testEnv.tmpDir);
      assert.equal(getCleanupPeriodDays(), 30);
    });
  });
});

describe('lib: transcripts.js sessions', () => {
  let projectsDir;
  let originalHome;
  let originalConfigDir;

  beforeEach(() => {
    originalHome = process.env.HOME;
    originalConfigDir = process.env.CLAUDE_CONFIG_DIR;
    delete process.env.CLAUDE_CONFIG_DIR;
    const tmpHome = mkdtempSync(join(tmpdir(), 'transcripts-home-'));
    process.env.HOME = tmpHome;
    projectsDir = join(tmpHome, '.claude', 'projects');
    mkdirSync(projectsDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(process.env.HOME, { recursive: true, force: true });
    process.env.HOME = originalHome;
    if (originalConfigDir !== undefined) process.env.CLAUDE_CONFIG_DIR = originalConfigDir;
  });

  describe('pwdToSessionId', () => {
    it('encodes a dot-directory the way Claude Code does', () => {
      const result = pwdToSessionId('/Users/me/proj/.claude/worktrees/feat-x');
      assert.equal(result, '-Users-me-proj--claude-worktrees-feat-x');
    });
  });

  describe('listClaudeWorktreeSessions', () => {
    it('lists only this repository\'s sessions under .claude/worktrees', () => {
      ['-repo', '-repo--claude-worktrees-a', '-repo-sibling', '-other--claude-worktrees-a']
        .forEach(name => mkdirSync(join(projectsDir, name)));

      assert.deepEqual(listClaudeWorktreeSessions('-repo'), ['-repo--claude-worktrees-a']);
    });

    it('returns nothing when the projects directory is missing', () => {
      rmSync(projectsDir, { recursive: true, force: true });
      assert.deepEqual(listClaudeWorktreeSessions('-repo'), []);
    });
  });

  describe('readMessages', () => {
    const EARLY = '2026-03-05T10:00:00Z';
    const LATE = '2026-03-05T11:00:00Z';

    const line = ({ id = 'msg-1', requestId = 'req-1', model = 'claude-test', timestamp = EARLY, out = 5 } = {}) =>
      JSON.stringify({ timestamp, requestId, message: { id, model, usage: { input_tokens: 1, output_tokens: out } } });

    /** Write a transcript at `file`, relative to the projects directory. */
    const write = (file, ...lines) => {
      mkdirSync(dirname(join(projectsDir, file)), { recursive: true });
      writeFileSync(join(projectsDir, file), lines.join('\n') + '\n');
    };
    const outputs = (...sessionIds) => readMessages(sessionIds).map(({ usage }) => usage.output_tokens);

    const PARTIAL = line({ out: 2, timestamp: LATE });
    const FINAL = line({ out: 90, timestamp: EARLY });
    const layouts = {
      'on several lines': (first, second) => write('-a/1.jsonl', first, second),
      'in several files': (first, second) => { write('-a/1.jsonl', first); write('-a/2.jsonl', second); },
      'in several sessions': (first, second) => { write('-a/1.jsonl', first); write('-b/1.jsonl', second); }
    };
    for (const [name, lay] of Object.entries(layouts)) {
      for (const [order, lines] of Object.entries({ 'final count last': [PARTIAL, FINAL], 'final count first': [FINAL, PARTIAL] })) {
        it(`counts a message ${name} once, with its highest output count and earliest time (${order})`, () => {
          lay(...lines);
          assert.deepEqual(readMessages(['-a', '-b']), [
            { model: 'claude-test', timestamp: Date.parse(EARLY), usage: { input_tokens: 1, output_tokens: 90 } }
          ]);
        });
      }
    }

    it('keeps the earliest time when the highest output count comes later', () => {
      write('-a/1.jsonl', line({ out: 2, timestamp: EARLY }), line({ out: 90, timestamp: LATE }));
      const [{ timestamp, usage }] = readMessages(['-a']);
      assert.deepEqual([timestamp, usage.output_tokens], [Date.parse(EARLY), 90]);
    });

    it('counts messages with different request IDs separately', () => {
      write('-a/1.jsonl', line({ requestId: 'req-1' }), line({ requestId: 'req-2' }));
      assert.deepEqual(outputs('-a'), [5, 5]);
    });

    it('includes subagent transcripts', () => {
      write('-a/uuid/subagents/agent-1.jsonl', line());
      assert.deepEqual(outputs('-a'), [5]);
    });

    it('reads only the given sessions', () => {
      write('-a/1.jsonl', line());
      write('-ab/1.jsonl', line({ id: 'msg-2', out: 7 }));
      assert.deepEqual(outputs('-a', '-missing'), [5]);
    });

    it('skips broken lines, lines without message usage and synthetic messages', () => {
      write('-a/1.jsonl',
        '{"message":{"usage":',
        'null "usage"',
        JSON.stringify({ timestamp: EARLY, toolUseResult: { usage: { input_tokens: 1, output_tokens: 1 } } }),
        line({ id: 'msg-2', model: '<synthetic>' }),
        line());
      assert.deepEqual(outputs('-a'), [5]);
    });
  });
});
