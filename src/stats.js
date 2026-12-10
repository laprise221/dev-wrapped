import path from 'node:path';
import { colorOf } from './languages.js';
import { samePathKey } from './collectors/git.js';

const STOP = new Set(('a an and the to of in on for with from by at is are be this that it its into as or not no ' +
  'le la les un une des de du et en au aux pour par sur avec dans est sont ce ces qui que ne pas plus se sa son ses ' +
  'd l j s c n qu').split(' '));

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const sumValues = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const top = (obj, n, key = (v) => v) => Object.entries(obj).sort((a, b) => key(b[1]) - key(a[1])).slice(0, n);

function daysOfYear(year) {
  const days = [];
  const end = new Date() < new Date(year + 1, 0, 1) ? new Date() : new Date(year, 11, 31);
  for (let d = new Date(year, 0, 1); d <= end; d.setDate(d.getDate() + 1)) days.push(dayKey(d));
  return days;
}

function longestStreak(days, active) {
  let best = { len: 0 }, cur = 0, start = null;
  for (const d of days) {
    if (active(d)) {
      if (!cur) start = d;
      cur++;
      if (cur > best.len) best = { len: cur, from: start, to: d };
    } else cur = 0;
  }
  return best;
}

/** Display name of a Claude Code working folder. */
function folderLabel(cwd) {
  if (!cwd) return '?';
  if (/[\\/]AppData[\\/].*scratch/i.test(cwd)) return 'scratch';
  return path.basename(cwd) || cwd;
}

export function buildStats(cfg, git, gh, claude) {
  const days = daysOfYear(cfg.year);
  const commits = git?.commits || [];

  // ---- Git ----------------------------------------------------------------
  const commitsByDay = {};
  const hours = Array(24).fill(0);
  const weekdays = Array(7).fill(0);
  const months = Array(12).fill(0);
  for (const c of commits) {
    commitsByDay[c.date] = (commitsByDay[c.date] || 0) + 1;
    hours[c.hour]++;
    weekdays[c.weekday]++;
    months[Number(c.date.slice(5, 7)) - 1]++;
  }
  const languages = {};
  for (const r of git?.repos || []) for (const [l, n] of Object.entries(r.languages)) languages[l] = (languages[l] || 0) + n;
  // Docs and config files are not a "genre": keep them only if nothing else was written.
  for (const l of ['Markdown', 'JSON', 'YAML']) if (Object.keys(languages).length > 3) delete languages[l];
  const langTotal = sumValues(languages) || 1;

  const words = {};
  for (const c of commits) {
    for (const w of c.msg.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/)) {
      if (w.length < 3 || STOP.has(w) || /^\d+$/.test(w)) continue;
      words[w] = (words[w] || 0) + 1;
    }
  }
  const fixCount = commits.filter((c) => /\b(fix|bug|hotfix|patch|corrige|r[ée]pare)/i.test(c.msg)).length;
  const sorted = [...commits].sort((a, b) => (a.date + String(a.hour).padStart(2, '0')).localeCompare(b.date + String(b.hour).padStart(2, '0')));
  const biggest = commits.reduce((a, b) => (!a || b.added + b.deleted > a.added + a.deleted ? b : a), null);
  const busiestDay = top(commitsByDay, 1)[0];

  const localNew = (git?.repos || []).filter((r) => r.firstCommit?.startsWith(String(cfg.year)));

  // ---- Merge GitHub calendar with local commits ----------------------------
  const contrib = {};
  for (const d of days) contrib[d] = Math.max(gh?.calendar?.[d] || 0, commitsByDay[d] || 0);

  // ---- Claude ---------------------------------------------------------------
  const cDays = claude?.byDay || {};
  const claudeActive = (d) => cDays[d] && (cDays[d].prompts || cDays[d].tokens);

  // Activity = contributions + Claude prompts, per day, hour and weekday.
  const activity = {};
  for (const d of days) activity[d] = contrib[d] + (cDays[d]?.prompts || 0);
  const anyActive = (d) => activity[d] > 0;
  const activeDays = days.filter(anyActive).length;
  const allHours = hours.map((h, i) => h + (claude?.hours[i] || 0));
  const allWeekdays = weekdays.map((w, i) => w + (claude?.weekdays[i] || 0));
  const peakHour = allHours.some(Boolean) ? allHours.indexOf(Math.max(...allHours)) : null;
  const peakWeekday = allWeekdays.some(Boolean) ? allWeekdays.indexOf(Math.max(...allWeekdays)) : null;
  const weekendShare = sumValues(allWeekdays) ? (allWeekdays[0] + allWeekdays[6]) / sumValues(allWeekdays) : 0;
  const nightShare = sumValues(allHours) ? allHours.slice(0, 5).reduce((a, b) => a + b, 0) / sumValues(allHours) : 0;

  // ---- Cross stats: tie Claude working folders to git repos -----------------
  const repoByKey = new Map((git?.repos || []).map((r) => [samePathKey(r.path), r]));
  const repoKeys = [...repoByKey.keys()].sort((a, b) => b.length - a.length);
  const repoOfPath = (p) => {
    if (!p) return null;
    const k = samePathKey(p);
    const hit = repoKeys.find((rk) => k === rk || k.startsWith(rk + '/'));
    return hit ? repoByKey.get(hit) : null;
  };

  // A Claude folder that isn't a repo but shares a repo's folder name is the same project (another clone).
  const repoByBase = new Map((git?.repos || []).map((r) => [path.basename(r.path).toLowerCase(), r]));
  const projectOf = (cwd) => repoOfPath(cwd) || repoByBase.get(folderLabel(cwd).toLowerCase()) || null;

  const projects = new Map();
  const proj = (name) => {
    if (!projects.has(name)) projects.set(name, { name, commits: 0, added: 0, deleted: 0, sessions: 0, prompts: 0, tokens: 0, activeMs: 0, claudeLines: 0, lang: null });
    return projects.get(name);
  };
  for (const r of git?.repos || []) {
    const p = proj(r.name);
    p.commits = r.commits; p.added = r.added; p.deleted = r.deleted;
    p.lang = top(r.languages, 1)[0]?.[0] || null;
  }
  for (const cp of claude?.projects || []) {
    const repo = projectOf(cp.cwd);
    const p = proj(repo ? repo.name : folderLabel(cp.cwd));
    p.sessions += cp.sessions; p.prompts += cp.prompts; p.tokens += cp.tokens; p.activeMs += cp.activeMs;
  }
  let claudeLines = 0;
  for (const e of claude?.edits || []) {
    claudeLines += e.lines;
    const repo = repoOfPath(e.file) || projectOf(path.dirname(e.file));
    if (repo) proj(repo.name).claudeLines += e.lines;
  }
  const projectList = [...projects.values()].filter((p) => p.name !== '?' && p.name !== 'scratch');
  // One ranking across sources: a commit and ~an hour with Claude weigh about the same.
  for (const p of projectList) p.score = p.commits + p.activeMs / 3.6e6 * 2 + p.prompts * 0.5;
  projectList.sort((a, b) => b.score - a.score);

  let withClaude = null;
  if (claude && commits.length) {
    const on = days.filter(claudeActive);
    const off = days.filter((d) => !claudeActive(d) && contrib[d] >= 0);
    const avg = (list) => (list.length ? list.reduce((s, d) => s + (commitsByDay[d] || 0), 0) / list.length : 0);
    withClaude = { daysWith: on.length, commitsPerDayWith: avg(on), commitsPerDayWithout: avg(off) };
  }
  const assisted = projectList
    .filter((p) => p.claudeLines > 50 && p.added > 0)
    .map((p) => ({ name: p.name, share: Math.min(1, p.claudeLines / p.added), claudeLines: p.claudeLines }))
    .sort((a, b) => b.share - a.share)[0] || null;
  const handmade = projectList.filter((p) => p.commits >= 5 && !p.sessions && !p.prompts && !p.tokens && !p.claudeLines).sort((a, b) => b.commits - a.commits)[0] || null;

  // ---- Personality ------------------------------------------------------------
  const badges = [];
  let persona = null;
  if (peakHour !== null) {
    persona = nightShare > 0.15 || peakHour < 5 ? 'owl' : peakHour < 10 ? 'lark' : peakHour < 18 ? 'office' : 'evening';
  }
  if (weekendShare > 0.3) badges.push('weekend');
  if (commits.length >= 10 && fixCount / commits.length > 0.25) badges.push('firefighter');
  if (claude && claude.prompts > 200) badges.push('aiDuo');
  const streak = longestStreak(days, anyActive);
  if (streak.len >= 10) badges.push('marathon');
  if (projectList.length >= 8) badges.push('explorer');
  if (biggest && biggest.added + biggest.deleted > 3000) badges.push('bigbang');
  if (!badges.length && activeDays) badges.push('steady');

  const ghCommits = gh?.totals?.commits;
  return {
    meta: {
      name: gh?.name || cfg.name,
      login: gh?.login || null,
      avatar: gh?.avatarUrl || null,
      year: cfg.year,
      lang: cfg.lang,
      generatedAt: new Date().toISOString(),
      sources: { git: Boolean(git), github: gh?.mode || null, claude: Boolean(claude) },
    },
    git: git && {
      commits: commits.length,
      commitsGitHub: ghCommits ?? null,
      added: commits.reduce((s, c) => s + c.added, 0),
      deleted: commits.reduce((s, c) => s + c.deleted, 0),
      reposScanned: git.reposScanned,
      reposActive: git.repos.length,
      topRepos: [...git.repos].sort((a, b) => b.commits - a.commits).slice(0, 5).map((r) => ({ name: r.name, commits: r.commits, added: r.added })),
      languages: top(languages, 6).map(([name, n]) => ({ name, share: n / langTotal, color: colorOf(name) })),
      words: top(words, 6).map(([w, n]) => ({ word: w, count: n })),
      fixShare: commits.length ? fixCount / commits.length : 0,
      first: sorted[0] ? { date: sorted[0].date, msg: sorted[0].msg, repo: sorted[0].repo } : null,
      last: sorted.at(-1) ? { date: sorted.at(-1).date, msg: sorted.at(-1).msg, repo: sorted.at(-1).repo } : null,
      biggest: biggest && { msg: biggest.msg, repo: biggest.repo, added: biggest.added, deleted: biggest.deleted, date: biggest.date },
      busiestDay: busiestDay ? { date: busiestDay[0], commits: busiestDay[1] } : null,
      months,
      newLocal: localNew.map((r) => r.name),
    },
    github: gh && {
      mode: gh.mode,
      totals: gh.totals,
      followers: gh.followers,
      totalStars: gh.totalStars,
      newRepos: gh.newRepos.slice(0, 8),
      newReposCount: gh.newRepos.length,
      topRepos: gh.topRepos.slice(0, 5),
    },
    claude: claude && {
      tokens: claude.totals.tokens,
      output: claude.totals.output,
      input: claude.totals.input,
      cacheRead: claude.totals.cacheRead,
      cacheWrite: claude.totals.cacheWrite,
      cost: claude.totals.cost,
      sessions: claude.sessions,
      activeHours: claude.activeMs / 3.6e6,
      prompts: claude.prompts,
      words: claude.words,
      longestPrompt: claude.longestPrompt,
      longestSession: claude.longestSession && { hours: claude.longestSession.activeMs / 3.6e6, project: folderLabel(claude.longestSession.cwd), date: dayKey(new Date(claude.longestSession.start)) },
      firstPrompt: claude.firstPrompt && { date: dayKey(new Date(claude.firstPrompt.ts)), project: folderLabel(claude.firstPrompt.project) },
      days: days.filter(claudeActive).length,
      models: top(claude.models, 4, (m) => m.messages).map(([name, m]) => ({ name, messages: m.messages, tokens: m.tokens })),
      tools: top(claude.tools, 6).map(([name, n]) => ({ name, count: n })),
      toolCalls: sumValues(claude.tools),
      linesWritten: claudeLines,
      months: claude.byMonth,
      tokensSince: claude.tokensSince,
      estimatedSessions: claude.estimatedSessions,
    },
    projects: projectList.slice(0, 6).map((p) => ({
      name: p.name, commits: p.commits, added: p.added, sessions: p.sessions, prompts: p.prompts,
      hours: p.activeMs / 3.6e6, tokens: p.tokens, claudeLines: p.claudeLines, lang: p.lang, color: p.lang ? colorOf(p.lang) : null,
    })),
    projectsCount: projectList.length,
    cross: { withClaude, assisted, handmade },
    rhythm: {
      activeDays,
      totalDays: days.length,
      streak,
      peakHour,
      peakWeekday,
      hours: allHours,
      weekdays: allWeekdays,
      weekendShare,
      calendar: days.map((d) => [d, activity[d]]),
    },
    persona: { main: persona, badges: badges.slice(0, 3) },
  };
}
