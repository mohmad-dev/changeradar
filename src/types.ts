export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export type SemverBump = 'major' | 'minor' | 'patch' | 'none';

export type OutputFormat = 'pretty' | 'json' | 'markdown' | 'github' | 'sarif';

export type FailOnLevel = 'breaking' | 'critical' | 'high' | 'medium' | 'low' | 'none';

export type FindingCategory =
  | 'exports'
  | 'migrations'
  | 'env'
  | 'openapi'
  | 'dependencies'
  | 'security'
  | 'blast-radius';

export type DiffLineType = 'add' | 'del' | 'context';

export interface DiffLine {
  type: DiffLineType;
  content: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  header: string;
  lines: DiffLine[];
}

export type DiffFileStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export interface DiffFile {
  oldPath: string;
  newPath: string;
  status: DiffFileStatus;
  isBinary: boolean;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

export interface ChangeFinding {
  ruleId: string;
  category: FindingCategory;
  severity: Severity;
  breaking: boolean;
  file: string;
  line?: number;
  message: string;
  suggestion?: string;
}

export interface RadarConfig {
  ignore?: string[];
  failOn?: FailOnLevel;
  rules?: Record<string, boolean | Severity>;
  highRiskPaths?: string[];
  largeDiffThreshold?: number;
}

export interface SeveritySummary {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
}

export interface RadarReport {
  version: string;
  base?: string;
  head?: string;
  filesChanged: number;
  additions: number;
  deletions: number;
  riskScore: number;
  riskLevel: RiskLevel;
  recommendedBump: SemverBump;
  breakingCount: number;
  summary: SeveritySummary;
  findings: ChangeFinding[];
  passed: boolean;
  checklist: string[];
}

export interface AnalyzeOptions {
  base?: string;
  head?: string;
  commitSubjects?: string[];
  config?: RadarConfig;
  failOn?: FailOnLevel;
}

export interface RepoAnalyzeOptions {
  cwd?: string;
  base?: string;
  head?: string;
  staged?: boolean;
  configPath?: string;
  failOn?: FailOnLevel;
}
