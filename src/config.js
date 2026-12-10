import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/** Minimal .env parser: KEY=value, # comments, optional quotes. Never overrides real env vars. */
function loadDotEnv(file) {
  if (!fs.existsSync(file)) return false;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!(key in process.env)) process.env[key] = val;
  }
  return true;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const [k, inline] = a.slice(2).split('=');
    if (inline !== undefined) args[k] = inline;
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) args[k] = argv[++i];
    else args[k] = true;
  }
  return args;
}

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

const list = (v) => (v ? String(v).split(/[,;]/).map((s) => s.trim()).filter(Boolean) : []);
const expandHome = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

export function loadConfig(argv) {
  const args = parseArgs(argv);
  const envFiles = [args.env, path.join(process.cwd(), '.env'), path.join(os.homedir(), '.dev-wrapped.env')].filter(Boolean);
  const loadedEnv = envFiles.find((f) => loadDotEnv(f)) || null;
  const E = process.env;

  const year = Number(args.year || E.WRAPPED_YEAR || new Date().getFullYear());

  const emails = new Set(list(args.emails || E.GIT_EMAILS).map((e) => e.toLowerCase()));
  const globalEmail = git(['config', '--global', 'user.email']);
  if (globalEmail) emails.add(globalEmail.toLowerCase());

  let lang = (args.lang || E.WRAPPED_LANG || Intl.DateTimeFormat().resolvedOptions().locale || 'en').slice(0, 2).toLowerCase();
  if (!['fr', 'en'].includes(lang)) lang = 'en';

  return {
    help: Boolean(args.help || args.h),
    year,
    lang,
    loadedEnv,
    name: args.name || E.WRAPPED_NAME || git(['config', '--global', 'user.name']) || os.userInfo().username,
    emails: [...emails],
    scanDirs: list(args.dirs || E.GIT_SCAN_DIRS).map(expandHome),
    scanDepth: Number(args.depth || E.GIT_SCAN_DEPTH || 5),
    githubToken: args.token || E.GITHUB_TOKEN || E.GH_TOKEN || '',
    githubUser: args.user || E.GITHUB_USERNAME || '',
    claudeDir: expandHome(args['claude-dir'] || E.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')),
    skip: new Set(list(args.skip || E.WRAPPED_SKIP).map((s) => s.toLowerCase())),
    out: path.resolve(expandHome(args.out || E.WRAPPED_OUT || `dev-wrapped-${year}.html`)),
    json: Boolean(args.json),
    open: !(args['no-open'] || E.WRAPPED_NO_OPEN === '1'),
    yes: Boolean(args.yes || args.y || E.WRAPPED_YES === '1'),
  };
}

export const HELP = `
  dev-wrapped — your year in code, Wrapped style

  Usage: npx dev-wrapped [options]

  Options
    --year <YYYY>        Year to wrap (default: current year)
    --dirs <a,b>         Folders to scan for git repos (default: your home folder)
    --depth <n>          How deep to look for repos (default: 5)
    --emails <a,b>       Your git author emails (default: git config user.email)
    --user <login>       GitHub username (public data, no token needed)
    --token <token>      GitHub token (private contributions + richer stats)
    --claude-dir <path>  Claude Code data folder (default: ~/.claude)
    --skip <git,github,claude>  Sources to ignore
    --lang <fr|en>       Language of the story
    --out <file>         Output HTML file
    --json               Also write the raw stats as JSON
    --no-open            Do not open the browser at the end
    --yes                Don't ask before continuing without a GitHub token

  Every option can also be set in a .env file (see .env.example).
`;
