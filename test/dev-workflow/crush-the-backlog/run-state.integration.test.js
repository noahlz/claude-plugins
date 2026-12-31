import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { getPluginScriptPath } from '../../lib/helpers.js';
import { assertFails, setupBacklogRepo } from './helpers.js';

describe('crush-the-backlog: run-state.js integration tests', () => {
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

  describe('start', () => {
    it('saves an empty run in the main checkout, also from another worktree', () => {
      const worktree = backlog.startIssue('issue-12');

      const { exitCode } = backlog.runScript('run-state.js', ['start', '--base', 'main', '--agents', '4'], worktree);

      assert.equal(exitCode, 0);
      assert.equal(existsSync(backlog.stateFile), true);
      assert.deepEqual(show(), {
        base: 'main', maxAgents: 4, agents: [], queue: [], decisions: [], nextDecision: 1, problems: []
      });
    });

    it('refuses to replace a saved run', () => {
      backlog.saveAgents();

      assertFails(run('start', '--base', 'main', '--agents', '4'), /already saved/);
    });

    it('keeps only the unmerged branches with --new', () => {
      backlog.startIssue('issue-12');
      backlog.startIssue('issue-15');
      backlog.git(['merge', '--no-ff', '-m', 'Merge issue-15', 'issue-15']);
      backlog.saveAgents(backlog.agentOn('issue-12'), backlog.agentOn('issue-15'));

      assert.match(save('start', '--base', 'main', '--agents', '2', '--new'), /^Kept the unmerged issue-12$/m);

      assert.deepEqual(show().agents.map(({ branch }) => branch), ['issue-12']);
    });
  });

  describe('show', () => {
    it('says when no run is saved', () => {
      assert.equal(save('show'), 'No saved run');
    });

    it('adds what git knows about a branch', () => {
      const worktree = backlog.startIssue('issue-12');
      backlog.saveAgents(backlog.agentOn('issue-12'));

      const [agent] = show().agents;

      assert.deepEqual(agent.git, {
        head: backlog.git(['rev-parse', 'issue-12']), worktree, unmergedCommits: 1, merged: false
      });
      assert.match(agent.merge, /no recorded test/);
    });

    it('still lists an agent whose branch was deleted', () => {
      backlog.saveAgents(backlog.agentOn('issue-12'));

      assert.equal(show().agents[0].git, 'The branch was deleted');
    });
  });

  describe('agent', () => {
    it('saves a new agent and takes its issues out of the queue', () => {
      backlog.startIssue('issue-12-15');
      backlog.saveAgents();
      save('queue', '12');
      save('queue', '18', '--after', '12', '--note', 'same parser');

      save('agent', 'issue-12-15', '--issue', '12', '--issue', '15', '--session', 'local_1', '--port', '5180', '--file', 'a.js');

      const { agents: [{ git, merge, ...agent }], queue } = show();
      assert.deepEqual(agent, {
        branch: 'issue-12-15', issues: [12, 15], session: 'local_1', port: 5180, files: ['a.js']
      });
      assert.deepEqual(queue, [{ issue: 18, after: [12], note: 'same parser' }]);
    });

    it('changes only the given fields of a saved agent', () => {
      backlog.startIssue('issue-12');
      backlog.saveAgents(backlog.agentOn('issue-12', { port: 5180, files: ['a.js', 'b.js'] }));

      save('agent', 'issue-12', '--status', 'paused', '--file', 'c.js', '--drop-file', 'a.js');

      const { port, status, files } = show().agents[0];
      assert.deepEqual({ port, status, files }, { port: 5180, status: 'paused', files: ['b.js', 'c.js'] });
    });

    it('refuses a branch that does not exist', () => {
      backlog.saveAgents();

      assertFails(run('agent', 'issue-12', '--issue', '12'), /No such branch: issue-12/);
    });

    it('requires the issues of a new agent', () => {
      backlog.git(['branch', 'issue-12']);
      backlog.saveAgents();

      assertFails(run('agent', 'issue-12'), /Missing --issue/);
    });
  });

  it('keeps every change when several commands run at once', async () => {
    backlog.saveAgents();
    const script = getPluginScriptPath('dev-workflow', 'crush-the-backlog', 'run-state.js');

    const commands = [1, 2, 3, 4, 5, 6].map(issue =>
      once(spawn('node', [script, 'queue', String(issue)], { cwd: backlog.repo }), 'close'));
    await Promise.all(commands);

    assert.deepEqual(show().queue.map(({ issue }) => issue).sort(), [1, 2, 3, 4, 5, 6]);
  });

  it('changes the agreed number of agents', () => {
    backlog.saveAgents();

    save('agents', '6');

    assert.equal(show().maxAgents, 6);
  });

  it('removes an issue from the queue', () => {
    backlog.saveAgents();
    save('queue', '12');

    save('unqueue', '12');

    assert.deepEqual(show().queue, []);
  });

  it('never reuses the number of a settled decision', () => {
    backlog.saveAgents();
    save('ask', 'Red or blue?');
    save('settle', '1');

    assert.equal(save('ask', 'Tabs or spaces?'), 'Decision 2');

    assert.deepEqual(show().decisions, [{ id: 2, question: 'Tabs or spaces?' }]);
  });

  it('saves problems with the skill', () => {
    backlog.saveAgents();

    save('problem', 'The brief lacks the port');

    assert.deepEqual(show().problems, ['The brief lacks the port']);
  });

  describe('delete', () => {
    it('refuses while a branch is unmerged', () => {
      backlog.startIssue('issue-12');
      backlog.saveAgents(backlog.agentOn('issue-12'));

      assertFails(run('delete'), /unmerged: issue-12/);
      assert.equal(existsSync(backlog.stateFile), true);
    });

    it('deletes the state once every branch is merged or deleted', () => {
      backlog.startIssue('issue-12');
      backlog.git(['merge', '--no-ff', '-m', 'Merge issue-12', 'issue-12']);
      backlog.saveAgents(backlog.agentOn('issue-12'), backlog.agentOn('issue-15'));

      save('delete');

      assert.equal(existsSync(backlog.stateFile), false);
    });
  });

  it('lists the commands when given an unknown one', () => {
    assertFails(run('toString'), /^Usage: run-state\.js <command>\n {2}start --base/);
  });

  it('fails without a saved run', () => {
    assertFails(run('queue', '12'), /No saved run/);
  });
});
