import { describe, expect, it } from 'vitest';
import { parseUnifiedDiff } from '../src/diff-parser.js';
import { checkEnvContractRules } from '../src/rules/env-contract.js';
import { checkMigrationRules } from '../src/rules/migrations.js';

describe('migrations and env contract rules', () => {
  it('flags destructive SQL and Laravel migration ops plus NOT NULL without DEFAULT', () => {
    const raw = [
      'diff --git a/database/migrations/2026_01_01_alter_users.sql b/database/migrations/2026_01_01_alter_users.sql',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/database/migrations/2026_01_01_alter_users.sql',
      '@@ -0,0 +1,3 @@',
      '+ALTER TABLE users DROP COLUMN legacy_token;',
      '+ALTER TABLE users ADD COLUMN tenant_id BIGINT NOT NULL;',
      '+ALTER TABLE users ADD COLUMN nickname TEXT NOT NULL DEFAULT \'\';',
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    const findings = checkMigrationRules(files[0]!);
    expect(findings.map((f) => f.ruleId)).toEqual([
      'migrations/destructive-op',
      'migrations/not-null-without-default',
    ]);
    expect(findings[0]?.breaking).toBe(true);
    expect(findings[0]?.severity).toBe('critical');
    expect(findings[1]?.severity).toBe('high');
  });

  it('flags Laravel Schema::dropIfExists and dropColumn', () => {
    const raw = [
      'diff --git a/database/migrations/2026_02_01_cleanup.php b/database/migrations/2026_02_01_cleanup.php',
      '--- a/database/migrations/2026_02_01_cleanup.php',
      '+++ b/database/migrations/2026_02_01_cleanup.php',
      '@@ -1,2 +1,3 @@',
      '+Schema::dropIfExists("old_logs");',
      '+$table->dropColumn("temp_flag");',
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    const findings = checkMigrationRules(files[0]!);
    expect(findings).toHaveLength(2);
    expect(findings.every((f) => f.ruleId === 'migrations/destructive-op')).toBe(true);
  });

  it('flags removed .env.example keys and empty newly added keys', () => {
    const raw = [
      'diff --git a/.env.example b/.env.example',
      '--- a/.env.example',
      '+++ b/.env.example',
      '@@ -1,3 +1,3 @@',
      '-OLD_API_KEY=demo',
      '+STRIPE_WEBHOOK_SECRET=',
      '+LOG_LEVEL=info',
    ].join('\n');

    const files = parseUnifiedDiff(raw);
    const findings = checkEnvContractRules(files[0]!);
    expect(findings.map((f) => f.ruleId)).toEqual([
      'env/removed-key',
      'env/added-required-key',
    ]);
    expect(findings[0]?.breaking).toBe(true);
    expect(findings[1]?.breaking).toBe(false);
  });
});
