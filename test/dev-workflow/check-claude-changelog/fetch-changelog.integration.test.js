import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { createDefaultDeps } from '../../../plugins/dev-workflow/skills/check-claude-changelog/scripts/fetch-changelog.js';

describe('check-claude-changelog: createDefaultDeps', () => {
  it('exec returns output larger than 1 MB intact', () => {
    const size = 2 * 1024 * 1024;

    const output = createDefaultDeps().exec(
      `"${process.execPath}" -e "process.stdout.write('x'.repeat(${size}))"`
    );

    assert.equal(output.length, size);
    assert.ok(output === 'x'.repeat(size), 'expected output to be unaltered');
  });
});
