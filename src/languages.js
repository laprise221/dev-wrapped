// File extension -> language, and language -> color (GitHub linguist colors where possible).
const COLORS = {
  JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', Java: '#b07219', Kotlin: '#A97BFF',
  'C#': '#178600', 'C++': '#f34b7d', C: '#555555', Go: '#00ADD8', Rust: '#dea584', Ruby: '#701516',
  PHP: '#4F5D95', Swift: '#F05138', Dart: '#00B4AB', HTML: '#e34c26', CSS: '#663399', SCSS: '#c6538c',
  Vue: '#41b883', Svelte: '#ff3e00', Shell: '#89e051', PowerShell: '#012456', SQL: '#e38c00',
  Markdown: '#083fa1', JSON: '#292929', YAML: '#cb171e', XML: '#0060ac', Lua: '#000080', R: '#198CE7',
  Scala: '#c22d40', Elixir: '#6e4a7e', Haskell: '#5e5086', 'Objective-C': '#438eff', Zig: '#ec915c',
  Gradle: '#02303a', Dockerfile: '#384d54', TeX: '#3D6117', Jupyter: '#DA5B0B', Astro: '#ff5a03',
};

const EXT = {
  js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript',
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript',
  py: 'Python', pyw: 'Python', ipynb: 'Jupyter',
  java: 'Java', kt: 'Kotlin', kts: 'Kotlin', cs: 'C#',
  cpp: 'C++', cc: 'C++', cxx: 'C++', hpp: 'C++', hh: 'C++', c: 'C', h: 'C',
  go: 'Go', rs: 'Rust', rb: 'Ruby', php: 'PHP', swift: 'Swift', dart: 'Dart',
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'SCSS', sass: 'SCSS', less: 'CSS',
  vue: 'Vue', svelte: 'Svelte', astro: 'Astro',
  sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell', psm1: 'PowerShell',
  sql: 'SQL', md: 'Markdown', mdx: 'Markdown', yml: 'YAML', yaml: 'YAML',
  xml: 'XML', lua: 'Lua', r: 'R', scala: 'Scala', ex: 'Elixir', exs: 'Elixir', hs: 'Haskell',
  m: 'Objective-C', mm: 'Objective-C', zig: 'Zig', gradle: 'Gradle', tex: 'TeX',
};

// Files that inflate line counts without being hand-written code.
const NOISE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|composer\.lock|Cargo\.lock|poetry\.lock|Gemfile\.lock|go\.sum|pubspec\.lock)$|\.min\.(js|css)$|\.(svg|map|snap)$|(^|\/)(dist|build|vendor|node_modules|\.next|out|coverage|generated)\//;

export const isNoise = (file) => NOISE.test(file);

export function languageOf(file) {
  if (isNoise(file)) return null;
  const base = file.split('/').pop();
  if (base === 'Dockerfile') return 'Dockerfile';
  const ext = base.includes('.') ? base.split('.').pop().toLowerCase() : '';
  return EXT[ext] || null;
}

export const colorOf = (lang) => COLORS[lang] || '#9b9b9b';
