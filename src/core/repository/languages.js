import { getExtension } from '../ignoreRules.js';

const LANGUAGES = {
  '.js': 'JavaScript', '.mjs': 'JavaScript', '.cjs': 'JavaScript', '.jsx': 'JSX',
  '.ts': 'TypeScript', '.mts': 'TypeScript', '.cts': 'TypeScript', '.tsx': 'TSX',
  '.json': 'JSON', '.md': 'Markdown', '.mdx': 'Markdown', '.css': 'CSS',
  '.py': 'Python', '.java': 'Java', '.cpp': 'C++', '.cc': 'C++', '.hpp': 'C++',
  '.go': 'Go', '.rs': 'Rust', '.rb': 'Ruby', '.php': 'PHP', '.sql': 'SQL',
  '.prisma': 'Prisma', '.html': 'HTML', '.yaml': 'YAML', '.yml': 'YAML',
  '.scss': 'SCSS', '.sh': 'Shell', '.vue': 'Vue', '.svelte': 'Svelte',
};

export function detectLanguage(path) {
  return LANGUAGES[getExtension(path)] || 'Other';
}

export function isScriptLanguage(language) {
  return ['JavaScript', 'JSX', 'TypeScript', 'TSX'].includes(language);
}

export function classifyFile(path) {
  const p = path.toLowerCase();
  if (/(^|\/)(__tests__|tests?|specs?|e2e)(\/|$)|\.(test|spec)\.[^/]+$/.test(p)) return 'Test';
  if (/\.(prisma|sql)$|(^|\/)(db|database|models|migrations|schema)(\/|\.)/.test(p)) return 'Database';
  if (/(^|\/)(config|configs|\.github)(\/|$)|(^|\/)[^/]*config\.[^/]+$|(^|\/)(package\.json|.*rc(?:\.json)?)$/.test(p)) return 'Configuration';
  if (/(^|\/)(api|server|backend|routes|controllers|middleware)(\/|$)/.test(p)) return 'Backend';
  if (/(^|\/)(services|service)(\/|$)|service\.[jt]sx?$/.test(p)) return 'Service';
  if (/(^|\/)(utils|utilities|helpers|lib|core)(\/|$)/.test(p)) return 'Utility';
  if (/\.(jsx|tsx|css|scss|vue|svelte|html)$|(^|\/)(components|pages|views|ui)(\/|$)/.test(p)) return 'Frontend';
  return 'Other';
}

export function detectFrameworks(dependencies) {
  const names = new Set(dependencies.map((dependency) => dependency.name));
  const known = { react: 'React', next: 'Next.js', vue: 'Vue', '@angular/core': 'Angular',
    svelte: 'Svelte', '@sveltejs/kit': 'SvelteKit', vite: 'Vite', express: 'Express',
    fastify: 'Fastify', '@nestjs/core': 'NestJS', '@prisma/client': 'Prisma',
    'react-native': 'React Native', astro: 'Astro', nuxt: 'Nuxt', typescript: 'TypeScript' };
  return Object.entries(known).filter(([name]) => names.has(name)).map(([, label]) => label).sort();
}
