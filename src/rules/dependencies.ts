import type { ChangeFinding, DiffFile } from '../types.js';

const LOCKFILES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'composer.lock',
]);

const DEP_LINE_RE = /^\s*"([^"]+)"\s*:\s*"([^"]+)"/;

function parseMajorVersion(spec: string): number | null {
  const match = /^[\^~>=<\s]*(\d+)\./.exec(spec.trim());
  return match && match[1] ? Number(match[1]) : null;
}

function isLockfile(filePath: string): boolean {
  const base = filePath.split('/').pop() ?? filePath;
  return LOCKFILES.has(base);
}

export function checkDependencyRules(files: DiffFile[]): ChangeFinding[] {
  const findings: ChangeFinding[] = [];
  const hasLockfileChange = files.some((f) => isLockfile(f.status === 'deleted' ? f.oldPath : f.newPath));

  for (const file of files) {
    const filePath = file.status === 'deleted' ? file.oldPath : file.newPath;
    if (filePath !== 'package.json' && !filePath.endsWith('/package.json')) {
      continue;
    }

    const removedDeps = new Map<string, { spec: string; line: number }>();
    const addedDeps = new Map<string, { spec: string; line: number }>();
    let inDepsSection = false;

    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        if (/"(dependencies|peerDependencies|devDependencies)"\s*:/.test(line.content)) {
          inDepsSection = true;
          continue;
        }
        if (inDepsSection && /^\s*\}/.test(line.content)) {
          inDepsSection = false;
          continue;
        }

        const depMatch = DEP_LINE_RE.exec(line.content);
        if (!depMatch || !depMatch[1] || !depMatch[2]) continue;

        const name = depMatch[1];
        const spec = depMatch[2];
        // Ignore non-dep metadata fields if hunk started mid-file
        if (
          ['name', 'version', 'description', 'license', 'main', 'module', 'types', 'type', 'author', 'homepage', 'node'].includes(
            name
          )
        ) {
          continue;
        }

        if (line.type === 'del') {
          removedDeps.set(name, { spec, line: line.oldLine ?? 1 });
        } else if (line.type === 'add') {
          addedDeps.set(name, { spec, line: line.newLine ?? 1 });
        }
      }
    }

    for (const [pkg, oldInfo] of removedDeps.entries()) {
      const newInfo = addedDeps.get(pkg);
      if (!newInfo) {
        findings.push({
          ruleId: 'deps/removed-dependency',
          category: 'dependencies',
          severity: 'medium',
          breaking: false,
          file: filePath,
          line: oldInfo.line,
          message: `Removed dependency "${pkg}" (${oldInfo.spec}) from ${filePath}.`,
          suggestion: 'Confirm no runtime imports or peer consumers rely on this package.',
        });
        continue;
      }

      const oldMajor = parseMajorVersion(oldInfo.spec);
      const newMajor = parseMajorVersion(newInfo.spec);
      if (oldMajor !== null && newMajor !== null && newMajor > oldMajor) {
        findings.push({
          ruleId: 'deps/major-upgrade',
          category: 'dependencies',
          severity: 'high',
          breaking: false,
          file: filePath,
          line: newInfo.line,
          message: `Major dependency upgrade "${pkg}": ${oldInfo.spec} -> ${newInfo.spec}.`,
          suggestion: 'Review upstream changelog for breaking API changes before merging.',
        });
      }
    }

    if ((removedDeps.size > 0 || addedDeps.size > 0) && !hasLockfileChange) {
      findings.push({
        ruleId: 'deps/lockfile-drift',
        category: 'dependencies',
        severity: 'medium',
        breaking: false,
        file: filePath,
        line: 1,
        message: `${filePath} dependencies changed without a corresponding lockfile update.`,
        suggestion: 'Run npm install / pnpm install / yarn install and commit the updated lockfile.',
      });
    }
  }

  return findings;
}
