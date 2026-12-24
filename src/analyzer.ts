import { DEFAULT_CONFIG, isIgnored, loadConfig } from './config.js';
import { getGitCommitSubjects, getGitDiff, parseUnifiedDiff } from './diff-parser.js';
import { checkDependencyRules } from './rules/dependencies.js';
import { checkEnvContractRules } from './rules/env-contract.js';
import { checkExportsRules } from './rules/exports.js';
import { checkMigrationRules } from './rules/migrations.js';
import { checkOpenApiRules } from './rules/openapi.js';
import { checkSecurityAndBlastRadius } from './rules/security-surface.js';
import type {
  AnalyzeOptions,
  ChangeFinding,
  DiffFile,
  FailOnLevel,
  RadarConfig,
  RadarReport,
  RepoAnalyzeOptions,
  RiskLevel,
  SemverBump,
  Severity,
  SeveritySummary,
} from './types.js';

export const CHANGERADAR_VERSION = '1.0.0';

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};

const SEVERITY_WEIGHT: Record<Severity, number> = {
  critical: 30,
  high: 15,
  medium: 7,
  low: 3,
  info: 1,
};

function mergeConfig(custom?: RadarConfig): Required<RadarConfig> {
  return {
    ignore: custom?.ignore ?? [...DEFAULT_CONFIG.ignore],
    failOn: custom?.failOn ?? DEFAULT_CONFIG.failOn,
    rules: custom?.rules ?? {},
    highRiskPaths: custom?.highRiskPaths ?? [],
    largeDiffThreshold: custom?.largeDiffThreshold ?? DEFAULT_CONFIG.largeDiffThreshold,
  };
}

function applyRuleOverrides(
  findings: ChangeFinding[],
  ruleOverrides: Record<string, boolean | Severity>
): ChangeFinding[] {
  const out: ChangeFinding[] = [];
  for (const finding of findings) {
    const override = ruleOverrides[finding.ruleId];
    if (override === false) {
      continue;
    }
    if (typeof override === 'string') {
      out.push({ ...finding, severity: override });
      continue;
    }
    out.push(finding);
  }
  return out;
}

function summarizeFindings(findings: ChangeFinding[]): SeveritySummary {
  const summary: SeveritySummary = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) {
    summary[f.severity] += 1;
  }
  return summary;
}

function computeRiskScore(summary: SeveritySummary, totalChurn: number, largeThreshold: number): number {
  let score =
    summary.critical * SEVERITY_WEIGHT.critical +
    summary.high * SEVERITY_WEIGHT.high +
    summary.medium * SEVERITY_WEIGHT.medium +
    summary.low * SEVERITY_WEIGHT.low +
    summary.info * SEVERITY_WEIGHT.info;

  if (totalChurn > largeThreshold) {
    score += 10;
  }
  return Math.min(100, score);
}

function resolveRiskLevel(score: number): RiskLevel {
  if (score >= 70) return 'critical';
  if (score >= 40) return 'high';
  if (score >= 15) return 'medium';
  return 'low';
}

function resolveRecommendedBump(
  files: DiffFile[],
  breakingCount: number,
  commitSubjects: string[]
): SemverBump {
  if (
    breakingCount > 0 ||
    commitSubjects.some((s) => /^[a-z]+(?:\([^)]+\))?!:/.test(s) || /BREAKING CHANGE/i.test(s))
  ) {
    return 'major';
  }

  if (
    files.some((f) => f.status === 'added') ||
    commitSubjects.some((s) => /^feat(?:\([^)]+\))?:/.test(s))
  ) {
    return 'minor';
  }

  if (files.length > 0) {
    return 'patch';
  }

  return 'none';
}

function evaluatePassed(
  findings: ChangeFinding[],
  breakingCount: number,
  failOn: FailOnLevel
): boolean {
  if (failOn === 'none') return true;
  if (failOn === 'breaking') return breakingCount === 0;

  const minRank = SEVERITY_RANK[failOn];
  return !findings.some((f) => SEVERITY_RANK[f.severity] >= minRank);
}

function buildChecklist(findings: ChangeFinding[], recommendedBump: SemverBump): string[] {
  const items = new Set<string>();

  if (findings.some((f) => f.category === 'migrations')) {
    items.add('Verify database migration rollback plan and run against a staging snapshot.');
  }
  if (findings.some((f) => f.category === 'env')) {
    items.add('Sync updated .env variables across staging, production, and CI secrets.');
  }
  if (findings.some((f) => f.category === 'exports' || f.category === 'openapi')) {
    items.add('Update CHANGELOG, API docs, and consumer migration notes for contract changes.');
  }
  if (findings.some((f) => f.category === 'dependencies')) {
    items.add('Review upgraded dependency changelogs and verify lockfile integrity.');
  }
  if (findings.some((f) => f.category === 'security')) {
    items.add('Perform security-focused peer review on CI workflow, auth, or infra changes.');
  }
  if (recommendedBump === 'major') {
    items.add('Confirm major SemVer release bump is intentional before publishing.');
  }

  return Array.from(items);
}

/**
 * Analyzes raw unified Git diff text and produces a complete ChangeRadar risk & impact report.
 */
export function analyzeDiff(rawDiff: string, options: AnalyzeOptions = {}): RadarReport {
  const config = mergeConfig(options.config);
  const failOn = options.failOn ?? config.failOn;
  const parsedFiles = parseUnifiedDiff(rawDiff);
  const files = parsedFiles.filter((file) => {
    const target = file.status === 'deleted' ? file.oldPath : file.newPath;
    return !isIgnored(target, config.ignore);
  });

  const rawFindings: ChangeFinding[] = [];
  for (const file of files) {
    rawFindings.push(...checkExportsRules(file));
    rawFindings.push(...checkMigrationRules(file));
    rawFindings.push(...checkEnvContractRules(file));
    rawFindings.push(...checkOpenApiRules(file));
  }
  rawFindings.push(...checkDependencyRules(files));
  rawFindings.push(...checkSecurityAndBlastRadius(files, config));

  const findings = applyRuleOverrides(rawFindings, config.rules).sort(
    (a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]
  );

  const additions = files.reduce((acc, f) => acc + f.additions, 0);
  const deletions = files.reduce((acc, f) => acc + f.deletions, 0);
  const breakingCount = findings.filter((f) => f.breaking).length;
  const summary = summarizeFindings(findings);
  const riskScore = computeRiskScore(summary, additions + deletions, config.largeDiffThreshold);
  const riskLevel = resolveRiskLevel(riskScore);
  const recommendedBump = resolveRecommendedBump(
    files,
    breakingCount,
    options.commitSubjects ?? []
  );
  const passed = evaluatePassed(findings, breakingCount, failOn);
  const checklist = buildChecklist(findings, recommendedBump);

  return {
    version: CHANGERADAR_VERSION,
    base: options.base,
    head: options.head,
    filesChanged: files.length,
    additions,
    deletions,
    riskScore,
    riskLevel,
    recommendedBump,
    breakingCount,
    summary,
    findings,
    passed,
    checklist,
  };
}

/**
 * Analyzes a local Git repository working tree or ref range using changeradar.config.json if present.
 */
export function analyzeRepo(options: RepoAnalyzeOptions = {}): RadarReport {
  const cwd = options.cwd ?? process.cwd();
  const config = loadConfig(cwd, options.configPath);
  const rawDiff = getGitDiff(cwd, {
    base: options.base,
    head: options.head,
    staged: options.staged,
  });
  const commitSubjects = options.staged
    ? []
    : getGitCommitSubjects(cwd, options.base, options.head);

  return analyzeDiff(rawDiff, {
    base: options.base,
    head: options.head,
    commitSubjects,
    config,
    failOn: options.failOn,
  });
}
