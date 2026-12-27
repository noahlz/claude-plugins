import { describe, it, beforeEach, afterEach } from 'node:test';
import { strict as assert } from 'node:assert';
import { fetchChangelog } from '../../../plugins/dev-workflow/skills/check-claude-changelog/scripts/fetch-changelog.js';
import { setupTestEnv, teardownTestEnv } from '../../lib/helpers.js';

const SINCE_DATE = '2026-03-01T00:00:00Z';

const release = (version, publishedAt) => ({ tag_name: `v${version}`, published_at: publishedAt });

const OLD_RELEASE = release('2.1.80', '2026-02-15T10:00:00Z');

// Mock GitHub API response as a JSON string (what curl returns)
const RELEASES_JSON = JSON.stringify([
  release('2.1.87', '2026-03-15T10:00:00Z'),
  release('2.1.88', '2026-03-20T12:00:00Z'),
  OLD_RELEASE,
]);

const RAW_CHANGELOG = '# Changelog\n\n## 2.1.88\n\nAnother entry.\n\n## 2.1.87\n\nSome content here.\n';

/**
 * Routes exec() calls to handler functions or values by substring matching.
 * Handlers that are Error instances are thrown. Functions receive the full command.
 */
function createMockDeps(handlers, testEnv) {
  let writtenFile = null;
  let writtenContent = null;
  return {
    exec: (cmd) => {
      for (const [pattern, handler] of Object.entries(handlers)) {
        if (cmd.includes(pattern)) {
          if (handler instanceof Error) throw handler;
          return typeof handler === 'function' ? handler(cmd) : handler;
        }
      }
      throw new Error(`Unmocked command: ${cmd}`);
    },
    writeFile: (path, content) => { writtenFile = path; writtenContent = content; },
    tmpdir: () => testEnv?.tmpDir ?? '/tmp',
    get writtenFile() { return writtenFile; },
    get writtenContent() { return writtenContent; },
  };
}

describe('check-claude-changelog: fetch-changelog.js unit tests', () => {
  let testEnv;

  beforeEach(() => {
    testEnv = setupTestEnv();
  });

  afterEach(() => {
    teardownTestEnv(testEnv);
  });

  function fetchWithReleases(releases, sinceDate = SINCE_DATE) {
    const deps = createMockDeps({
      'raw.githubusercontent': RAW_CHANGELOG,
      '/releases?per_page=100': releases instanceof Error ? releases : JSON.stringify(releases),
    }, testEnv);
    return fetchChangelog(sinceDate, deps);
  }

  function assertVersions(result, expected) {
    assert.equal(result.status, 'success', result.error);
    assert.deepEqual(result.data.versions.map(v => v.version), expected);
  }

  function assertError(result, pattern) {
    assert.equal(result.status, 'error');
    assert.match(result.error, pattern);
  }

  describe('since date', () => {
    it('returns versions newest-first with their release dates', () => {
      const result = fetchWithReleases(JSON.parse(RELEASES_JSON));

      assert.equal(result.status, 'success');
      assert.deepEqual(result.data.versions, [
        { version: '2.1.88', date: '2026-03-20T12:00:00Z', dateShort: '2026-03-20' },
        { version: '2.1.87', date: '2026-03-15T10:00:00Z', dateShort: '2026-03-15' },
      ]);
    });

    it('writes changelog to temp file', () => {
      const deps = createMockDeps({
        'raw.githubusercontent': RAW_CHANGELOG,
        '/releases?per_page=100': RELEASES_JSON,
      }, testEnv);

      const result = fetchChangelog(SINCE_DATE, deps);

      assert.equal(result.data.changelogFile, deps.writtenFile);
      assert.ok(deps.writtenFile.startsWith(testEnv.tmpDir),
        `expected path under test tmpDir, got ${deps.writtenFile}`);
      assert.match(deps.writtenFile, /claude-changelog-/);
      assert.equal(deps.writtenContent, RAW_CHANGELOG);
    });

    it('returns empty versions when all releases predate sinceDate', () => {
      assertVersions(fetchWithReleases([OLD_RELEASE]), []);
    });

    it('includes a release exactly on the sinceDate boundary', () => {
      assertVersions(fetchWithReleases([release('2.1.87', SINCE_DATE), OLD_RELEASE]), ['2.1.87']);
    });

    it('drops a release published before a sinceDate with a negative offset', () => {
      // 20:00-05:00 is 01:00Z the next day, although it sorts first as a string
      const result = fetchWithReleases(
        [release('2.1.87', '2026-03-02T00:30:00Z'), OLD_RELEASE],
        '2026-03-01T20:00:00-05:00'
      );

      assertVersions(result, []);
    });

    it('keeps a release published after a sinceDate with a positive offset', () => {
      // 08:00+09:00 is 23:00Z the previous day, although it sorts last as a string
      const result = fetchWithReleases(
        [release('2.1.87', '2026-03-01T23:30:00Z'), OLD_RELEASE],
        '2026-03-02T08:00:00+09:00'
      );

      assertVersions(result, ['2.1.87']);
    });

    it('returns every release in range when there are more than 10', () => {
      const inRange = Array.from({ length: 25 }, (_, i) =>
        release(`2.1.${125 - i}`, new Date(Date.UTC(2026, 2, 28 - i)).toISOString()));

      const result = fetchWithReleases([...inRange, OLD_RELEASE]);

      assertVersions(result, inRange.map(r => r.tag_name.slice(1)));
    });

    it('reports a complete list when a release predates sinceDate', () => {
      assert.equal(fetchWithReleases(JSON.parse(RELEASES_JSON)).data.incomplete, false);
    });

    it('reports an incomplete list when the oldest release is newer than sinceDate', () => {
      const result = fetchWithReleases([release('2.1.87', '2026-03-15T10:00:00Z')]);

      assertVersions(result, ['2.1.87']);
      assert.equal(result.data.incomplete, true);
    });
  });

  describe('error cases', () => {
    it('returns error when releases API fetch fails', () => {
      assertError(fetchWithReleases(new Error('curl: (22) 403')), /Failed to fetch releases/);
    });

    it('returns error when releases API returns empty array', () => {
      assertError(fetchWithReleases([]), /No releases found/);
    });

    it('returns error when sinceDate is not a date', () => {
      assertError(fetchWithReleases([OLD_RELEASE], null), /Invalid since date/);
    });

    it('returns error when raw changelog fetch fails', () => {
      const deps = createMockDeps({
        'raw.githubusercontent': new Error('curl: (6) Could not resolve host'),
      }, testEnv);

      assertError(fetchChangelog(SINCE_DATE, deps), /Failed to fetch changelog/);
    });

    it('throws when deps is null', () => {
      assert.throws(
        () => fetchChangelog(SINCE_DATE, null),
        { name: 'Error', message: /deps parameter required/ }
      );
    });
  });

  describe('sinceVersion option', () => {
    const MULTI_VERSION_CHANGELOG = [
      '# Changelog',
      '',
      '## 2.1.90',
      '',
      'Latest changes.',
      '',
      '## 2.1.88',
      '',
      'Another entry.',
      '',
      '## 2.1.87',
      '',
      'Some content here.',
      '',
      '## 2.1.50',
      '',
      'Old content.',
      '',
    ].join('\n');

    it('returns versions newer than sinceVersion, skipping releases API', () => {
      const deps = createMockDeps({
        'raw.githubusercontent': MULTI_VERSION_CHANGELOG,
      }, testEnv);

      const result = fetchChangelog(null, deps, { sinceVersion: '2.1.87' });

      assert.equal(result.status, 'success');
      assert.equal(result.data.versions.length, 2);
      assert.equal(result.data.versions[0].version, '2.1.90');
      assert.equal(result.data.versions[1].version, '2.1.88');
      assert.equal(result.data.sinceVersion, '2.1.87');
    });

    it('returns empty versions when sinceVersion is latest', () => {
      const deps = createMockDeps({
        'raw.githubusercontent': MULTI_VERSION_CHANGELOG,
      }, testEnv);

      const result = fetchChangelog(null, deps, { sinceVersion: '2.1.90' });

      assert.equal(result.status, 'success');
      assert.deepEqual(result.data.versions, []);
    });

    it('returns all versions when sinceVersion predates all entries', () => {
      const deps = createMockDeps({
        'raw.githubusercontent': MULTI_VERSION_CHANGELOG,
      }, testEnv);

      const result = fetchChangelog(null, deps, { sinceVersion: '2.0.0' });

      assert.equal(result.status, 'success');
      assert.deepEqual(
        result.data.versions.map(v => v.version),
        ['2.1.90', '2.1.88', '2.1.87', '2.1.50']
      );
    });

    it('sets date fields to null for version-based results', () => {
      const deps = createMockDeps({
        'raw.githubusercontent': MULTI_VERSION_CHANGELOG,
      }, testEnv);

      const result = fetchChangelog(null, deps, { sinceVersion: '2.1.87' });

      assert.ok(result.data.versions.length > 0, 'expected non-empty versions for null-date check');
      for (const v of result.data.versions) {
        assert.equal(v.date, null);
        assert.equal(v.dateShort, null);
      }
    });

    it('writes changelog to temp file', () => {
      const deps = createMockDeps({
        'raw.githubusercontent': MULTI_VERSION_CHANGELOG,
      }, testEnv);

      const result = fetchChangelog(null, deps, { sinceVersion: '2.1.87' });

      assert.ok(result.data.changelogFile.startsWith(testEnv.tmpDir));
      assert.equal(deps.writtenContent, MULTI_VERSION_CHANGELOG);
    });

    it('returns error when changelog fetch fails', () => {
      const deps = createMockDeps({
        'raw.githubusercontent': new Error('curl: (6) Could not resolve host'),
      }, testEnv);

      const result = fetchChangelog(null, deps, { sinceVersion: '2.1.50' });

      assert.equal(result.status, 'error');
      assert.match(result.error, /Failed to fetch changelog/);
    });

    it('sets sinceVersion to null when not provided', () => {
      const result = fetchWithReleases(JSON.parse(RELEASES_JSON));

      assert.equal(result.data.sinceVersion, null);
    });
  });
});
