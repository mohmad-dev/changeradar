import { describe, expect, it } from 'vitest';
import { analyzeDiff } from '../src/analyzer.js';

describe('analyzeDiff & SemVer recommendations', () => {
  it('recommends major bump and fails when failOn=breaking on breaking diff', () => {
    const raw = [
      'diff --git a/src/client.ts b/src/client.ts',
      '--- a/src/client.ts',
      '+++ b/src/client.ts',
      '@@ -1,2 +1,1 @@',
      '-export function connectV1() {}',
      '+export function connectV2() {}',
    ].join('\n');

    const report = analyzeDiff(raw);
    expect(report.breakingCount).toBe(1);
    expect(report.recommendedBump).toBe('major');
    expect(report.passed).toBe(false);
    expect(report.riskScore).toBe(15);
    expect(report.riskLevel).toBe('medium');
    expect(report.checklist.length).toBeGreaterThan(0);
  });

  it('recommends minor bump on new files or feat commits without breaking changes', () => {
    const raw = [
      'diff --git a/src/feature.ts b/src/feature.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/feature.ts',
      '@@ -0,0 +1,2 @@',
      '+export const newFeature = true;',
    ].join('\n');

    const report = analyzeDiff(raw, { commitSubjects: ['feat: add newFeature helper'] });
    expect(report.breakingCount).toBe(0);
    expect(report.recommendedBump).toBe('minor');
    expect(report.passed).toBe(true);
    expect(report.riskLevel).toBe('low');
  });

  it('respects rule overrides, ignore globs, and failOn thresholds', () => {
    const raw = [
      'diff --git a/dist/index.js b/dist/index.js',
      '--- a/dist/index.js',
      '+++ b/dist/index.js',
      '@@ -1 +1 @@',
      '-export const built = 1;',
      '+export const built = 2;',
      'diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml',
      '--- a/.github/workflows/ci.yml',
      '+++ b/.github/workflows/ci.yml',
      '@@ -1 +1,2 @@',
      '+name: CI',
    ].join('\n');

    const disabled = analyzeDiff(raw, {
      config: {
        rules: { 'security/ci-workflow-change': false },
      },
    });
    expect(disabled.filesChanged).toBe(1); // dist/index.js ignored by default
    expect(disabled.findings).toEqual([]);
    expect(disabled.passed).toBe(true);

    const strict = analyzeDiff(raw, { failOn: 'high' });
    expect(strict.passed).toBe(false);
  });
});
