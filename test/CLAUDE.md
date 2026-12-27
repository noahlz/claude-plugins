# Testing Methodology

- `node:test` + `node:assert` only — no external test/mock libraries
- Target: all tests complete in < 5 seconds
- Unit tests (`*.unit.test.js`): mock all deps. Integration tests (`*.integration.test.js`): real git repos, subprocesses.
- Follow existing patterns in any test file. Reuse helpers from `./dev-workflow/*/helpers.js`.

## Running Tests

- `npm --silent test` runs everything and prints nothing, even on failure. Check the exit code.
- `npm --silent test -- <file>` runs one test file.
- On failure, search the TAP results for `not ok` instead of re-running: `dist/test-results.tap`, or `dist/test-single-results.tap` when you passed a file. Failures inside `describe()` are indented.

## Gotcha: Hanging Tests

Functions with stdin fallback block when empty string triggers the fallback (`''` is falsy).
Fix: use `if (msg !== null && msg !== undefined)` instead of `if (msg)`.
