import type { ChangeFinding, DiffFile } from '../types.js';

const ENV_CONTRACT_RE = /(?:^|\/)\.env\.(example|template|sample|dist)$/i;
const ENV_ASSIGN_RE = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=(.*)$/;

export function checkEnvContractRules(file: DiffFile): ChangeFinding[] {
  const filePath = file.status === 'deleted' ? file.oldPath : file.newPath;
  if (!ENV_CONTRACT_RE.test(filePath)) {
    return [];
  }

  const findings: ChangeFinding[] = [];
  const removedKeys = new Map<string, number>();
  const addedKeys = new Map<string, { value: string; line: number }>();

  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.content.trim().startsWith('#')) continue;
      const match = ENV_ASSIGN_RE.exec(line.content);
      if (!match || !match[1]) continue;

      const key = match[1];
      const value = (match[2] ?? '').trim();

      if (line.type === 'del') {
        if (!removedKeys.has(key)) {
          removedKeys.set(key, line.oldLine ?? 1);
        }
      } else if (line.type === 'add') {
        addedKeys.set(key, { value, line: line.newLine ?? 1 });
      }
    }
  }

  for (const [key, lineNo] of removedKeys.entries()) {
    if (!addedKeys.has(key)) {
      findings.push({
        ruleId: 'env/removed-key',
        category: 'env',
        severity: 'high',
        breaking: true,
        file: filePath,
        line: lineNo,
        message: `Removed environment variable "${key}" from ${filePath}.`,
        suggestion: 'Verify runtime config loaders and deployment secrets no longer depend on this key.',
      });
    }
  }

  for (const [key, info] of addedKeys.entries()) {
    if (!removedKeys.has(key) && info.value === '') {
      findings.push({
        ruleId: 'env/added-required-key',
        category: 'env',
        severity: 'medium',
        breaking: false,
        file: filePath,
        line: info.line,
        message: `New empty environment variable "${key}" added to ${filePath}.`,
        suggestion: `Provision "${key}" in staging, production, and CI secrets before deploying.`,
      });
    }
  }

  return findings;
}
