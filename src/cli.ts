#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { CHANGERADAR_VERSION, analyzeDiff, analyzeRepo } from './analyzer.js';
import { createDefaultConfigContent, loadConfig } from './config.js';
import { formatReport } from './formatters.js';
import type { FailOnLevel, OutputFormat } from './types.js';

function printHelp(): void {
  console.log(`ChangeRadar v${CHANGERADAR_VERSION} — Breaking-change, migration risk & release impact analyzer

Usage:
  changeradar [analyze] [options]   Analyze Git diff (or --diff-file) and exit 1 if threshold breached
  changeradar check [options]       Alias for analyze (CI gate)
  changeradar summary [options]     Print Markdown PR summary (always exits 0 unless invalid args)
  changeradar init [dir]            Create a starter changeradar.config.json

Options:
  --base <ref>         Base git ref (e.g. origin/main or HEAD~1)
  --head <ref>         Head git ref (e.g. HEAD)
  --staged             Analyze staged git diff (--cached)
  --diff-file <path>   Analyze a saved unified diff patch file instead of running git
  --cwd <dir>          Target repository directory (default: current directory)
  --format <fmt>       pretty | json | markdown | github | sarif (default: pretty)
  --fail-on <level>    breaking | critical | high | medium | low | none (default: breaking)
  --config <path>      Path to changeradar.config.json
  --force              Overwrite existing changeradar.config.json in init
  --no-color           Disable ANSI colors
  -h, --help           Show this help
  -v, --version        Show version
`);
}

type CliCommand = 'analyze' | 'check' | 'summary' | 'init';

interface ParsedCli {
  command: CliCommand;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseCliArgs(argv: string[]): ParsedCli {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--no-color' || arg === '--staged' || arg === '--force') {
      flags[arg.slice(2)] = true;
      continue;
    }
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
      continue;
    }
    if (arg === '-v' || arg === '--version') {
      flags.version = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('-')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
      continue;
    }
    positionals.push(arg);
  }

  const first = positionals[0];
  let command: CliCommand = 'analyze';
  if (first === 'analyze' || first === 'check' || first === 'summary' || first === 'init') {
    command = first;
    positionals.shift();
  }

  return { command, positionals, flags };
}

function run(): number {
  const { command, positionals, flags } = parseCliArgs(process.argv.slice(2));

  if (flags.version) {
    console.log(CHANGERADAR_VERSION);
    return 0;
  }

  if (flags.help) {
    printHelp();
    return 0;
  }

  const cwd = typeof flags.cwd === 'string' ? path.resolve(flags.cwd) : process.cwd();

  if (command === 'init') {
    const targetDir = positionals[0] ? path.resolve(cwd, positionals[0]) : cwd;
    const outPath = path.join(targetDir, 'changeradar.config.json');
    if (fs.existsSync(outPath) && !flags.force) {
      console.error(`Error: ${outPath} already exists. Use --force to overwrite.`);
      return 2;
    }
    fs.writeFileSync(outPath, createDefaultConfigContent(), 'utf8');
    console.log(`Created ${outPath}`);
    return 0;
  }

  const validFormats = new Set<OutputFormat>(['pretty', 'json', 'markdown', 'github', 'sarif']);
  const rawFormat =
    typeof flags.format === 'string'
      ? flags.format
      : command === 'summary'
        ? 'markdown'
        : 'pretty';

  if (!validFormats.has(rawFormat as OutputFormat)) {
    console.error(`Error: invalid --format "${rawFormat}".`);
    return 2;
  }
  const format = rawFormat as OutputFormat;

  const validFailOn = new Set<FailOnLevel>(['breaking', 'critical', 'high', 'medium', 'low', 'none']);
  const failOn = typeof flags['fail-on'] === 'string' ? flags['fail-on'] : undefined;
  if (failOn && !validFailOn.has(failOn as FailOnLevel)) {
    console.error(`Error: invalid --fail-on "${failOn}".`);
    return 2;
  }

  const configPath = typeof flags.config === 'string' ? flags.config : undefined;
  const base = typeof flags.base === 'string' ? flags.base : undefined;
  const head = typeof flags.head === 'string' ? flags.head : undefined;
  const staged = Boolean(flags.staged);
  const diffFile = typeof flags['diff-file'] === 'string' ? flags['diff-file'] : undefined;
  const color = !Boolean(flags['no-color']) && Boolean(process.stdout.isTTY);

  try {
    const report = diffFile
      ? analyzeDiff(fs.readFileSync(path.resolve(cwd, diffFile), 'utf8'), {
          base,
          head,
          config: loadConfig(cwd, configPath),
          failOn: (failOn as FailOnLevel | undefined) ?? (command === 'summary' ? 'none' : undefined),
        })
      : analyzeRepo({
          cwd,
          base,
          head,
          staged,
          configPath,
          failOn: (failOn as FailOnLevel | undefined) ?? (command === 'summary' ? 'none' : undefined),
        });

    console.log(formatReport(report, format, { color }));
    return command === 'summary' || report.passed ? 0 : 1;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    return 2;
  }
}

process.exitCode = run();
