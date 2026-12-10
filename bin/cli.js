#!/usr/bin/env node
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { loadConfig, HELP } from '../src/config.js';
import { collectGit, repoRootOf } from '../src/collectors/git.js';
import { collectGitHub } from '../src/collectors/github.js';
import { collectClaude } from '../src/collectors/claude.js';
import { buildStats } from '../src/stats.js';
import { render } from '../src/render.js';

const c = (code) => (s) => (process.stdout.isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = c('1'), dim = c('2'), green = c('32'), yellow = c('33'), magenta = c('35');

const step = (label) => (msg) => console.log(`  ${dim('·')} ${dim(label)} ${msg}`);

async function attempt(label, fn) {
  const t = Date.now();
  try {
    const res = await fn(step(label));
    console.log(`  ${res ? green('✔') : yellow('–')} ${label}${res ? '' : dim(' (skipped)')} ${dim(`${((Date.now() - t) / 1000).toFixed(1)}s`)}`);
    return res;
  } catch (e) {
    console.log(`  ${yellow('!')} ${label}: ${e.message}`);
    return null;
  }
}

function openFile(file) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', file]]
    : process.platform === 'darwin' ? ['open', [file]] : ['xdg-open', [file]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).unref();
  } catch { /* the path is printed anyway */ }
}

async function main() {
  const cfg = loadConfig(process.argv.slice(2));
  if (cfg.help) return console.log(HELP);

  console.log(`\n  ${magenta(bold(`✦ dev-wrapped ${cfg.year}`))}  ${dim(cfg.loadedEnv ? `config: ${cfg.loadedEnv}` : 'no .env found, using defaults')}\n`);

  const claude = cfg.skip.has('claude') ? null : await attempt('Claude Code', (log) => collectClaude(cfg, log));
  // Folders where Claude Code worked are scanned too, even outside the scan dirs.
  const extra = (claude?.projects || []).map((p) => p.cwd && repoRootOf(p.cwd)).filter(Boolean);
  const git = cfg.skip.has('git') ? null : await attempt('Git', (log) => collectGit(cfg, extra, log));
  const gh = cfg.skip.has('github') ? null : await attempt('GitHub', (log) => {
    if (!cfg.githubUser && git?.githubOwner) {
      cfg.githubUser = git.githubOwner;
      log(`@${cfg.githubUser} detected from your git remotes`);
    }
    return collectGitHub(cfg, log);
  });

  if (!git?.commits.length && !gh && !claude) {
    console.log(`\n  ${yellow('Nothing to wrap yet.')} Try --dirs <your projects folder> or set GITHUB_USERNAME.\n`);
    process.exitCode = 1;
    return;
  }

  const stats = buildStats(cfg, git, gh, claude);
  fs.writeFileSync(cfg.out, render(stats));
  if (cfg.json) fs.writeFileSync(cfg.out.replace(/\.html?$/, '') + '.json', JSON.stringify(stats, null, 2));

  const fmt = (n) => Math.round(n).toLocaleString(cfg.lang);
  console.log('');
  if (stats.git) console.log(`  ${bold(fmt(stats.git.commits))} commits · ${bold(fmt(stats.git.reposActive))} repos · +${fmt(stats.git.added)} lines`);
  if (stats.github?.totals?.contributions) console.log(`  ${bold(fmt(stats.github.totals.contributions))} GitHub contributions`);
  if (stats.claude) console.log(`  ${bold(fmt(stats.claude.tokens))} Claude tokens · ${bold(fmt(stats.claude.sessions))} sessions · ${bold(stats.claude.activeHours.toFixed(1))} h`);
  console.log(`\n  ${green('→')} ${cfg.out}\n`);
  if (cfg.open) openFile(cfg.out);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
