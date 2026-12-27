#!/usr/bin/env node

// Ensures plugin npm dependencies are installed.
// Usage: node check-dependencies.js <plugin-root-dir>
// Always exits 0 — output content is read by the skill preprocessor, not the exit code.
// Silent if every dependency in package.json is installed; otherwise runs npm install, prints success or warning.

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const pluginRoot = process.argv[2];
if (!pluginRoot) {
  console.log('WARNING: No plugin root directory provided to check-dependencies.js');
  process.exit(0);
}

// Checks each one, since node_modules from an older plugin version lacks newly added dependencies
function hasAllDependencies() {
  const { dependencies = {} } = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'package.json'), 'utf-8'));
  return Object.keys(dependencies).every(name => fs.existsSync(path.join(pluginRoot, 'node_modules', name)));
}

try {
  if (hasAllDependencies()) process.exit(0);

  execSync(`npm install --prefix "${pluginRoot}" --silent`, { stdio: 'pipe' });
  console.log('Plugin dependencies installed.');
  process.exit(0);
} catch {
  console.log('WARNING: Failed to install plugin dependencies.');
  process.exit(0);
}
