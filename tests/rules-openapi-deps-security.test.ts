import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/config.js';
import { parseUnifiedDiff } from '../src/diff-parser.js';
import { checkDependencyRules } from '../src/rules/dependencies.js';
import { checkOpenApiRules } from '../src/rules/openapi.js';
import { checkSecurityAndBlastRadius } from '../src/rules/security-surface.js';

describe('openapi, dependency, and security surface rules', () => {
  it('flags removed OpenAPI endpoint and newly added required schema field', () => {
    const raw = [
      'diff --git a/openapi.yaml b/openapi.yaml',
      '--- a/openapi.yaml',
      '+++ b/openapi.yaml',
      '@@ -10,5 +10,7 @@ paths:',
      '-  /v1/legacy:',
      '-    get:',
      '+  /v2/users:',
      '+    required:',
      '+      - phoneNumber',
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    const findings = checkOpenApiRules(files[0]!);
    expect(findings.map((f) => f.ruleId)).toContain('openapi/removed-endpoint');
    expect(findings.map((f) => f.ruleId)).toContain('openapi/new-required-field');
  });

  it('flags major dependency upgrade, removed dependency, and lockfile drift', () => {
    const raw = [
      'diff --git a/package.json b/package.json',
      '--- a/package.json',
      '+++ b/package.json',
      '@@ -10,4 +10,3 @@',
      '   "dependencies": {',
      '-    "zod": "^3.23.0",',
      '+    "zod": "^4.0.0",',
      '-    "lodash": "^4.17.21"',
      '   }',
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    const findings = checkDependencyRules(files);
    const ids = findings.map((f) => f.ruleId);
    expect(ids).toContain('deps/major-upgrade');
    expect(ids).toContain('deps/removed-dependency');
    expect(ids).toContain('deps/lockfile-drift');
  });

  it('flags CI workflow edits, auth changes, and large blast radius', () => {
    const bigLines = Array.from({ length: 12 }, (_, idx) => `+const x${idx} = ${idx};`).join('\n');
    const raw = [
      'diff --git a/.github/workflows/deploy.yml b/.github/workflows/deploy.yml',
      '--- a/.github/workflows/deploy.yml',
      '+++ b/.github/workflows/deploy.yml',
      '@@ -1 +1,2 @@',
      '+permissions: write-all',
      'diff --git a/src/auth/jwt.ts b/src/auth/jwt.ts',
      '--- a/src/auth/jwt.ts',
      '+++ b/src/auth/jwt.ts',
      '@@ -1 +1,13 @@',
      bigLines,
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    const findings = checkSecurityAndBlastRadius(files, {
      ...DEFAULT_CONFIG,
      largeDiffThreshold: 10,
    });
    expect(findings.map((f) => f.ruleId)).toEqual([
      'security/ci-workflow-change',
      'security/auth-or-infra-change',
      'blast-radius/large-diff',
    ]);
  });
});
