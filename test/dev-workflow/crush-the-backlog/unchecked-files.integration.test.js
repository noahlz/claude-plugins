import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { assertFails, setupBacklogRepo } from './helpers.js';

describe('crush-the-backlog: unchecked-files.js integration tests', () => {
  let backlog;

  beforeEach(() => {
    backlog = setupBacklogRepo();
  });

  afterEach(() => {
    backlog.teardown();
  });

  const run = (...args) => backlog.runScript('unchecked-files.js', args);

  function assertPrints(result, expected) {
    assert.equal(result.exitCode, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
  }

  it('prints unset before the user has chosen', () => {
    assertPrints(run(), 'unset');
  });

  it('replaces the earlier globs', () => {
    run('old/**');
    run('docs/**', '**/*.md');

    assertPrints(run(), 'docs/**\n**/*.md');
  });

  it('remembers that there are none', () => {
    run('none');

    assertPrints(run(), 'none');
  });

  for (const args of [['none', 'docs/**'], [''], ['--help']]) {
    it(`rejects ${JSON.stringify(args)} without saving it`, () => {
      assertFails(run(...args), /Usage/);
      assertPrints(run(), 'unset');
    });
  }
});
