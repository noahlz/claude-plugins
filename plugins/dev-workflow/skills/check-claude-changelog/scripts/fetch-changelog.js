#!/usr/bin/env node

import { execSync } from 'child_process';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { pathToFileURL } from 'url';

const API_BASE = 'https://api.github.com/repos/anthropics/claude-code';
const RAW_BASE = 'https://raw.githubusercontent.com/anthropics/claude-code/main';

export function createDefaultDeps() {
  return {
    exec: (cmd) => execSync(cmd, {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 30000,
      // CHANGELOG.md exceeds Node's 1 MB default
      maxBuffer: 64 * 1024 * 1024
    }),
    writeFile: (path, content) => writeFileSync(path, content, 'utf8'),
    tmpdir: () => tmpdir()
  };
}

/**
 * Compare two semver version strings.
 * @returns {number} positive if a > b, negative if a < b, 0 if equal
 */
function compareSemver(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

/**
 * Fetch raw changelog from GitHub, write to a temp file.
 * @returns {{ changelogRaw: string, changelogFile: string } | { error: string }}
 */
function fetchRawChangelog(deps) {
  try {
    const changelogRaw = deps.exec(`curl -sfL ${RAW_BASE}/CHANGELOG.md`);
    const changelogFile = join(deps.tmpdir(), `claude-changelog-${Date.now()}.md`);
    deps.writeFile(changelogFile, changelogRaw);
    return { changelogRaw, changelogFile };
  } catch (err) {
    return { error: `Failed to fetch changelog: ${err.message}` };
  }
}

/**
 * Extract versions newer than sinceVersion from changelog headers.
 * Parses lines matching: ## X.Y.Z or ## X.Y.Z - YYYY-MM-DD
 */
function extractVersionsSince(changelogRaw, sinceVersion) {
  const versionPattern = /^## (\d+\.\d+\.\d+)(?:\s.*)?$/gm;
  const versions = [];
  let match;
  while ((match = versionPattern.exec(changelogRaw)) !== null) {
    const ver = match[1];
    if (compareSemver(ver, sinceVersion) > 0) {
      versions.push({ version: ver, date: null, dateShort: null });
    }
  }
  versions.sort((a, b) => compareSemver(b.version, a.version));
  return versions;
}

/**
 * Find versions released on or after sinceDate, via the GitHub releases API.
 * One page (100 releases) is fetched. `incomplete` is true when that page does not reach back to sinceDate.
 * @returns {{ versions: Array, incomplete: boolean } | { error: string }}
 */
function fetchVersionsByDate(sinceDate, deps) {
  // Compare timestamps, not strings: git dates carry a local offset, GitHub returns UTC
  const since = Date.parse(sinceDate);
  if (Number.isNaN(since)) {
    return { error: `Invalid since date: ${sinceDate}` };
  }

  let releases;
  try {
    releases = JSON.parse(deps.exec(`curl -sf "${API_BASE}/releases?per_page=100"`));
  } catch (err) {
    return { error: `Failed to fetch releases: ${err.message}` };
  }

  if (!Array.isArray(releases) || releases.length === 0) {
    return { error: 'No releases found' };
  }

  const all = releases
    .map(r => ({
      version: r.tag_name.replace(/^v/, ''),
      date: r.published_at,
      dateShort: r.published_at.slice(0, 10)
    }))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  return {
    versions: all.filter(v => Date.parse(v.date) >= since),
    incomplete: Date.parse(all.at(-1).date) > since
  };
}

/**
 * Fetch changelog version-date mappings via GitHub REST API (curl) and raw content.
 * @param {string} sinceDate - ISO 8601 date string to filter versions after
 * @param {object} deps - Dependencies { exec, writeFile, tmpdir }
 * @param {object} [options] - Options
 * @param {string} [options.sinceVersion] - Version to filter from (e.g. "2.1.50"), overrides sinceDate
 * @returns {{ status: string, data?: object, error?: string }}
 */
export function fetchChangelog(sinceDate, deps, options = {}) {
  if (!deps) throw new Error('deps parameter required');

  const { sinceVersion } = options;

  const changelog = fetchRawChangelog(deps);
  if (changelog.error) {
    return { status: 'error', error: changelog.error };
  }

  let versions;
  let incomplete = false;
  if (sinceVersion) {
    versions = extractVersionsSince(changelog.changelogRaw, sinceVersion);
  } else {
    const result = fetchVersionsByDate(sinceDate, deps);
    if (result.error) {
      return { status: 'error', error: result.error };
    }
    ({ versions, incomplete } = result);
  }

  return {
    status: 'success',
    data: { versions, incomplete, changelogFile: changelog.changelogFile, sinceVersion: sinceVersion || null }
  };
}

/* node:coverage disable */
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const sinceIndex = args.indexOf('--since');
  const sinceVersionIndex = args.indexOf('--since-version');

  const sinceDate = sinceIndex !== -1 ? args[sinceIndex + 1] : new Date(Date.now() - 30 * 86400000).toISOString();
  const sinceVersion = sinceVersionIndex !== -1 ? args[sinceVersionIndex + 1] : undefined;

  const result = fetchChangelog(sinceDate, createDefaultDeps(), { sinceVersion });
  console.log(JSON.stringify(result, null, 2));
}
/* node:coverage enable */
