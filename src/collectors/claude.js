import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

// USD per million tokens: [input, output, cache read]. Cache writes are billed at 1.25x input.
// Matched by substring, most specific first. API-equivalent estimate only: subscriptions are billed differently.
const PRICES = [
  ['fable-5-2', 8, 40, 0.2], ['mythos-5-2', 8, 40, 0.2],
  ['fable-5', 10, 50, 1], ['mythos-5', 10, 50, 1],
  ['opus-5-5', 4, 20, 0.2], ['opus-5', 5, 25, 0.5],
  ['opus-4-8', 5, 25, 0.5], ['opus-4-7', 5, 25, 0.5], ['opus-4-6', 5, 25, 0.5], ['opus-4-5', 5, 25, 0.5],
  ['opus-4', 15, 75, 1.5], ['opus', 15, 75, 1.5],
  ['sonnet-5-5', 2, 10, 0.1], ['sonnet-5', 2, 10, 0.2],
  ['sonnet', 3, 15, 0.3],
  ['haiku-5-5', 0.1, 0.5, 0.01], ['haiku-4-5', 1, 5, 0.1], ['haiku', 0.8, 4, 0.08],
];

function costOf(model, u) {
  const p = PRICES.find(([k]) => model.includes(k));
  if (!p) return 0;
  const [, inp, out, read] = p;
  return (u.input * inp + u.cacheWrite * inp * 1.25 + u.cacheRead * read + u.output * out) / 1e6;
}

/** "claude-opus-5-5" -> "Opus 5.5" */
export function prettyModel(id) {
  const m = id.replace(/^claude-/, '').replace(/-\d{8}$/, '').match(/^([a-z]+)-([\d-]+)$/);
  if (!m) return id;
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2].replace(/-/g, '.')}`;
}

function prettyTool(name) {
  if (!name.startsWith('mcp__')) return name;
  const server = name.split('__')[1] || 'MCP';
  return `MCP · ${server.replace(/^claude[-_]?/i, '').replace(/[-_]/g, ' ').trim() || server}`;
}

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function walkJsonl(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkJsonl(p, out);
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

function humanPromptText(d) {
  if (d.isMeta || d.isSidechain) return null;
  const kind = d.origin?.kind;
  if (kind && kind !== 'human') return null;
  const c = d.message?.content;
  let text = null;
  if (typeof c === 'string') text = c;
  else if (Array.isArray(c) && !c.some((b) => b.type === 'tool_result')) text = c.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  if (!text || /^\s*</.test(text)) return null; // slash commands, hooks, system notices
  return text;
}

const countLines = (s) => (typeof s === 'string' && s.length ? s.split('\n').length : 0);

export async function collectClaude(cfg, log = () => {}) {
  const projectsDir = path.join(cfg.claudeDir, 'projects');
  if (!fs.existsSync(projectsDir)) return null;
  const files = walkJsonl(projectsDir);
  log(`${files.length} Claude Code transcripts found`);

  const { year } = cfg;
  const messages = new Map(); // message id -> usage (a message is logged once per content block)
  const toolIds = new Set();
  const tools = {};
  const sessions = new Map();
  const prompts = []; // { ts, project, words }
  const edits = []; // { file, lines, ts }
  let earliest = null;

  for (const file of files) {
    const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line || line[0] !== '{') continue;
      let d;
      try {
        d = JSON.parse(line);
      } catch {
        continue;
      }
      if (!d.timestamp || (d.type !== 'user' && d.type !== 'assistant')) continue;
      const ts = new Date(d.timestamp);
      if (Number.isNaN(+ts)) continue;
      if (!earliest || ts < earliest) earliest = ts;
      if (ts.getFullYear() !== year) continue;
      const cwd = d.cwd || null;

      if (d.sessionId) {
        let s = sessions.get(d.sessionId);
        if (!s) sessions.set(d.sessionId, (s = { id: d.sessionId, cwds: {}, times: [] }));
        if (cwd) s.cwds[cwd] = (s.cwds[cwd] || 0) + 1;
        s.times.push(+ts);
      }

      if (d.type === 'user') {
        const text = humanPromptText(d);
        if (text) prompts.push({ ts: +ts, project: cwd, words: text.split(/\s+/).filter(Boolean).length, session: d.sessionId });
        continue;
      }

      const msg = d.message || {};
      const model = msg.model;
      if (msg.usage && msg.id && model && model !== '<synthetic>') {
        const u = msg.usage;
        const prev = messages.get(msg.id);
        const cur = {
          model, ts: +ts, cwd,
          input: u.input_tokens || 0,
          output: u.output_tokens || 0,
          cacheWrite: u.cache_creation_input_tokens || 0,
          cacheRead: u.cache_read_input_tokens || 0,
        };
        if (!prev || cur.output >= prev.output) messages.set(msg.id, cur);
      }
      for (const b of Array.isArray(msg.content) ? msg.content : []) {
        if (b.type !== 'tool_use' || toolIds.has(b.id)) continue;
        toolIds.add(b.id);
        // The desktop app's own plumbing (task list, session cards...) is not real work.
        if (!/^mcp__ccd_|^(TodoWrite|ToolSearch|ExitPlanMode)$/.test(b.name)) {
          const name = prettyTool(b.name);
          tools[name] = (tools[name] || 0) + 1;
        }
        const inp = b.input || {};
        let lines = 0;
        if (b.name === 'Write') lines = countLines(inp.content);
        else if (b.name === 'Edit') lines = countLines(inp.new_string);
        else if (b.name === 'MultiEdit') lines = (inp.edits || []).reduce((s, e) => s + countLines(e.new_string), 0);
        if (lines && inp.file_path) edits.push({ file: inp.file_path, lines, ts: +ts });
      }
    }
  }

  // history.jsonl keeps every prompt even after old transcripts are cleaned up.
  const history = [];
  const histFile = path.join(cfg.claudeDir, 'history.jsonl');
  if (fs.existsSync(histFile)) {
    for (const line of fs.readFileSync(histFile, 'utf8').split('\n')) {
      try {
        const h = JSON.parse(line);
        const ts = new Date(h.timestamp);
        if (ts.getFullYear() === year && typeof h.display === 'string' && !h.display.startsWith('/')) {
          history.push({ ts: +ts, project: h.project || null, words: h.display.split(/\s+/).filter(Boolean).length });
          // Sessions whose transcript was cleaned up still exist here, through their prompts.
          if (h.sessionId) {
            let s = sessions.get(h.sessionId);
            if (!s) sessions.set(h.sessionId, (s = { id: h.sessionId, cwds: {}, times: [], fromHistory: true }));
            if (s.fromHistory) {
              if (h.project) s.cwds[h.project] = (s.cwds[h.project] || 0) + 1;
              s.times.push(+ts);
            }
          }
        }
      } catch { /* skip */ }
    }
  }

  // ---- aggregate -------------------------------------------------------
  const IDLE = 10 * 60 * 1000; // gaps longer than this don't count as active time
  const sessionList = [...sessions.values()].map((s) => {
    s.times.sort((a, b) => a - b);
    let active = 0;
    for (let i = 1; i < s.times.length; i++) active += Math.min(s.times[i] - s.times[i - 1], IDLE);
    // Prompt-only sessions: count a few minutes of work after each prompt.
    if (s.fromHistory) active += s.times.length * 2 * 60 * 1000;
    const cwd = Object.entries(s.cwds).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    return { id: s.id, cwd, start: s.times[0], end: s.times[s.times.length - 1], activeMs: active, estimated: Boolean(s.fromHistory) };
  }).filter((s) => s.start);

  const totals = { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0, messages: messages.size };
  const models = {};
  const byDay = {};
  const byProject = {};
  const byMonth = Array(12).fill(0);
  const ensureProject = (cwd) => (byProject[cwd || '?'] ||= { cwd: cwd || null, tokens: 0, sessions: 0, activeMs: 0, prompts: 0, cost: 0 });

  for (const m of messages.values()) {
    const tok = m.input + m.output + m.cacheWrite + m.cacheRead;
    const cost = costOf(m.model, m);
    totals.input += m.input; totals.output += m.output; totals.cacheWrite += m.cacheWrite; totals.cacheRead += m.cacheRead; totals.cost += cost;
    const name = prettyModel(m.model);
    (models[name] ||= { messages: 0, tokens: 0 }).messages++;
    models[name].tokens += tok;
    const day = new Date(m.ts);
    (byDay[dayKey(day)] ||= { tokens: 0, prompts: 0, activeMs: 0 }).tokens += tok;
    byMonth[day.getMonth()] += tok;
    const p = ensureProject(m.cwd);
    p.tokens += tok;
    p.cost += cost;
  }
  totals.tokens = totals.input + totals.output + totals.cacheWrite + totals.cacheRead;

  const promptSource = history.length > prompts.length ? history : prompts;
  const hours = Array(24).fill(0);
  const weekdays = Array(7).fill(0);
  let longestPrompt = 0, words = 0;
  for (const p of promptSource) {
    const d = new Date(p.ts);
    hours[d.getHours()]++;
    weekdays[d.getDay()]++;
    (byDay[dayKey(d)] ||= { tokens: 0, prompts: 0, activeMs: 0 }).prompts++;
    ensureProject(p.project).prompts++;
    words += p.words;
    longestPrompt = Math.max(longestPrompt, p.words);
  }
  for (const s of sessionList) {
    const p = ensureProject(s.cwd);
    p.sessions++;
    p.activeMs += s.activeMs;
    (byDay[dayKey(new Date(s.start))] ||= { tokens: 0, prompts: 0, activeMs: 0 }).activeMs += s.activeMs;
  }

  const longest = sessionList.reduce((a, b) => (!a || b.activeMs > a.activeMs ? b : a), null);
  const firstPrompt = promptSource.reduce((a, b) => (!a || b.ts < a.ts ? b : a), null);

  return {
    totals,
    sessions: sessionList.length,
    activeMs: sessionList.reduce((s, x) => s + x.activeMs, 0),
    estimatedSessions: sessionList.filter((s) => s.estimated).length,
    longestSession: longest && { activeMs: longest.activeMs, cwd: longest.cwd, start: longest.start },
    prompts: promptSource.length,
    words,
    longestPrompt,
    firstPrompt: firstPrompt && { ts: firstPrompt.ts, project: firstPrompt.project },
    hours,
    weekdays,
    byDay,
    byMonth,
    projects: Object.values(byProject),
    models,
    tools,
    edits,
    // Claude Code deletes transcripts after `cleanupPeriodDays` (30 by default): say how far back tokens go.
    tokensSince: earliest && earliest.getFullYear() === year ? dayKey(earliest) : null,
  };
}
