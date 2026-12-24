import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/diff-parser.js';
import { checkExportsRules } from '../src/rules/exports.js';

describe('exports rules', () => {
  it('flags removed exported function/type/const and ignores renamed/re-added symbol', () => {
    const raw = [
      'diff --git a/src/api.ts b/src/api.ts',
      '--- a/src/api.ts',
      '+++ b/src/api.ts',
      '@@ -1,4 +1,4 @@',
      '-export async function fetchUsers() {}',
      '-export type UserRole = "admin" | "user";',
      '-export const KEEP_ME = 1;',
      '+export const KEEP_ME = 2;',
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    const findings = checkExportsRules(files[0]!);
    expect(findings.map((f) => f.ruleId)).toEqual(['exports/removed-symbol', 'exports/removed-symbol']);
    expect(findings[0]?.message).toContain('fetchUsers');
    expect(findings[1]?.message).toContain('UserRole');
    expect(findings.every((f) => f.breaking)).toBe(true);
  });

  it('flags deleted source module under src/ and skips test files', () => {
    const raw = [
      'diff --git a/src/legacy.ts b/src/legacy.ts',
      'deleted file mode 100644',
      '--- a/src/legacy.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-export const x = 1;',
      'diff --git a/tests/legacy.test.ts b/tests/legacy.test.ts',
      'deleted file mode 100644',
      '--- a/tests/legacy.test.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-export const y = 1;',
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    expect(checkExportsRules(files[0]!).map((f) => f.ruleId)).toEqual(['exports/deleted-public-module']);
    expect(checkExportsRules(files[1]!)).toEqual([]);
  });

  it('flags removed package.json entrypoints and bumped node engine major', () => {
    const raw = [
      'diff --git a/package.json b/package.json',
      '--- a/package.json',
      '+++ b/package.json',
      '@@ -5,6 +5,5 @@',
      '-  "main": "./dist/index.cjs",',
      '   "engines": {',
      '-    "node": ">=18"',
      '+    "node": ">=22"',
      '   }',
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    const findings = checkExportsRules(files[0]!);
    expect(findings).toHaveLength(2);
    expect(findings[0]?.severity).toBe('critical');
    expect(findings[1]?.message).toContain('>=18 to >=22');
  });
});
