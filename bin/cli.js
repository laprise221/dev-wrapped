#!/usr/bin/env node
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { loadConfig, HELP } from '../src/config.js';
import { collectGit, repoRootOf } from '../src/collectors/git.js';
import readline from 'node:readline/promises';
import { collectGitHub, findGitHubToken } from '../src/collectors/github.js';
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

const NO_TOKEN = {
  fr: (invalid) => [
    invalid ? `Ton GITHUB_TOKEN est refusé par GitHub (${invalid}). Il a peut-être expiré ou été supprimé.` : 'Aucun token GitHub trouvé.',
    'Ton Wrapped ne contiendra que tes dépôts GitHub publics : tes dépôts privés,',
    'tes contributions privées et le détail de tes pull requests n\'y seront pas.',
    '(Les commits des dépôts présents sur cet ordinateur sont comptés quand même.)',
    '',
    'Pour les ajouter :',
    '  1. crée un token sur https://github.com/settings/tokens/new',
    '     (coche read:user, et repo pour le détail des dépôts privés)',
    '  2. ajoute cette ligne dans le fichier .env du dossier :  GITHUB_TOKEN=ghp_...',
    '  ou connecte la CLI GitHub :  gh auth login',
    'Guide pas à pas : README, section « Le token GitHub ».',
  ],
  en: (invalid) => [
    invalid ? `GitHub refused your GITHUB_TOKEN (${invalid}). It may have expired or been deleted.` : 'No GitHub token found.',
    'Your Wrapped will only include your public GitHub repos: private repos,',
    'private contributions and pull request details will be missing.',
    '(Commits from repos on this computer are still counted.)',
    '',
    'To include them:',
    '  1. create a token at https://github.com/settings/tokens/new',
    '     (tick read:user, plus repo for private repo details)',
    '  2. add this line to the .env file in this folder:  GITHUB_TOKEN=ghp_...',
    '  or log in with the GitHub CLI:  gh auth login',
    'Step-by-step guide: README, "Le token GitHub" section.',
  ],
};

/** Warn before the Wrapped is built; in an interactive terminal, let the user stop and add a token. */
async function warnNoToken(cfg, auth) {
  const lines = (cfg.lang === 'fr' ? NO_TOKEN.fr : NO_TOKEN.en)(auth.invalid);
  console.log(`  ${yellow('⚠  ' + bold(lines[0]))}`);
  for (const l of lines.slice(1)) console.log(`     ${l.startsWith('  ') || l.startsWith('(') ? dim(l) : l}`);
  console.log('');
  if (cfg.yes || !process.stdin.isTTY) return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const fr = cfg.lang === 'fr';
  const answer = (await rl.question(`  ${bold(fr ? 'Continuer sans tes dépôts privés ? [O/n] ' : 'Continue without your private repos? [Y/n] ')}`)).trim().toLowerCase();
  rl.close();
  console.log('');
  if (answer === 'n' || answer === 'non' || answer === 'no') {
    console.log(`  ${fr ? 'OK : ajoute ton token puis relance' : 'OK: add your token, then run'} ${bold('npm start')}.\n`);
    return false;
  }
  return true;
}

async function main() {
  const cfg = loadConfig(process.argv.slice(2));
  if (cfg.help) return console.log(HELP);

  console.log(`\n  ${magenta(bold(`✦ dev-wrapped ${cfg.year}`))}  ${dim(cfg.loadedEnv ? `config: ${cfg.loadedEnv}` : 'no .env found, using defaults')}\n`);

  // GitHub access is checked first, so a missing token is flagged before anything else runs.
  const auth = cfg.skip.has('github') ? null : await findGitHubToken(cfg);
  if (auth && !auth.token && !(await warnNoToken(cfg, auth))) return;

  const claude = cfg.skip.has('claude') ? null : await attempt('Claude Code', (log) => collectClaude(cfg, log));
  // Folders where Claude Code worked are scanned too, even outside the scan dirs.
  const extra = (claude?.projects || []).map((p) => p.cwd && repoRootOf(p.cwd)).filter(Boolean);
  const git = cfg.skip.has('git') ? null : await attempt('Git', (log) => collectGit(cfg, extra, log));
  const gh = cfg.skip.has('github') ? null : await attempt('GitHub', (log) => {
    if (!cfg.githubUser && git?.githubOwner) {
      cfg.githubUser = git.githubOwner;
      log(`@${cfg.githubUser} detected from your git remotes`);
    }
    return collectGitHub(cfg, auth, log);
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
