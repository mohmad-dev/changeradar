import type { ChangeFinding, DiffFile } from '../types.js';

const MIGRATION_FILE_RE = /(\.sql$|migrations?\/|prisma\/migrations|database\/migrations)/i;

const DESTRUCTIVE_PATTERNS: Array<{ regex: RegExp; label: string }> = [
  { regex: /\bDROP\s+TABLE\b/i, label: 'DROP TABLE' },
  { regex: /\bDROP\s+COLUMN\b/i, label: 'DROP COLUMN' },
  { regex: /\bTRUNCATE\s+(?:TABLE\s+)?\w+/i, label: 'TRUNCATE' },
  { regex: /\bALTER\s+COLUMN\b.*\bTYPE\b/i, label: 'ALTER COLUMN TYPE' },
  { regex: /->dropColumn\s*\(/i, label: 'Laravel dropColumn()' },
  { regex: /Schema::drop(?:IfExists)?\s*\(/i, label: 'Laravel Schema::drop()' },
  { regex: /->renameColumn\s*\(/i, label: 'Laravel renameColumn()' },
];

export function checkMigrationRules(file: DiffFile): ChangeFinding[] {
  const filePath = file.status === 'deleted' ? file.oldPath : file.newPath;
  if (!MIGRATION_FILE_RE.test(filePath)) {
    return [];
  }

  const findings: ChangeFinding[] = [];

  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.type !== 'add') continue;

      for (const pattern of DESTRUCTIVE_PATTERNS) {
        if (pattern.regex.test(line.content)) {
          findings.push({
            ruleId: 'migrations/destructive-op',
            category: 'migrations',
            severity: 'critical',
            breaking: true,
            file: filePath,
            line: line.newLine ?? 1,
            message: `Destructive database migration operation detected (${pattern.label}).`,
            suggestion:
              'Ensure zero-downtime expand/contract migration and verify rollback backup before deploy.',
          });
        }
      }

      if (/\bADD\s+COLUMN\b/i.test(line.content) && /\bNOT\s+NULL\b/i.test(line.content) && !/\bDEFAULT\b/i.test(line.content)) {
        findings.push({
          ruleId: 'migrations/not-null-without-default',
          category: 'migrations',
          severity: 'high',
          breaking: false,
          file: filePath,
          line: line.newLine ?? 1,
          message: 'ADD COLUMN ... NOT NULL without DEFAULT may fail on non-empty tables.',
          suggestion: 'Add a DEFAULT value or backfill in two steps before applying NOT NULL.',
        });
      }
    }
  }

  return findings;
}
