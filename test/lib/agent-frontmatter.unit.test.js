import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const pluginsDir = path.resolve(import.meta.dirname, '../../plugins');

const agentFiles = readdirSync(pluginsDir)
  .map(plugin => path.join(pluginsDir, plugin, 'agents'))
  .filter(dir => existsSync(dir))
  .flatMap(dir => readdirSync(dir).filter(f => f.endsWith('.md')).map(f => path.join(dir, f)));

describe('agent frontmatter', () => {
  it('finds agent files to check', () => {
    assert.ok(agentFiles.length > 0);
  });

  for (const file of agentFiles) {
    // Claude Code ignores `allowed-tools` on agents without a warning, which
    // gives the agent every tool. That field is for skills. Agents use `tools`.
    it(`${path.basename(file)} does not set allowed-tools`, () => {
      const frontmatter = readFileSync(file, 'utf8').match(/^---\n([\s\S]*?)\n---/);
      assert.ok(frontmatter, 'frontmatter missing');
      assert.doesNotMatch(frontmatter[1], /^allowed-tools:/m);
    });
  }
});
