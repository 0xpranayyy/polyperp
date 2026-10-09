import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { Marked, type Tokens } from 'marked';
import { REWARDS_CONFIG, TIERS } from '@polyperp/shared';
import { SHORTCUT_GROUPS } from '@/lib/shortcuts';
import { DOC_CATEGORIES, type DocCategoryId, type DocMeta } from './categories';

const DOCS_DIR = path.join(process.cwd(), 'src/content/docs');

export interface Doc extends DocMeta {
  html: string;
}

function slugify(text: string): string {
  return text.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function parseFrontmatter(raw: string): { data: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
  if (!m) return { data: {}, body: raw };
  const data: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) data[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { data, body: raw.slice(m[0].length) };
}

/**
 * Directives expand to Markdown generated from the app's own source of truth,
 * so the docs cannot drift from the shortcuts handler or the rewards rules.
 */
const DIRECTIVES: Record<string, () => string> = {
  shortcuts: () => SHORTCUT_GROUPS.map((g) => [
    `## ${g.title}`,
    g.scope ? `\nApplies in **${g.scope}**.\n` : '',
    '| Keys | Action |',
    '| --- | --- |',
    ...g.shortcuts.map((s) => `| ${s.keys.map((k) => `\`${k}\``).join(' or ')} | ${s.description} |`),
  ].join('\n')).join('\n\n'),
  'rewards-tiers': () => [
    '| Tier | Lifetime points | Volume multiplier |',
    '| --- | --- | --- |',
    ...TIERS.map((t) => `| **${t.label}** | ${t.minPoints.toLocaleString('en-US')}+ | ×${t.multiplier.toFixed(2)} |`),
  ].join('\n'),
  'rewards-earning': () => [
    '| Activity | Points |',
    '| --- | --- |',
    `| Trading volume | 1 point per $${REWARDS_CONFIG.usdPerPoint} of notional |`,
    `| Maker fills | ×${REWARDS_CONFIG.makerMultiplier} on volume points |`,
    `| Daily volume cap | ${REWARDS_CONFIG.dailyVolumeCap.toLocaleString('en-US')} volume points per UTC day |`,
    `| Streak bonus | ${REWARDS_CONFIG.streakBonusPerDay} × streak length from day ${REWARDS_CONFIG.streakBonusFromDay}, up to ${REWARDS_CONFIG.streakBonusCap} per day |`,
    `| Referrals | ${Math.round(REWARDS_CONFIG.referralShare * 100)}% of your referrals' volume points |`,
    `| Welcome bonus (referred traders) | ${REWARDS_CONFIG.welcomeBonus} points after $${REWARDS_CONFIG.welcomeBonusVolumeUsd} of volume |`,
    '| Liquidations and settlements | 0 |',
  ].join('\n'),
};

const CALLOUTS: Record<string, { label: string; icon: string }> = {
  NOTE: { label: 'Note', icon: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>' },
  TIP: { label: 'Tip', icon: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z"/>' },
  IMPORTANT: { label: 'Important', icon: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>' },
  WARNING: { label: 'Warning', icon: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>' },
};

function render(body: string): { html: string; headings: DocMeta['headings'] } {
  const headings: DocMeta['headings'] = [];
  const used = new Map<string, number>();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth }: Tokens.Heading) {
        const inner = this.parser.parseInline(tokens);
        let id = slugify(inner) || 'section';
        const n = used.get(id) ?? 0;
        used.set(id, n + 1);
        if (n) id = `${id}-${n}`;
        if (depth === 2 || depth === 3) headings.push({ id, text: inner.replace(/<[^>]+>/g, ''), depth });
        return `<h${depth} id="${id}" class="docs-heading"><a href="#${id}" class="docs-anchor" aria-label="Link to this section">#</a>${inner}</h${depth}>\n`;
      },
      blockquote({ tokens }: Tokens.Blockquote) {
        const inner = this.parser.parse(tokens);
        const m = /^<p>\[!(NOTE|TIP|IMPORTANT|WARNING)\]\s*/.exec(inner);
        if (!m) return `<blockquote>${inner}</blockquote>`;
        const kind = CALLOUTS[m[1]];
        const content = `<p>${inner.slice(m[0].length)}`;
        return `<aside class="docs-callout docs-callout--${m[1].toLowerCase()}" role="note">`
          + `<p class="docs-callout-title"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${kind.icon}</svg>${kind.label}</p>`
          + `<div class="docs-callout-body">${content}</div></aside>`;
      },
      code({ text, lang }: Tokens.Code) {
        const label = lang || 'text';
        return `<div class="docs-code"><div class="docs-code-head"><span>${escapeHtml(label)}</span>`
          + `<button type="button" class="docs-copy" data-copy>Copy</button></div>`
          + `<pre><code>${escapeHtml(text)}</code></pre></div>`;
      },
      link({ href, title, tokens }: Tokens.Link) {
        const inner = this.parser.parseInline(tokens);
        const external = /^https?:\/\//.test(href);
        const t = title ? ` title="${escapeHtml(title)}"` : '';
        return external
          ? `<a href="${escapeHtml(href)}"${t} target="_blank" rel="noopener noreferrer" class="docs-link docs-link--external">${inner}<span class="sr-only"> (opens in a new tab)</span></a>`
          : `<a href="${escapeHtml(href)}"${t} class="docs-link">${inner}</a>`;
      },
    },
  });
  const expanded = body.replace(/\{\{([a-z-]+)\}\}/g, (all, name: string) => DIRECTIVES[name]?.() ?? all);
  const html = (marked.parse(expanded) as string)
    .replace(/<table>/g, '<div class="docs-table" tabindex="0" role="region" aria-label="Table"><table>')
    .replace(/<\/table>/g, '</table></div>');
  return { html, headings };
}

let cache: Doc[] | null = null;

/** All docs, sorted by category then order. Read once per server process / build. */
export function getAllDocs(): Doc[] {
  if (cache && process.env.NODE_ENV === 'production') return cache;
  const catOrder = new Map(DOC_CATEGORIES.map((c, i) => [c.id, i]));
  const docs = fs.readdirSync(DOCS_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((file) => {
      const { data, body } = parseFrontmatter(fs.readFileSync(path.join(DOCS_DIR, file), 'utf8'));
      const { html, headings } = render(body);
      const words = body.split(/\s+/).length;
      const category = (catOrder.has(data.category as DocCategoryId) ? data.category : 'reference') as DocCategoryId;
      return {
        slug: file.replace(/\.md$/, ''),
        title: data.title ?? file,
        description: data.description ?? '',
        category,
        order: Number(data.order ?? 99),
        headings,
        readingMinutes: Math.max(1, Math.round(words / 220)),
        html,
      };
    })
    .sort((a, b) => (catOrder.get(a.category)! - catOrder.get(b.category)!) || a.order - b.order);
  cache = docs;
  return docs;
}

export function getDoc(slug: string): Doc | undefined {
  return getAllDocs().find((d) => d.slug === slug);
}

/** Metadata only (no HTML), safe to pass to client components. */
export function getDocsMeta(): DocMeta[] {
  return getAllDocs().map(({ html: _html, ...meta }) => meta);
}
