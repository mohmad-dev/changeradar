import { execFileSync } from 'node:child_process';
import type { DiffFile, DiffHunk } from './types.js';

function stripDiffPrefix(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/^"|"$/g, '');
  if (trimmed === '/dev/null') return '/dev/null';
  if (trimmed.startsWith('a/') || trimmed.startsWith('b/')) {
    return trimmed.slice(2);
  }
  return trimmed;
}

function parseDiffHeaderPaths(line: string): { oldPath: string; newPath: string } {
  const rest = line.slice('diff --git '.length);
  const quotedMatch = /^"a\/(.+?)"\s+"b\/(.+?)"$/.exec(rest);
  if (quotedMatch && quotedMatch[1] && quotedMatch[2]) {
    return { oldPath: quotedMatch[1], newPath: quotedMatch[2] };
  }

  const parts = rest.split(/\s+b\//);
  if (parts.length === 2 && parts[0] !== undefined && parts[1] !== undefined) {
    return {
      oldPath: stripDiffPrefix(parts[0]),
      newPath: parts[1].trim(),
    };
  }

  const tokens = rest.split(/\s+/);
  return {
    oldPath: stripDiffPrefix(tokens[0] ?? ''),
    newPath: stripDiffPrefix(tokens[1] ?? tokens[0] ?? ''),
  };
}

/**
 * Parses a unified Git diff into structured file and hunk entries with exact line tracking.
 */
export function parseUnifiedDiff(rawDiff: string): DiffFile[] {
  if (!rawDiff || !rawDiff.trim()) {
    return [];
  }

  const lines = rawDiff.replace(/\r\n/g, '\n').split('\n');
  const files: DiffFile[] = [];
  let currentFile: DiffFile | null = null;
  let currentHunk: DiffHunk | null = null;
  let oldCursor = 0;
  let newCursor = 0;

  const flushHunk = (): void => {
    if (currentFile && currentHunk) {
      currentFile.hunks.push(currentHunk);
      currentHunk = null;
    }
  };

  const flushFile = (): void => {
    flushHunk();
    if (currentFile) {
      files.push(currentFile);
      currentFile = null;
    }
  };

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      flushFile();
      const { oldPath, newPath } = parseDiffHeaderPaths(line);
      currentFile = {
        oldPath,
        newPath,
        status: 'modified',
        isBinary: false,
        additions: 0,
        deletions: 0,
        hunks: [],
      };
      continue;
    }

    if (!currentFile) {
      continue;
    }

    if (line.startsWith('new file mode ')) {
      currentFile.status = 'added';
      continue;
    }
    if (line.startsWith('deleted file mode ')) {
      currentFile.status = 'deleted';
      continue;
    }
    if (line.startsWith('rename from ')) {
      currentFile.status = 'renamed';
      currentFile.oldPath = line.slice('rename from '.length).trim();
      continue;
    }
    if (line.startsWith('rename to ')) {
      currentFile.status = 'renamed';
      currentFile.newPath = line.slice('rename to '.length).trim();
      continue;
    }
    if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      currentFile.isBinary = true;
      continue;
    }
    if (line.startsWith('--- ')) {
      const p = stripDiffPrefix(line.slice(4));
      if (p === '/dev/null') currentFile.status = 'added';
      else if (currentFile.status === 'modified') currentFile.oldPath = p;
      continue;
    }
    if (line.startsWith('+++ ')) {
      const p = stripDiffPrefix(line.slice(4));
      if (p === '/dev/null') currentFile.status = 'deleted';
      else currentFile.newPath = p;
      continue;
    }

    const hunkMatch = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/.exec(line);
    if (hunkMatch) {
      flushHunk();
      const oldStart = Number(hunkMatch[1] ?? '0');
      const oldCount = hunkMatch[2] !== undefined ? Number(hunkMatch[2]) : 1;
      const newStart = Number(hunkMatch[3] ?? '0');
      const newCount = hunkMatch[4] !== undefined ? Number(hunkMatch[4]) : 1;
      oldCursor = oldStart;
      newCursor = newStart;
      currentHunk = {
        oldStart,
        oldCount,
        newStart,
        newCount,
        header: (hunkMatch[5] ?? '').trim(),
        lines: [],
      };
      continue;
    }

    if (!currentHunk) {
      continue;
    }

    if (line.startsWith('+') && !line.startsWith('+++')) {
      currentFile.additions += 1;
      currentHunk.lines.push({
        type: 'add',
        content: line.slice(1),
        newLine: newCursor,
      });
      newCursor += 1;
    } else if (line.startsWith('-') && !line.startsWith('---')) {
      currentFile.deletions += 1;
      currentHunk.lines.push({
        type: 'del',
        content: line.slice(1),
        oldLine: oldCursor,
      });
      oldCursor += 1;
    } else if (line.startsWith(' ')) {
      currentHunk.lines.push({
        type: 'context',
        content: line.slice(1),
        oldLine: oldCursor,
        newLine: newCursor,
      });
      oldCursor += 1;
      newCursor += 1;
    }
  }

  flushFile();
  return files;
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function hasCommit(cwd: string, ref: string): boolean {
  try {
    runGit(cwd, ['rev-parse', '--verify', ref]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Extracts unified git diff text for a repository using safe execFileSync invocations.
 */
export function getGitDiff(
  cwd: string,
  options: { base?: string; head?: string; staged?: boolean } = {}
): string {
  if (options.staged) {
    return runGit(cwd, ['diff', '--cached', '--no-color', '--unified=3']);
  }

  if (options.base && options.head) {
    return runGit(cwd, ['diff', '--no-color', '--unified=3', `${options.base}..${options.head}`]);
  }

  if (options.base) {
    return runGit(cwd, ['diff', '--no-color', '--unified=3', options.base]);
  }

  // Default: prefer working tree + staged diff if dirty; otherwise compare HEAD~1..HEAD
  const worktree = runGit(cwd, ['diff', '--no-color', '--unified=3', 'HEAD']);
  if (worktree.trim().length > 0) {
    return worktree;
  }

  if (hasCommit(cwd, 'HEAD~1')) {
    return runGit(cwd, ['diff', '--no-color', '--unified=3', 'HEAD~1..HEAD']);
  }

  if (hasCommit(cwd, 'HEAD')) {
    return runGit(cwd, ['show', '--format=', '--no-color', '--unified=3', 'HEAD']);
  }

  return '';
}

/**
 * Reads commit subjects in the analyzed range for Conventional Commit SemVer signals.
 */
export function getGitCommitSubjects(cwd: string, base?: string, head?: string): string[] {
  try {
    const args = ['log', '--format=%s'];
    if (base && head) {
      args.push(`${base}..${head}`);
    } else if (base) {
      args.push(`${base}..HEAD`);
    } else if (hasCommit(cwd, 'HEAD~1')) {
      args.push('HEAD~1..HEAD');
    } else {
      args.push('-n', '1');
    }
    const output = runGit(cwd, args);
    return output
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}
