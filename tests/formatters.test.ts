import { describe, expect, it } from 'vitest';
import { analyzeDiff } from '../src/analyzer.js';
import { formatReport } from '../src/formatters.js';

describe('formatReport', () => {
  const sampleDiff = [
    'diff --git a/database/migrations/001.sql b/database/migrations/001.sql',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/database/migrations/001.sql',
    '@@ -0,0 +1 @@',
    '+DROP TABLE sessions;',
  ].join('\n');

  it('renders pretty, json, markdown, github, and valid SARIF 2.1.0 outputs', () => {
    const report = analyzeDiff(sampleDiff);

    const pretty = formatReport(report, 'pretty', { color: false });
    expect(pretty).toContain('ChangeRadar v1.0.0');
    expect(pretty).toContain('migrations/destructive-op');
    expect(pretty).toContain('FAILED');

    const json = JSON.parse(formatReport(report, 'json'));
    expect(json.breakingCount).toBe(1);
    expect(json.recommendedBump).toBe('major');

    const md = formatReport(report, 'markdown');
    expect(md).toContain('## ChangeRadar Impact Report (FAILED)');
    expect(md).toContain('| **Recommended SemVer** | `major` |');

    const gh = formatReport(report, 'github');
    expect(gh).toContain('::error file=database/migrations/001.sql,line=1::[migrations/destructive-op]');

    const sarif = JSON.parse(formatReport(report, 'sarif'));
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs[0].tool.driver.name).toBe('ChangeRadar');
    expect(sarif.runs[0].results[0].ruleId).toBe('migrations/destructive-op');
  });
});
