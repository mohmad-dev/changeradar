import type { ChangeFinding, DiffFile } from '../types.js';

const SOURCE_EXT_RE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i;
const TEST_FILE_RE = /(\.test\.|\.spec\.|__tests__|\/tests\/)/i;

const EXPORT_PATTERNS: Array<{ regex: RegExp; kind: string }> = [
  { regex: /^\s*export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\b/, kind: 'function' },
  { regex: /^\s*export\s+(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)\b/, kind: 'class' },
  { regex: /^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b/, kind: 'value' },
  { regex: /^\s*export\s+(?:type|interface|enum)\s+([A-Za-z_$][\w$]*)\b/, kind: 'type' },
];

function extractExportedSymbol(line: string): { name: string; kind: string } | null {
  for (const { regex, kind } of EXPORT_PATTERNS) {
    const match = regex.exec(line);
    if (match && match[1]) {
      return { name: match[1], kind };
    }
  }
  if (/^\s*export\s+default\b/.test(line)) {
    return { name: 'default', kind: 'default export' };
  }
  return null;
}

function getFilePath(file: DiffFile): string {
  return file.status === 'deleted' ? file.oldPath : file.newPath;
}

function analyzePackageContract(file: DiffFile): ChangeFinding[] {
  const findings: ChangeFinding[] = [];
  const removedKeys = new Map<string, number>();
  const addedKeys = new Set<string>();
  let oldNodeMajor: number | null = null;
  let newNodeMajor: number | null = null;

  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      const contractKey = /^\s*"(main|module|types|typings|bin|exports)"\s*:/.exec(line.content);
      if (contractKey && contractKey[1]) {
        if (line.type === 'del' && !removedKeys.has(contractKey[1])) {
          removedKeys.set(contractKey[1], line.oldLine ?? 1);
        } else if (line.type === 'add') {
          addedKeys.add(contractKey[1]);
        }
      }

      const exportSubpath = /^\s*"(\.[^"]*)"\s*:/.exec(line.content);
      if (exportSubpath && exportSubpath[1]) {
        const key = `exports[${exportSubpath[1]}]`;
        if (line.type === 'del' && !removedKeys.has(key)) {
          removedKeys.set(key, line.oldLine ?? 1);
        } else if (line.type === 'add') {
          addedKeys.add(key);
        }
      }

      const nodeEngine = /"node"\s*:\s*"[^0-9]*(\d+)/.exec(line.content);
      if (nodeEngine && nodeEngine[1]) {
        const major = Number(nodeEngine[1]);
        if (line.type === 'del') oldNodeMajor = major;
        if (line.type === 'add') newNodeMajor = major;
      }
    }
  }

  for (const [key, lineNo] of removedKeys.entries()) {
    if (!addedKeys.has(key)) {
      findings.push({
        ruleId: 'exports/package-contract',
        category: 'exports',
        severity: 'critical',
        breaking: true,
        file: getFilePath(file),
        line: lineNo,
        message: `Removed package entrypoint/export contract "${key}" in package.json.`,
        suggestion: 'Keep backward-compatible subpath alias or release a major SemVer bump.',
      });
    }
  }

  if (oldNodeMajor !== null && newNodeMajor !== null && newNodeMajor > oldNodeMajor) {
    findings.push({
      ruleId: 'exports/package-contract',
      category: 'exports',
      severity: 'high',
      breaking: true,
      file: getFilePath(file),
      message: `Minimum Node.js engine requirement bumped from >=${oldNodeMajor} to >=${newNodeMajor}.`,
      suggestion: 'Document dropped Node.js support in CHANGELOG and bump major version.',
    });
  }

  return findings;
}

export function checkExportsRules(file: DiffFile): ChangeFinding[] {
  const filePath = getFilePath(file);
  const findings: ChangeFinding[] = [];

  if (filePath === 'package.json' || filePath.endsWith('/package.json')) {
    findings.push(...analyzePackageContract(file));
    return findings;
  }

  if (!SOURCE_EXT_RE.test(filePath) || TEST_FILE_RE.test(filePath)) {
    return findings;
  }

  if (file.status === 'deleted' && /(^|\/)src\//.test(filePath)) {
    findings.push({
      ruleId: 'exports/deleted-public-module',
      category: 'exports',
      severity: 'high',
      breaking: true,
      file: filePath,
      line: 1,
      message: `Deleted source module "${filePath}" which may break downstream imports.`,
      suggestion: 'Re-export from an index barrel or deprecate before removing in a major release.',
    });
    return findings;
  }

  const removedExports = new Map<string, { kind: string; line: number }>();
  const addedExports = new Set<string>();

  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      const sym = extractExportedSymbol(line.content);
      if (!sym) continue;

      if (line.type === 'del') {
        if (!removedExports.has(sym.name)) {
          removedExports.set(sym.name, { kind: sym.kind, line: line.oldLine ?? 1 });
        }
      } else if (line.type === 'add') {
        addedExports.add(sym.name);
      }
    }
  }

  for (const [name, info] of removedExports.entries()) {
    if (!addedExports.has(name)) {
      findings.push({
        ruleId: 'exports/removed-symbol',
        category: 'exports',
        severity: 'high',
        breaking: true,
        file: filePath,
        line: info.line,
        message: `Removed exported ${info.kind} "${name}" from "${filePath}".`,
        suggestion: 'Keep a deprecated alias or bump major SemVer if removal is intentional.',
      });
    }
  }

  return findings;
}
