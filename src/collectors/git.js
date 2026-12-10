import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { languageOf, isNoise } from '../languages.js';

const run = promisify(execFile);

// Folders that never contain the user's own repos (or are far too big to crawl).
const SKIP = new Set([
  'node_modules', 'AppData', 'Library', 'Applications', 'venv', 'env', '__pycache__', 'site-packages',
  'Application Data', '$Recycle.Bin', 'Windows', 'Program Files', 'Program Files (x86)', 'ProgramData',
  'Pictures', 'Music', 'Videos', 'Movies', 'Photos', 'go', 'snap', 'target', 'build', 'dist', 'vendor',
  'Pods', 'DerivedData', 'bin', 'obj',
]);

const norm = (p) => path.resolve(p).replace(/\\/g, '/').replace(/\/$/, '');
export const samePathKey = (p) => (process.platform === 'win32' ? norm(p).toLowerCase() : norm(p));

/** Walk the folders and return every git working tree found (a folder holding .git). */
export function findRepos(roots, maxDepth) {
  const found = new Map();
  const walk = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((e) => e.name === '.git')) {
      found.set(samePathKey(dir), dir);
      return; // nested repos are usually submodules: don't descend
    }
    if (depth >= maxDepth) return;
    for (const e of entries) {
      if (!e.isDirectory() || e.isSymbolicLink()) continue;
      if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
      walk(path.join(dir, e.name), depth + 1);
    }
  };
  for (const r of roots) walk(r, 0);
  return [...found.values()];
}

/** Climb from a folder to the repo that contains it, if any (used for Claude Code working dirs). */
export function repoRootOf(dir) {
  let cur = path.resolve(dir);
  for (let i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(cur, '.git'))) return cur;
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return null;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });
const latin1 = new TextDecoder('latin1');

/** Old Windows commits are often stored in cp1252: decode each record as UTF-8, else Latin-1. */
const decode = (buf) => {
  try {
    return utf8.decode(buf);
  } catch {
    return latin1.decode(buf);
  }
};

async function git(repo, args, maxBuffer = 512 * 1024 * 1024) {
  try {
    const { stdout } = await run('git', ['-C', repo, '-c', 'core.quotepath=off', ...args], { maxBuffer, windowsHide: true, encoding: 'buffer' });
    const parts = [];
    let start = 0;
    for (let i = 0; i <= stdout.length; i++) {
      if (i === stdout.length || stdout[i] === 0x1e) {
        parts.push(decode(stdout.subarray(start, i)));
        start = i + 1;
      }
    }
    return parts.join('\x1e');
  } catch {
    return '';
  }
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function repoName(remote, dir) {
  if (remote) {
    const m = remote.trim().replace(/\.git$/, '').match(/[/:]([^/:]+\/[^/:]+)$/);
    if (m) return m[1];
  }
  return path.basename(dir);
}

async function scanRepo(dir, { year, authors, seen }) {
  const remote = (await git(dir, ['config', '--get', 'remote.origin.url'])).trim();
  const localEmail = (await git(dir, ['config', '--get', 'user.email'])).trim().toLowerCase();
  const who = new Set(authors);
  if (localEmail) who.add(localEmail);

  const args = [
    'log', '--all', '--no-merges', '--regexp-ignore-case',
    `--since=${year - 1}-12-30`, `--until=${year + 1}-01-02`,
    '--pretty=format:%x1e%H%x1f%aI%x1f%ae%x1f%s', '--numstat',
    ...[...who].map((a) => `--author=${escapeRegex(a)}`),
  ];
  const out = await git(dir, args);
  const roots = (await git(dir, ['log', '--all', '--max-parents=0', '--format=%aI'])).split('\n').filter(Boolean).sort();

  const repo = {
    name: repoName(remote, dir),
    path: dir,
    remote: remote || null,
    firstCommit: roots[0] || null,
    commits: 0, added: 0, deleted: 0,
    languages: {},
  };
  const commits = [];

  for (const chunk of out.split('\x1e').slice(1)) {
    const [header, ...stats] = chunk.split('\n');
    const [hash, iso, email, subject = ''] = header.split('\x1f');
    if (!iso || Number(iso.slice(0, 4)) !== year) continue; // author local date decides the year
    if (seen.has(hash)) continue; // same commit in two clones
    seen.add(hash);

    let added = 0, deleted = 0;
    for (const line of stats) {
      const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
      if (!m || m[1] === '-') continue;
      const file = m[3].includes('=>') ? m[3].replace(/\{.*=> (.*)\}/, '$1').replace(/.* => /, '') : m[3];
      if (isNoise(file)) continue;
      const a = Number(m[1]), d = Number(m[2]);
      added += a;
      deleted += d;
      const lang = languageOf(file);
      if (lang) repo.languages[lang] = (repo.languages[lang] || 0) + a;
    }
    const date = iso.slice(0, 10);
    commits.push({
      repo: repo.name,
      hash,
      date,
      hour: Number(iso.slice(11, 13)),
      weekday: new Date(`${date}T12:00:00Z`).getUTCDay(),
      added, deleted,
      msg: subject.slice(0, 140),
      email,
    });
    repo.commits++;
    repo.added += added;
    repo.deleted += deleted;
  }
  return { repo, commits };
}

/**
 * The GitHub login is already in the remotes (github.com/<login>/<repo>): pick the owner of the
 * repos you commit to the most. Organisation repos weigh less than personal ones in practice
 * because you usually own more of your own.
 */
function guessGitHubOwner(repos) {
  const score = {};
  for (const r of repos) {
    const m = r.remote && r.remote.match(/github\.com[/:]([^/]+)\/[^/]+?(?:\.git)?\/?$/i);
    if (m) score[m[1]] = (score[m[1]] || 0) + 1 + r.commits;
  }
  return Object.entries(score).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

export async function collectGit(cfg, extraRepos = [], log = () => {}) {
  const roots = cfg.scanDirs.length ? cfg.scanDirs : [os.homedir()];
  log(`scanning ${roots.join(', ')} (depth ${cfg.scanDepth})`);
  const found = new Map();
  for (const r of findRepos(roots, cfg.scanDepth)) found.set(samePathKey(r), r);
  for (const r of extraRepos) found.set(samePathKey(r), r);
  const dirs = [...found.values()];
  log(`${dirs.length} git repositories found`);

  const authors = cfg.emails.length ? cfg.emails : [cfg.name];
  const seen = new Set();
  const repos = [];
  const commits = [];
  // Small pool so big homes don't spawn hundreds of git processes at once.
  const queue = [...dirs];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const dir = queue.shift();
      const r = await scanRepo(dir, { year: cfg.year, authors, seen });
      repos.push(r.repo);
      commits.push(...r.commits);
    }
  }));
  return { reposScanned: dirs.length, repos: repos.filter((r) => r.commits > 0), commits, githubOwner: guessGitHubOwner(repos) };
}
