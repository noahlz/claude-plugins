#!/usr/bin/env node

// Usage: unchecked-files.js [<glob> ... | none]
//
// Saves the files that no check reads if any are given, then prints the current ones: one glob per line, none or unset.
// test-merge.js skips the checks when only these files changed since they last passed.
// On failure: reason on stderr, exit 1.

import { getUncheckedFiles, setUncheckedFiles } from '../../../lib/git-operations.js';

try {
  const globs = process.argv.slice(2);
  if (globs.length > 0) {
    const none = globs.includes('none');
    if ((none && globs.length > 1) || globs.some(glob => !glob.trim() || glob.startsWith('-'))) {
      throw new Error('Usage: unchecked-files.js [<glob> ... | none]');
    }
    setUncheckedFiles(none ? [] : globs);
  }
  const saved = getUncheckedFiles();
  console.log(saved === null ? 'unset' : saved.join('\n') || 'none');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
