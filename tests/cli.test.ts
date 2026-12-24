import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const CLI_TS = path.resolve('src/cli.ts');
const TSX_BIN = path.resolve('node_modules/vitest/vitest.mjs');

function runCliWithNodeImport(args: string[], cwd: string): { status: number; stdout: string; stderr: string } {
  // Execute built or tsx? Run via node --experimental-strip-types if available, or import dist/cli.js if built;
  // Instead, invoke vitest/node directly via tsx/esbuild isn't needed if we spawn tsx/tsup? Wait: Node 22 supports --experimental-strip-types, or we can run against src via vite-node? Even simpler: build or use node? Let's check node version.
  try {
    const stdout = execFileSync(process.execPath, [path.resolve('dist/cli.js'), ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '' };
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: e.status ?? 1,
      stdout: e.stdout ?? '',
      stderr: e.stderr ?? '',
    };
  }
}

void CLI_TS;
void TSX_BIN;

describe('CLI integration (init, analyze, summary, exit codes)', () => {
  const tmpDirs: string[] = [];

  afterEach(() => {
    for (const dir of tmpDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tmpDirs.length = 0;
  });

  it('supports --version, --help, init, and analyze --diff-file with proper exit codes', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'changeradar-cli-'));
    tmpDirs.push(tmp);

    // Ensure dist/cli.js exists before running integration test (built in prepublish/CI; fallback check)
    if (!fs.existsSync(path.resolve('dist/cli.js'))) {
      execFileSync('npm', ['run', 'build'], { cwd: process.cwd(), shell: true });
    }

    const ver = runCliWithNodeImport(['--version'], tmp);
    expect(ver.status).toBe(0);
    expect(ver.stdout.trim()).toBe('1.0.0');

    const help = runCliWithNodeImport(['--help'], tmp);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('Usage:');

    const init = runCliWithNodeImport(['init'], tmp);
    expect(init.status).toBe(0);
    expect(fs.existsSync(path.join(tmp, 'changeradar.config.json'))).toBe(true);

    const patchPath = path.join(tmp, 'breaking.patch');
    fs.writeFileSync(
      patchPath,
      [
        'diff --git a/src/index.ts b/src/index.ts',
        '--- a/src/index.ts',
        '+++ b/src/index.ts',
        '@@ -1 +1 @@',
        '-export function oldApi() {}',
        '+export function newApi() {}',
      ].join('\n'),
      'utf8'
    );

    const failRun = runCliWithNodeImport(['analyze', '--diff-file', 'breaking.patch', '--format', 'json'], tmp);
    expect(failRun.status).toBe(1);
    const parsed = JSON.parse(failRun.stdout);
    expect(parsed.breakingCount).toBe(1);
    expect(parsed.passed).toBe(false);

    const summaryRun = runCliWithNodeImport(['summary', '--diff-file', 'breaking.patch'], tmp);
    expect(summaryRun.status).toBe(0);
    expect(summaryRun.stdout).toContain('## ChangeRadar Impact Report');
  });

  it('analyzes a real git repository commit range', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'changeradar-git-'));
    tmpDirs.push(tmp);

    execFileSync('git', ['init', '-b', 'main'], { cwd: tmp });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: tmp });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmp });

    fs.mkdirSync(path.join(tmp, 'src'));
    fs.writeFileSync(path.join(tmp, 'src', 'lib.ts'), 'export function stableApi() { return 1; }\n');
    execFileSync('git', ['add', '.'], { cwd: tmp });
    execFileSync('git', ['commit', '-m', 'chore: initial'], { cwd: tmp });

    fs.writeFileSync(path.join(tmp, 'src', 'lib.ts'), 'export function renamedApi() { return 1; }\n');
    execFileSync('git', ['add', '.'], { cwd: tmp });
    execFileSync('git', ['commit', '-m', 'feat!: rename stableApi'], { cwd: tmp });

    const res = runCliWithNodeImport(['check', '--base', 'HEAD~1', '--head', 'HEAD', '--format', 'json'], tmp);
    expect(res.status).toBe(1);
    const json = JSON.parse(res.stdout);
    expect(json.recommendedBump).toBe('major');
    expect(json.findings.some((f: { ruleId: string }) => f.ruleId === 'exports/removed-symbol')).toBe(true);
  });
});
