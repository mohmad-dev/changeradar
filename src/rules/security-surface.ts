import { isIgnored } from '../config.js';
import type { ChangeFinding, DiffFile, RadarConfig } from '../types.js';

const CI_WORKFLOW_RE = /^\.github\/workflows\/.+\.ya?ml$/i;
const AUTH_INFRA_RE =
  /(^|\/)(auth|security|middleware|rbac|permission|policy|policies|session|jwt|oauth|dockerfile|docker-compose)/i;

export function checkSecurityAndBlastRadius(
  files: DiffFile[],
  config: Required<RadarConfig>
): ChangeFinding[] {
  const findings: ChangeFinding[] = [];
  let totalChangedLines = 0;

  for (const file of files) {
    const filePath = file.status === 'deleted' ? file.oldPath : file.newPath;
    totalChangedLines += file.additions + file.deletions;

    if (CI_WORKFLOW_RE.test(filePath)) {
      findings.push({
        ruleId: 'security/ci-workflow-change',
        category: 'security',
        severity: 'high',
        breaking: false,
        file: filePath,
        line: 1,
        message: `CI/CD workflow modified: "${filePath}".`,
        suggestion: 'Audit workflow permissions, secrets exposure, and third-party action pins.',
      });
      continue;
    }

    const matchesCustomPath =
      config.highRiskPaths.length > 0 && isIgnored(filePath, config.highRiskPaths);
    if (AUTH_INFRA_RE.test(filePath) || matchesCustomPath) {
      findings.push({
        ruleId: 'security/auth-or-infra-change',
        category: 'security',
        severity: 'medium',
        breaking: false,
        file: filePath,
        line: 1,
        message: `High-sensitivity auth/security/infra file changed: "${filePath}".`,
        suggestion: 'Require security-focused code review and authorization regression tests.',
      });
    }
  }

  const threshold = config.largeDiffThreshold;
  if (totalChangedLines > threshold || files.length >= 20) {
    findings.push({
      ruleId: 'blast-radius/large-diff',
      category: 'blast-radius',
      severity: 'medium',
      breaking: false,
      file: '(diff)',
      message: `Large blast radius: ${files.length} files changed, ${totalChangedLines} total changed lines (threshold: ${threshold}).`,
      suggestion: 'Consider splitting PR into smaller reviewable increments.',
    });
  }

  return findings;
}
