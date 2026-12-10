import { execFileSync } from 'node:child_process';

const UA = { 'User-Agent': 'dev-wrapped' };

/** Reuse the GitHub CLI login when the user has one, so no token needs to be pasted anywhere. */
function ghCliToken() {
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
  } catch {
    return '';
  }
}

/**
 * Reuse the GitHub login Git already stored when you pushed or cloned over HTTPS
 * (Git Credential Manager on Windows, osxkeychain on macOS, libsecret on Linux).
 * Read-only queries only; never prompts, never prints the token. Opt out: WRAPPED_NO_GIT_CREDENTIAL=1.
 */
function gitCredentialToken() {
  if (process.env.WRAPPED_NO_GIT_CREDENTIAL === '1') return '';
  try {
    const out = execFileSync('git', ['credential', 'fill'], {
      input: 'protocol=https\nhost=github.com\n\n',
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 8000,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' },
    });
    return out.match(/^password=(.+)$/m)?.[1].trim() || '';
  } catch {
    return '';
  }
}

async function graphql(token, query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { ...UA, Authorization: `bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.errors) throw new Error(body.message || body.errors?.[0]?.message || `HTTP ${res.status}`);
  return body.data;
}

async function rest(path, token) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { ...UA, Accept: 'application/vnd.github+json', ...(token ? { Authorization: `bearer ${token}` } : {}) },
  });
  if (!res.ok) throw new Error(`GitHub ${path}: HTTP ${res.status}`);
  return res.json();
}

const QUERY = `
query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    login name avatarUrl createdAt
    followers { totalCount }
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions totalPullRequestContributions totalIssueContributions
      totalPullRequestReviewContributions totalRepositoryContributions restrictedContributionsCount
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
      commitContributionsByRepository(maxRepositories: 25) {
        repository { nameWithOwner isPrivate stargazerCount primaryLanguage { name color } }
        contributions { totalCount }
      }
    }
    repositories(first: 100, ownerAffiliations: OWNER, orderBy: { field: CREATED_AT, direction: DESC }) {
      totalCount
      nodes { nameWithOwner createdAt isPrivate isFork stargazerCount primaryLanguage { name color } }
    }
  }
}`;

async function withToken(token, login, year) {
  if (!login) login = (await graphql(token, 'query { viewer { login } }')).viewer.login;
  const { user } = await graphql(token, QUERY, { login, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` });
  const c = user.contributionsCollection;
  const calendar = {};
  for (const w of c.contributionCalendar.weeks) for (const d of w.contributionDays) calendar[d.date] = d.contributionCount;
  const repos = user.repositories.nodes;
  return {
    mode: 'token',
    login: user.login,
    name: user.name,
    avatarUrl: user.avatarUrl,
    followers: user.followers.totalCount,
    totals: {
      contributions: c.contributionCalendar.totalContributions,
      commits: c.totalCommitContributions,
      prs: c.totalPullRequestContributions,
      issues: c.totalIssueContributions,
      reviews: c.totalPullRequestReviewContributions,
      reposCreated: c.totalRepositoryContributions,
      private: c.restrictedContributionsCount,
    },
    calendar,
    topRepos: c.commitContributionsByRepository.map((r) => ({
      name: r.repository.nameWithOwner,
      commits: r.contributions.totalCount,
      stars: r.repository.stargazerCount,
      private: r.repository.isPrivate,
      lang: r.repository.primaryLanguage?.name || null,
      color: r.repository.primaryLanguage?.color || null,
    })),
    newRepos: repos.filter((r) => r.createdAt.startsWith(String(year)) && !r.isFork).map((r) => ({
      name: r.nameWithOwner, createdAt: r.createdAt, stars: r.stargazerCount, private: r.isPrivate, lang: r.primaryLanguage?.name || null,
    })),
    totalStars: repos.reduce((s, r) => s + r.stargazerCount, 0),
  };
}

/** No token: public profile + public repos + the public contribution calendar page. */
async function publicOnly(login, year) {
  const user = await rest(`/users/${encodeURIComponent(login)}`);
  const repos = await rest(`/users/${encodeURIComponent(login)}/repos?per_page=100&sort=created&type=owner`);
  const calendar = {};
  try {
    const html = await (await fetch(`https://github.com/users/${encodeURIComponent(login)}/contributions?from=${year}-01-01&to=${year}-12-31`, { headers: UA })).text();
    const tips = {};
    for (const m of html.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/g)) {
      const n = m[2].match(/^(\d[\d,]*)/);
      tips[m[1]] = n ? Number(n[1].replace(/,/g, '')) : 0;
    }
    for (const m of html.matchAll(/<td\b[^>]*>/g)) {
      const date = m[0].match(/data-date="(\d{4}-\d{2}-\d{2})"/)?.[1];
      const id = m[0].match(/\bid="([^"]+)"/)?.[1];
      if (date && date.startsWith(String(year))) calendar[date] = tips[id] ?? 0;
    }
  } catch { /* calendar is a bonus */ }
  const total = Object.values(calendar).reduce((a, b) => a + b, 0);
  return {
    mode: 'public',
    login: user.login,
    name: user.name,
    avatarUrl: user.avatar_url,
    followers: user.followers,
    totals: { contributions: total || null },
    calendar,
    topRepos: [],
    newRepos: repos.filter((r) => r.created_at.startsWith(String(year)) && !r.fork).map((r) => ({
      name: r.full_name, createdAt: r.created_at, stars: r.stargazers_count, private: false, lang: r.language,
    })),
    totalStars: repos.reduce((s, r) => s + r.stargazers_count, 0),
  };
}

/**
 * Look for a working token before anything is collected, so the user can be warned up front.
 * Returns { token, label, login } when one works, or { token: null, invalid } when none does.
 */
export async function findGitHubToken(cfg) {
  const sources = [
    ['your GITHUB_TOKEN', () => cfg.githubToken, true],
    ['your GitHub CLI login', ghCliToken, false],
    ['the GitHub login saved by git', gitCredentialToken, false],
  ];
  let invalid = null;
  for (const [label, get, explicit] of sources) {
    const token = get();
    if (!token) continue;
    try {
      const { viewer } = await graphql(token, 'query { viewer { login } }');
      return { token, label, login: viewer.login };
    } catch (e) {
      if (explicit) invalid = e.message; // a token the user set on purpose but that GitHub refuses
    }
  }
  return { token: null, invalid };
}

export async function collectGitHub(cfg, auth, log = () => {}) {
  if (auth?.token) {
    log(`signed in with ${auth.label} (@${auth.login}): private repos included`);
    return withToken(auth.token, cfg.githubUser || auth.login, cfg.year);
  }
  if (cfg.githubUser) {
    log(`no token: public data only for @${cfg.githubUser}`);
    return publicOnly(cfg.githubUser, cfg.year);
  }
  return null;
}
