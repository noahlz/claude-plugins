import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { assertFails, setupBacklogRepo } from './helpers.js';

describe('crush-the-backlog: check-setup.js integration tests', () => {
  let backlog;

  beforeEach(() => {
    backlog = setupBacklogRepo();
  });

  afterEach(() => {
    backlog.teardown();
  });

  function check(cwd = backlog.repo) {
    const result = backlog.runScript('check-setup.js', ['--base', 'main'], cwd);
    assert.equal(result.exitCode, 0, result.stderr);
    return result.stdout.trim();
  }

  /** Run without --base and with a `gh` that runs this shell script. */
  function checkWithGh(script) {
    const bin = join(backlog.repo, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'gh'), `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, 'gh'), 0o755);
    return backlog.runScript('check-setup.js', [], backlog.repo, { PATH: `${bin}${delimiter}${process.env.PATH}` });
  }

  const merge = branch => backlog.git(['merge', '--no-ff', '-m', `Merge ${branch}`, branch]);

  it('reports a repository that is ready', () => {
    backlog.commitFile('.gitignore', backlog.repo, '.claude/worktrees/\n');

    assert.equal(check(), [
      'Default branch: main',
      'Checked out here: main',
      `Uncommitted changes to tracked files in ${backlog.repo}: none`,
      '.claude/worktrees/ ignored by git: yes',
      'Leftover worktrees and merged branches: none'
    ].join('\n'));
  });

  it('takes the default branch from GitHub', () => {
    assert.match(checkWithGh('echo main').stdout, /^Default branch: main$/m);
  });

  it('asks for --base when GitHub cannot be reached', () => {
    assertFails(checkWithGh('echo offline >&2; exit 1'), /Pass it with --base\.\noffline/);
  });

  it('refuses a default branch that does not exist locally', () => {
    assertFails(checkWithGh('echo trunk'), /No local branch trunk/);
  });

  it('says when another branch is checked out', () => {
    backlog.git(['switch', '-c', 'feature']);

    assert.match(check(), /^Checked out here: feature, not the default branch$/m);
  });

  it('lists changes to tracked files only', () => {
    backlog.commitFile('a.js');
    writeFileSync(join(backlog.repo, 'a.js'), 'changed');
    writeFileSync(join(backlog.repo, 'untracked.js'), '');

    const output = check();

    assert.match(output, /: *\n {3}M a\.js\n/);
    assert.doesNotMatch(output, /untracked/);
  });

  it('says when git does not ignore the worktree folder', () => {
    assert.match(check(), /^\.claude\/worktrees\/ ignored by git: no$/m);
  });

  describe('leftovers', () => {
    it('tells merged branches from unmerged ones and ones without commits', () => {
      const merged = backlog.startIssue('issue-12');
      merge('issue-12');
      const unmerged = backlog.startIssue('issue-15');
      backlog.git(['branch', 'issue-18']);

      const output = check();

      assert.ok(output.includes(`  issue-12 in ${merged} – merged`), output);
      assert.ok(output.includes(`  issue-15 in ${unmerged} – 1 unmerged commit`), output);
      assert.match(output, /^ {2}issue-18, without a worktree – no commits of its own.*possibly in use$/m);
    });

    it('lists uncommitted and ignored files of a worktree', () => {
      backlog.commitFile('.gitignore', backlog.repo, '.env\n');
      const worktree = backlog.startIssue('issue-12');
      writeFileSync(join(worktree, '.env'), '');
      writeFileSync(join(worktree, 'new.js'), '');

      assert.match(check(), /^ {4}Uncommitted: new\.js\n {4}Ignored: \.env$/m);
    });

    it('reports a worktree whose folder is missing', () => {
      rmSync(backlog.startIssue('issue-12'), { recursive: true });

      assert.match(check(), /issue-12 in .*\n {4}The folder is missing$/m);
    });

    it('leaves out the worktree it runs in', () => {
      const worktree = backlog.startIssue('issue-12');

      assert.match(check(worktree), /^Leftover worktrees and merged branches: none$/m);
    });
  });
});
