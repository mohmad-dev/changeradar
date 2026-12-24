import fs from 'node:fs';
import path from 'node:path';
import type { RadarConfig } from './types.js';

export const DEFAULT_CONFIG: Required<RadarConfig> = {
  ignore: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/.git/**', '**/coverage/**'],
  failOn: 'breaking',
  rules: {},
  highRiskPaths: [],
  largeDiffThreshold: 500,
};

function globToRegex(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, '/').trim();
  let regex = '^';
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i] ?? '';
    if (ch === '*' && normalized[i + 1] === '*') {
      if (normalized[i + 2] === '/') {
        regex += '(?:.*/)?';
        i += 3;
      } else {
        regex += '.*';
        i += 2;
      }
      continue;
    }
    if (ch === '*') {
      regex += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      regex += '[^/]';
      i += 1;
      continue;
    }
    if ('^$.|+()[]{}\\'.includes(ch)) {
      regex += `\\${ch}`;
    } else {
      regex += ch;
    }
    i += 1;
  }
  regex += '$';
  return new RegExp(regex, 'i');
}

export function isIgnored(filePath: string, patterns: string[]): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return patterns.some((pattern) => globToRegex(pattern).test(normalized));
}

export function loadConfig(cwd: string, explicitPath?: string): Required<RadarConfig> {
  const targetPath = explicitPath
    ? path.resolve(cwd, explicitPath)
    : path.join(cwd, 'changeradar.config.json');

  if (!fs.existsSync(targetPath)) {
    return { ...DEFAULT_CONFIG };
  }

  const raw = fs.readFileSync(targetPath, 'utf8');
  const parsed = JSON.parse(raw) as RadarConfig;

  return {
    ignore: parsed.ignore ?? [...DEFAULT_CONFIG.ignore],
    failOn: parsed.failOn ?? DEFAULT_CONFIG.failOn,
    rules: parsed.rules ?? {},
    highRiskPaths: parsed.highRiskPaths ?? [],
    largeDiffThreshold: parsed.largeDiffThreshold ?? DEFAULT_CONFIG.largeDiffThreshold,
  };
}

export function createDefaultConfigContent(): string {
  const sample: RadarConfig = {
    ignore: ['**/node_modules/**', '**/dist/**', '**/*.snap'],
    failOn: 'breaking',
    largeDiffThreshold: 500,
    highRiskPaths: ['src/auth/**', 'src/billing/**', 'database/migrations/**'],
    rules: {
      'blast-radius/large-diff': 'medium',
    },
  };
  return `${JSON.stringify(sample, null, 2)}\n`;
}
