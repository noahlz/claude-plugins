import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { setupTestEnv, teardownTestEnv } from '../../lib/helpers.js';

import {
  pwdToSessionId,
  listClaudeWorktreeSessions,
  readMessages
} from '../../../plugins/dev-workflow/lib/transcripts.js';

describe('lib: transcripts.js', () => {
  describe('pwdToSessionId', () => {
    it('converts absolute path to session ID format', () => {
      const result = pwdToSessionId('/Users/noahlz/projects/claude-plugins');
      assert.equal(result, '-Users-noahlz-projects-claude-plugins');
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

    const line = ({ id = 'msg-1', requestId = 'req-1', model = 'claude-test', timestamp = EARLY, out = 5, cwd = '/repo' } = {}) =>
      JSON.stringify({ timestamp, cwd, requestId, message: { id, model, usage: { input_tokens: 1, output_tokens: out } } });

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
            { model: 'claude-test', timestamp: Date.parse(EARLY), cwd: '/repo', prompt: '', usage: { input_tokens: 1, output_tokens: 90 } }
          ]);
        });
      }
    }

    it('keeps the earliest time when the highest output count comes later', () => {
      write('-a/1.jsonl', line({ out: 2, timestamp: EARLY }), line({ out: 90, timestamp: LATE }));
      const [{ timestamp, usage }] = readMessages(['-a']);
      assert.deepEqual([timestamp, usage.output_tokens], [Date.parse(EARLY), 90]);
    });

    const copies = {
      'the earliest copy': [{ cwd: '/z', timestamp: EARLY }, { cwd: '/a', timestamp: LATE }, '/z'],
      'the same copy in any order when times are equal': [{ cwd: '/b' }, { cwd: '/a' }, '/a']
    };
    for (const [name, [first, second, expected]] of Object.entries(copies)) {
      it(`takes the working directory from ${name}`, () => {
        write('-a/1.jsonl', line(first), line(second));
        write('-b/1.jsonl', line(second), line(first));
        assert.deepEqual(['-a', '-b'].map(id => readMessages([id])[0].cwd), [expected, expected]);
      });
    }

    it('counts messages with different request IDs separately', () => {
      write('-a/1.jsonl', line({ requestId: 'req-1' }), line({ requestId: 'req-2' }));
      assert.deepEqual(outputs('-a'), [5, 5]);
    });

    it('includes subagent transcripts', () => {
      write('-a/uuid/subagents/agent-1.jsonl', line());
      assert.deepEqual(outputs('-a'), [5]);
    });

    const user = (content) => JSON.stringify({ type: 'user', message: { content } });
    const prompts = {
      'text': [user('Work in a'), 'Work in a'],
      'content blocks': [user([{ type: 'text', text: 'Work' }, { type: 'text', text: 'in a' }]), 'Work\nin a']
    };
    for (const [name, [entry, expected]] of Object.entries(prompts)) {
      it(`returns the first user message of a subagent as its prompt (${name})`, () => {
        write('-a/uuid/subagents/agent-1.jsonl', '{"type":"attachment"}', entry, line(), user('Later'));
        assert.equal(readMessages(['-a'])[0].prompt, expected);
      });
    }

    it('has no prompt outside subagents', () => {
      write('-a/1.jsonl', user('Work in a'), line());
      assert.equal(readMessages(['-a'])[0].prompt, '');
    });

    it('has no prompt for a message copied from the parent conversation', () => {
      write('-a/uuid/subagents/agent-1.jsonl', user('Work in a'), line());
      write('-a/uuid.jsonl', line());
      assert.equal(readMessages(['-a'])[0].prompt, '');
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
