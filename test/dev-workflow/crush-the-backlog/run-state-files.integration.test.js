import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertFails, setupBacklogRepo } from './helpers.js';

describe('crush-the-backlog: run-state.js file claims integration tests', () => {
  let backlog;

  beforeEach(() => {
    backlog = setupBacklogRepo();
  });

  afterEach(() => {
    backlog.teardown();
  });

  const run = (...args) => backlog.runScript('run-state.js', args);

  function save(...args) {
    const result = run(...args);
    assert.equal(result.exitCode, 0, result.stderr);
    return result.stdout.trim();
  }

  const show = () => JSON.parse(save('show'));
  const queuedFiles = () => show().queue.map(({ files }) => files);

  /** Save a run with these issues in the queue. */
  function queueIssues(...issues) {
    backlog.saveAgents();
    for (const issue of issues) save('queue', issue);
  }

  /** Merge issue-12 into main after a recorded test. */
  function mergeIssue12() {
    const [merge] = backlog.testMerges('issue-12');
    save('tested', 'issue-12', '--test-merge', merge, '--checks', 'passed');
    backlog.git(['merge', '--ff-only', merge]);
  }

  describe('claim', () => {
    it('saves files for a queued issue', () => {
      queueIssues('12');

      assert.equal(save('claim', '12', './src/ui/', 'a.js'), 'Claimed for #12: src/ui, a.js');

      assert.deepEqual(queuedFiles(), [['src/ui', 'a.js']]);
    });

    it('saves files for an agent by any of its issues', () => {
      backlog.startIssue('issue-12-15');
      backlog.saveAgents(backlog.agentOn('issue-12-15', { issues: [12, 15] }));

      save('claim', '15', 'a.js');

      assert.deepEqual(show().agents[0].files, ['a.js']);
    });

    it('keeps the files when the issue is queued again', () => {
      queueIssues('12');
      save('claim', '12', 'a.js');

      save('queue', '12', '--after', '15');

      assert.deepEqual(queuedFiles(), [['a.js']]);
    });

    it('refuses all files when one has another owner', () => {
      queueIssues('12', '15');
      save('claim', '12', 'a.js');

      assertFails(run('claim', '15', 'b.js', 'a.js'), /^a\.js is owned by #12\n/);

      assert.deepEqual(queuedFiles(), [['a.js'], undefined]);
    });

    it('saves a conflict that the user accepted', () => {
      queueIssues('12', '15');
      save('claim', '12', 'a.js');

      assert.match(save('claim', '15', 'a.js', '--accept-conflict'), /^a\.js is owned by #12$/m);

      assert.deepEqual(queuedFiles(), [['a.js'], ['a.js']]);
    });

    it('lets issues share a file when each claims a part', () => {
      queueIssues('12', '15');
      assert.equal(save('claim', '12', 'a.js', '--part', 'the parser'), 'Claimed for #12: a.js (the parser)');

      assert.equal(save('claim', '15', 'a.js', '--part', 'the printer'), [
        'Claimed for #15: a.js (the printer)', 'a.js is shared with #12 (the parser)'
      ].join('\n'));

      assert.deepEqual(show().queue.map(({ parts }) => parts), [{ 'a.js': 'the parser' }, { 'a.js': 'the printer' }]);
    });

    it('refuses a part of a file that another issue owns whole', () => {
      queueIssues('12', '15');
      save('claim', '12', 'a.js');

      assertFails(run('claim', '15', 'a.js', '--part', 'the printer'), /^a\.js is owned by #12\n/);
    });

    it('refuses a whole file when another issue owns a part', () => {
      queueIssues('12', '15');
      save('claim', '12', 'a.js', '--part', 'the parser');

      assertFails(run('claim', '15', 'a.js'), /^a\.js is owned by #12 \(the parser\)\n/);
    });

    it('replaces the part when the issue claims the file again', () => {
      queueIssues('12');
      save('claim', '12', 'a.js', '--part', 'the parser');

      save('claim', '12', 'a.js');

      assert.deepEqual(show().queue[0], { issue: 12, after: [], files: ['a.js'], parts: {} });
    });

    it('keeps the part when the issue is queued again', () => {
      queueIssues('12');
      save('claim', '12', 'a.js', '--part', 'the parser');

      save('queue', '12', '--after', '15');

      assert.deepEqual(show().queue[0].parts, { 'a.js': 'the parser' });
    });

    it('gives an agent the parts of all its issues', () => {
      backlog.startIssue('issue-12-15');
      queueIssues('12', '15');
      save('claim', '12', 'a.js', '--part', 'the parser');
      save('claim', '15', 'a.js', '--part', 'the printer');

      save('agent', 'issue-12-15', '--issue', '12', '--issue', '15');

      assert.deepEqual(show().agents[0].parts, { 'a.js': 'the parser, the printer' });
    });

    it('gives an agent the whole file when one of its issues owns it whole', () => {
      backlog.startIssue('issue-12-15');
      queueIssues('12', '15');
      save('claim', '12', 'a.js');
      save('claim', '15', 'a.js', '--part', 'the printer', '--accept-conflict');

      save('agent', 'issue-12-15', '--issue', '12', '--issue', '15');

      const [{ files, parts }] = show().agents;
      assert.deepEqual({ files, parts }, { files: ['a.js'], parts: undefined });
    });

    it('refuses one part for several files', () => {
      queueIssues('12');

      assertFails(run('claim', '12', 'a.js', 'b.js', '--part', 'the parser'), /--part describes one file/);
    });

    it('names exceptions to a folder in both directions', () => {
      queueIssues('12', '15', '18');
      save('claim', '12', 'src/ui');

      assert.match(save('claim', '15', 'src/ui/a.js'), /^src\/ui\/a\.js is an exception to src\/ui of #12$/m);
      assert.match(save('claim', '18', '.'), /^src\/ui of #12 is an exception to \.$/m);
    });

    it('does not take a similar name for a file in the folder', () => {
      queueIssues('12', '15');
      save('claim', '12', 'src/ui');

      assert.equal(save('claim', '15', 'src/ui-kit'), 'Claimed for #15: src/ui-kit');
    });

    it('allows the files of a merged branch', () => {
      backlog.startIssue('issue-12');
      backlog.saveAgents(backlog.agentOn('issue-12', { files: ['a.js'] }));
      mergeIssue12();
      save('queue', '15');

      assert.equal(save('claim', '15', 'a.js'), 'Claimed for #15: a.js');
    });

    it('refuses an issue that is not in the run', () => {
      queueIssues('12');

      assertFails(run('claim', '15', 'a.js'), /#15 is neither queued nor in progress/);
    });

    for (const file of ['../a.js', '/a.js', 'src/*.js']) {
      it(`refuses the path ${file}`, () => {
        queueIssues('12');

        assertFails(run('claim', '12', file), /Invalid path/);
      });
    }

    it('requires a file', () => {
      queueIssues('12');

      assertFails(run('claim', '12'), /^Usage: run-state\.js claim/);
    });
  });

  describe('release', () => {
    it('lets another issue claim the file', () => {
      queueIssues('12', '15');
      save('claim', '12', 'a.js', 'b.js');

      save('release', '12', 'a.js');
      save('claim', '15', 'a.js');

      assert.deepEqual(queuedFiles(), [['b.js'], ['a.js']]);
    });

    it('forgets the part', () => {
      queueIssues('12');
      save('claim', '12', 'a.js', '--part', 'the parser');

      save('release', '12', 'a.js');

      assert.deepEqual(show().queue[0].parts, {});
    });

    it('refuses a file that the issue has not claimed', () => {
      queueIssues('12');

      assertFails(run('release', '12', 'a.js'), /#12 has no claim on a\.js/);
    });
  });

  describe('check-files', () => {
    const CLEAN = 'Every branch changed only files it owns';

    it('accepts files that the branch owns', () => {
      backlog.startIssue('issue-12', 'a.js');
      backlog.saveAgents(backlog.agentOn('issue-12', { files: ['a.js'] }));

      assert.equal(save('check-files'), CLEAN);
    });

    it('reports a file that another issue owns', () => {
      backlog.startIssue('issue-12', 'a.js');
      backlog.saveAgents(backlog.agentOn('issue-12', { files: ['.'] }));
      save('queue', '15');
      save('claim', '15', 'a.js');

      assert.equal(save('check-files'), 'issue-12: a.js is owned by #15');
    });

    it('reports a file without an owner and who else changed it', () => {
      backlog.startIssue('issue-12', 'a.js');
      backlog.startIssue('issue-15', 'a.js');
      backlog.saveAgents(backlog.agentOn('issue-12'), backlog.agentOn('issue-15', { issues: [15] }));

      assert.equal(save('check-files'), [
        'issue-12: a.js has no owner, also changed by issue-15',
        'issue-15: a.js has no owner, also changed by issue-12'
      ].join('\n'));
    });

    it('accepts a shared file when the user accepted the conflict', () => {
      backlog.startIssue('issue-12', 'a.js');
      backlog.startIssue('issue-15', 'a.js');
      backlog.saveAgents(
        backlog.agentOn('issue-12', { files: ['a.js'] }),
        backlog.agentOn('issue-15', { issues: [15], files: ['a.js'] })
      );

      assert.equal(save('check-files'), CLEAN);
    });

    it('names the part that each owner of a shared file has', () => {
      backlog.startIssue('issue-12', 'a.js');
      backlog.startIssue('issue-15', 'a.js');
      backlog.saveAgents(
        backlog.agentOn('issue-12', { files: ['a.js'], parts: { 'a.js': 'the parser' } }),
        backlog.agentOn('issue-15', { issues: [15] })
      );

      assert.equal(save('check-files'), [
        'issue-15: a.js is owned by #12 (the parser)',
        'issue-12: owns only part of a.js (the parser). Check its diff.'
      ].join('\n'));
    });

    it('includes uncommitted and untracked files', () => {
      const worktree = backlog.startIssue('issue-12', 'a.js');
      writeFileSync(join(worktree, 'new.js'), '');
      const [tracked] = backlog.git(['ls-tree', '--name-only', 'main']).split('\n');
      writeFileSync(join(worktree, tracked), 'changed');
      backlog.saveAgents(backlog.agentOn('issue-12', { files: ['a.js'] }));

      assert.deepEqual(save('check-files').split('\n').sort(), [
        `issue-12: ${tracked} has no owner`, 'issue-12: new.js has no owner'
      ].sort());
    });

    it('reads the commits of a branch without a worktree', () => {
      const worktree = backlog.startIssue('issue-12', 'a.js');
      backlog.git(['worktree', 'remove', worktree]);
      backlog.saveAgents(backlog.agentOn('issue-12'));

      assert.equal(save('check-files'), 'issue-12: a.js has no owner');
    });

    it('ignores what the default branch gained since', () => {
      backlog.startIssue('issue-12', 'a.js');
      backlog.commitFile('later.js');
      backlog.saveAgents(backlog.agentOn('issue-12', { files: ['a.js'] }));

      assert.equal(save('check-files'), CLEAN);
    });
  });
});
