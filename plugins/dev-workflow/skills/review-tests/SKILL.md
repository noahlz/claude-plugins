---
name: review-tests
description: Review new or changed tests by checking that they fail when the code is wrong. Use after writing or modifying tests, or when the user asks to review test quality.
argument-hint: "[file-path ...]"
---

A passing test proves nothing until it has failed for the right reason. Break the code and see which tests notice.

## 1. Scope

Review the files the user names, else the tests changed on this branch, uncommitted and untracked files included. If there are none, ask. Read the code under test and state its contract: outputs, errors, boundaries, side effects.

## 2. Read for weak tests

| Look for | Ask for |
|----------|---------|
| Length, count, truthy, or non-null checks when the value is knowable | The exact value |
| "Was called" with no argument check, or a bare "throws" | The arguments, or the error type and message |
| Expected values computed by the code under test, or built from its imported constants | Literals from the spec |
| Mocks that return `{}` or always succeed, or a test that only checks its own mock | Realistic data and a failure case |
| Assertions inside a loop, branch, or callback that may never run, or an un-awaited promise | An assertion that always runs |
| Input that is already sorted, all defaults, or far from a limit | Unsorted input, non-default values, values on both sides of the limit |
| "X is absent" or "no warning" checks | A paired case where X does appear |
| Names that describe the implementation, or copy-pasted setup | The behavior as the name, or a shared helper |

## 3. Break the code

Work in a scratch copy that includes uncommitted changes, never the user's working tree. Confirm the tests pass there first.

Make one change at a time, run the relevant tests, then restore. Start with the behavior the tests claim to cover:

- Revert the fix or feature.
- Flip each boundary (`<` to `<=`) and change each constant.
- Delete each guard, sort, and fallback on its own.
- Delete the call to an extracted helper. Tests of the helper don't prove that anything calls it.

A change that no test catches is a finding, unless it leaves behavior the same. Check that each failure is an assertion about that behavior: a syntax or import error proves nothing.

## 4. Report

List findings by severity, each with file and line, the bug that would go unnoticed, and the assertion or fixture that would catch it. Before reporting a suggested test, confirm in the scratch copy that it passes on the real code and fails on the broken code.

Say which changes you tried and which tests caught them. If you could not run the tests, say so and mark the findings as unverified.

Report only. Edit tests when the user asks. Don't pad the report with praise or style nits.
