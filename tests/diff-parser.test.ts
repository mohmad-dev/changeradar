import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/diff-parser.js';

describe('parseUnifiedDiff', () => {
  it('returns empty array for empty diff', () => {
    expect(parseUnifiedDiff('')).toEqual([]);
    expect(parseUnifiedDiff('   \n  ')).toEqual([]);
  });

  it('parses modified, added, deleted, and renamed files with exact line numbers', () => {
    const raw = [
      'diff --git a/src/math.ts b/src/math.ts',
      'index 1111111..2222222 100644',
      '--- a/src/math.ts',
      '+++ b/src/math.ts',
      '@@ -10,3 +10,3 @@ export function helper() {',
      ' export const a = 1;',
      '-export function sum(x: number) { return x; }',
      '+export function total(x: number) { return x; }',
      ' export const b = 2;',
      'diff --git a/src/new.ts b/src/new.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/new.ts',
      '@@ -0,0 +1,2 @@',
      '+export const hello = "world";',
      '+export const bye = "world";',
      'diff --git a/src/old.ts b/src/old.ts',
      'deleted file mode 100644',
      '--- a/src/old.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-export const legacy = true;',
      'diff --git a/src/a.ts b/src/b.ts',
      'similarity index 95%',
      'rename from src/a.ts',
      'rename to src/b.ts',
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    expect(files).toHaveLength(4);

    expect(files[0]?.status).toBe('modified');
    expect(files[0]?.additions).toBe(1);
    expect(files[0]?.deletions).toBe(1);
    expect(files[0]?.hunks[0]?.lines[1]).toEqual({
      type: 'del',
      content: 'export function sum(x: number) { return x; }',
      oldLine: 11,
    });
    expect(files[0]?.hunks[0]?.lines[2]).toEqual({
      type: 'add',
      content: 'export function total(x: number) { return x; }',
      newLine: 11,
    });

    expect(files[1]?.status).toBe('added');
    expect(files[1]?.additions).toBe(2);

    expect(files[2]?.status).toBe('deleted');
    expect(files[2]?.deletions).toBe(1);

    expect(files[3]?.status).toBe('renamed');
    expect(files[3]?.oldPath).toBe('src/a.ts');
    expect(files[3]?.newPath).toBe('src/b.ts');
  });

  it('handles binary file markers safely', () => {
    const raw = [
      'diff --git a/logo.png b/logo.png',
      'new file mode 100644',
      'Binary files /dev/null and b/logo.png differ',
    ].join('\n');
    const files = parseUnifiedDiff(raw);
    expect(files).toHaveLength(1);
    expect(files[0]?.isBinary).toBe(true);
    expect(files[0]?.hunks).toEqual([]);
  });
});
