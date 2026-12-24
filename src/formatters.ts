import { CHANGERADAR_VERSION } from './analyzer.js';
import type { ChangeFinding, OutputFormat, RadarReport, Severity } from './types.js';

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  bgRed: '\x1b[41m',
};

function paint(text: string, code: string, enabled: boolean): string {
  return enabled ? `${code}${text}${ANSI.reset}` : text;
}

function severityBadge(severity: Severity, color: boolean): string {
  switch (severity) {
    case 'critical':
      return paint(' CRITICAL ', `${ANSI.bold}${ANSI.bgRed}`, color);
    case 'high':
      return paint('HIGH    ', `${ANSI.bold}${ANSI.red}`, color);
    case 'medium':
      return paint('MEDIUM  ', `${ANSI.bold}${ANSI.yellow}`, color);
    case 'low':
      return paint('LOW     ', ANSI.cyan, color);
    case 'info':
      return paint('INFO    ', ANSI.dim, color);
  }
}

function formatPretty(report: RadarReport, color: boolean): string {
  const lines: string[] = [];
  lines.push(paint(`ChangeRadar v${CHANGERADAR_VERSION} — Release & Diff Risk Analyzer`, ANSI.bold, color));
  lines.push(
    paint(
      `Files: ${report.filesChanged} | +${report.additions} / -${report.deletions} | ` +
        `Risk: ${report.riskScore}/100 (${report.riskLevel.toUpperCase()}) | SemVer: ${report.recommendedBump}`,
      ANSI.dim,
      color
    )
  );
  lines.push('');

  if (report.findings.length === 0) {
    lines.push(paint('✓ No breaking changes or elevated release risks detected.', ANSI.green, color));
  } else {
    for (const f of report.findings) {
      const badge = severityBadge(f.severity, color);
      const loc = f.line ? `${f.file}:${f.line}` : f.file;
      const brk = f.breaking ? paint(' [BREAKING]', `${ANSI.bold}${ANSI.red}`, color) : '';
      lines.push(`${badge} ${paint(`[${f.ruleId}]`, ANSI.cyan, color)} ${paint(loc, ANSI.dim, color)}${brk}`);
      lines.push(`  ${f.message}`);
      if (f.suggestion) {
        lines.push(paint(`  -> Fix: ${f.suggestion}`, ANSI.dim, color));
      }
    }
  }

  if (report.checklist.length > 0) {
    lines.push('');
    lines.push(paint('Pre-Deploy Checklist:', ANSI.bold, color));
    for (const item of report.checklist) {
      lines.push(`  [ ] ${item}`);
    }
  }

  lines.push('');
  const status = report.passed
    ? paint('PASSED', `${ANSI.bold}${ANSI.green}`, color)
    : paint('FAILED', `${ANSI.bold}${ANSI.red}`, color);
  lines.push(
    `Result: ${status} | Breaking: ${report.breakingCount} | ` +
      `Critical: ${report.summary.critical}, High: ${report.summary.high}, Medium: ${report.summary.medium}, Low: ${report.summary.low}`
  );
  return lines.join('\n');
}

function formatMarkdown(report: RadarReport): string {
  const lines: string[] = [];
  const badge = report.passed ? 'PASSED' : 'FAILED';
  lines.push(`## ChangeRadar Impact Report (${badge})`);
  lines.push('');
  lines.push(`| Metric | Value |`);
  lines.push(`| :--- | :--- |`);
  lines.push(`| **Risk Score** | ${report.riskScore}/100 (${report.riskLevel.toUpperCase()}) |`);
  lines.push(`| **Recommended SemVer** | \`${report.recommendedBump}\` |`);
  lines.push(`| **Breaking Changes** | ${report.breakingCount} |`);
  lines.push(`| **Diff Footprint** | ${report.filesChanged} files (+${report.additions} / -${report.deletions}) |`);
  lines.push('');

  if (report.findings.length === 0) {
    lines.push('No breaking changes or high-risk diffs detected.');
  } else {
    lines.push('### Findings');
    lines.push('');
    lines.push('| Severity | Rule | Location | Breaking | Details |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    for (const f of report.findings) {
      const loc = f.line ? `\`${f.file}:${f.line}\`` : `\`${f.file}\``;
      const brk = f.breaking ? 'Yes' : 'No';
      const msg = f.message.replace(/\|/g, '\\|');
      lines.push(`| **${f.severity.toUpperCase()}** | \`${f.ruleId}\` | ${loc} | ${brk} | ${msg} |`);
    }
  }

  if (report.checklist.length > 0) {
    lines.push('');
    lines.push('### Release Checklist');
    lines.push('');
    for (const item of report.checklist) {
      lines.push(`- [ ] ${item}`);
    }
  }

  return lines.join('\n');
}

function formatGithub(report: RadarReport): string {
  const lines: string[] = [];
  for (const f of report.findings) {
    const level =
      f.severity === 'critical' || f.severity === 'high'
        ? 'error'
        : f.severity === 'medium'
          ? 'warning'
          : 'notice';
    const filePart = f.file !== '(diff)' ? `file=${f.file}` : '';
    const linePart = f.line ? `,line=${f.line}` : '';
    const meta = filePart ? ` ${filePart}${linePart}` : '';
    lines.push(`::${level}${meta}::[${f.ruleId}] ${f.message}`);
  }
  lines.push(
    `::notice::ChangeRadar summary — risk=${report.riskScore}/100 (${report.riskLevel}), bump=${report.recommendedBump}, breaking=${report.breakingCount}, passed=${report.passed}`
  );
  return lines.join('\n');
}

function mapSarifLevel(finding: ChangeFinding): 'error' | 'warning' | 'note' {
  if (finding.severity === 'critical' || finding.severity === 'high') return 'error';
  if (finding.severity === 'medium') return 'warning';
  return 'note';
}

function formatSarif(report: RadarReport): string {
  const rulesMap = new Map<string, { id: string; shortDescription: { text: string } }>();
  for (const f of report.findings) {
    if (!rulesMap.has(f.ruleId)) {
      rulesMap.set(f.ruleId, {
        id: f.ruleId,
        shortDescription: { text: f.ruleId },
      });
    }
  }

  const sarif = {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/main/sarif-2.1/schema/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'ChangeRadar',
            version: CHANGERADAR_VERSION,
            informationUri: 'https://github.com/mohmad-dev/changeradar',
            rules: Array.from(rulesMap.values()),
          },
        },
        results: report.findings.map((f) => ({
          ruleId: f.ruleId,
          level: mapSarifLevel(f),
          message: { text: f.suggestion ? `${f.message} Suggestion: ${f.suggestion}` : f.message },
          locations:
            f.file !== '(diff)'
              ? [
                  {
                    physicalLocation: {
                      artifactLocation: { uri: f.file },
                      region: { startLine: f.line ?? 1 },
                    },
                  },
                ]
              : [],
        })),
      },
    ],
  };

  return JSON.stringify(sarif, null, 2);
}

/**
 * Formats a RadarReport in pretty terminal text, JSON, Markdown PR comment, GitHub Actions annotations, or SARIF 2.1.0.
 */
export function formatReport(
  report: RadarReport,
  format: OutputFormat = 'pretty',
  options?: { color?: boolean }
): string {
  switch (format) {
    case 'json':
      return JSON.stringify(report, null, 2);
    case 'markdown':
      return formatMarkdown(report);
    case 'github':
      return formatGithub(report);
    case 'sarif':
      return formatSarif(report);
    case 'pretty':
    default:
      return formatPretty(report, options?.color ?? Boolean(process.stdout.isTTY));
  }
}
