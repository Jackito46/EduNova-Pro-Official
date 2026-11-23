import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const rootDir = process.cwd();
const mdPath = path.join(rootDir, 'GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.md');
const logoPath = path.join(rootDir, 'public', 'logo.png');
const outRootPdf = path.join(rootDir, 'GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.pdf');

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(text) {
  let html = escapeHtml(text);
  // Inline code first (protect content from bold/italic parsing)
  const codeTokens = [];
  html = html.replace(/`([^`]+)`/g, (_, code) => {
    const idx = codeTokens.length;
    codeTokens.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });
  // Markdown links [label](url)
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
    if (url.startsWith('#')) return `<span class="toc-link">${label}</span>`;
    return `<span class="ext-link">${label}</span>`;
  });
  // Bold + Italic
  html = html.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  // Bold
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  // Restore code tokens
  html = html.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codeTokens[Number(i)]);
  return html;
}

function markdownToHtml(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;

  // Skip the top H1 + immediate blockquote subtitle (rendered in custom cover header)
  let skippedTopTitle = false;

  while (i < lines.length) {
    const line = lines[i];

    // Skip top H1
    if (!skippedTopTitle && /^#\s+/.test(line)) {
      skippedTopTitle = true;
      i++;
      // Skip immediate metadata blockquote right under H1
      while (i < lines.length && (lines[i].trim() === '' || lines[i].startsWith('>'))) {
        i++;
      }
      if (i < lines.length && /^---+$/.test(lines[i].trim())) i++;
      continue;
    }

    // Blank line
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line.trim())) {
      out.push('<hr />');
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(/^```(\w*)/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || 'text';
      i++;
      const codeLines = [];
      while (i < lines.length && !/^```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume closing ```
      const badge = lang && lang !== 'text' ? `<div class="code-lang">${escapeHtml(lang.toUpperCase())}</div>` : '';
      out.push(
        `<div class="code-block">${badge}<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`
      );
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{2,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2].trim();
      const isToc = content.toLowerCase().includes('table des matières');
      out.push(`<h${level}${isToc ? ' class="toc-heading"' : ''}>${renderInline(content)}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (line.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].startsWith('>')) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      const joined = quoteLines.join(' ');
      const isWarn = /important|attention|critique|piège|confidentialité|ne jamais/i.test(joined);
      out.push(
        `<blockquote class="${isWarn ? 'callout-warn' : 'callout-info'}">${renderInline(joined)}</blockquote>`
      );
      continue;
    }

    // Markdown Table
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*\|/.test(lines[i + 1])) {
      const parseRow = (r) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(line);
      i += 2; // skip header + separator
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(parseRow(lines[i]));
        i++;
      }
      const thHtml = headers.map((h) => `<th>${renderInline(h)}</th>`).join('');
      const bodyHtml = rows
        .map((r) => `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join('')}</tr>`)
        .join('');
      out.push(`<table><thead><tr>${thHtml}</tr></thead><tbody>${bodyHtml}</tbody></table>`);
      continue;
    }

    // Lists (unordered or ordered, supporting 1 level of nested sub-items)
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const isOrdered = /^\s*\d+\.\s+/.test(line);
      const tag = isOrdered ? 'ol' : 'ul';
      const items = [];

      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        const cur = lines[i];
        const indent = cur.match(/^(\s*)/)[1].length;
        const itemText = cur.replace(/^\s*([-*]|\d+\.)\s+/, '');

        if (indent >= 2 && items.length > 0) {
          items[items.length - 1].sub.push(itemText);
        } else {
          items.push({ text: itemText, sub: [], codeBlocks: [] });
        }
        i++;

        // Consume indented fenced code block belonging to this list item
        while (i < lines.length && lines[i].trim() === '' && i + 1 < lines.length && /^\s{2,}```/.test(lines[i + 1])) {
          i++;
        }
        if (i < lines.length && /^\s{2,}```(\w*)/.test(lines[i])) {
          const fm = lines[i].match(/^\s{2,}```(\w*)/);
          const lang = fm[1] || 'text';
          i++;
          const cLines = [];
          while (i < lines.length && !/^\s*```/.test(lines[i])) {
            cLines.push(lines[i].replace(/^\s{3}/, ''));
            i++;
          }
          if (i < lines.length) i++;
          const badge = lang && lang !== 'text' ? `<div class="code-lang">${escapeHtml(lang.toUpperCase())}</div>` : '';
          items[items.length - 1].codeBlocks.push(
            `<div class="code-block">${badge}<pre><code>${escapeHtml(cLines.join('\n'))}</code></pre></div>`
          );
        }
      }

      const itemsHtml = items
        .map((it) => {
          const subHtml =
            it.sub.length > 0
              ? `<ul>${it.sub.map((s) => `<li>${renderInline(s)}</li>`).join('')}</ul>`
              : '';
          const codesHtml = it.codeBlocks.join('');
          return `<li>${renderInline(it.text)}${subHtml}${codesHtml}</li>`;
        })
        .join('');
      out.push(`<${tag}>${itemsHtml}</${tag}>`);
      continue;
    }

    // Normal paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^```/.test(lines[i]) &&
      !lines[i].startsWith('>') &&
      !/^---+$/.test(lines[i].trim()) &&
      !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      out.push(`<p>${renderInline(paraLines.join(' '))}</p>`);
    }
  }

  return out.join('\n');
}

async function main() {
  const md = fs.readFileSync(mdPath, 'utf8');
  const bodyHtml = markdownToHtml(md);

  let logoDataUri = '';
  if (fs.existsSync(logoPath)) {
    const buf = fs.readFileSync(logoPath);
    logoDataUri = `data:image/png;base64,${buf.toString('base64')}`;
  }

  const todayFr = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Guide d'Installation Client — EduNova Pro (Local & LAN)</title>
  <style>
    @page {
      size: A4;
      margin: 16mm 13mm 16mm 13mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, 'Helvetica Neue', Arial, sans-serif;
      color: #1e293b;
      font-size: 9.2pt;
      line-height: 1.46;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .cover-banner {
      background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
      color: #ffffff;
      border-radius: 10px;
      padding: 22px 24px;
      margin-bottom: 18px;
      display: flex;
      align-items: center;
      gap: 18px;
      border-bottom: 4px solid #38bdf8;
    }
    .cover-logo {
      width: 62px;
      height: 62px;
      border-radius: 12px;
      background: #ffffff;
      padding: 6px;
      object-fit: contain;
      flex-shrink: 0;
    }
    .cover-text h1 {
      margin: 0 0 6px 0;
      font-size: 16.5pt;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: #ffffff;
      line-height: 1.2;
    }
    .cover-text .subtitle {
      margin: 0 0 10px 0;
      font-size: 9.5pt;
      color: #cbd5e1;
    }
    .cover-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 8.2pt;
      color: #93c5fd;
      font-weight: 600;
    }
    h2 {
      font-size: 12.5pt;
      font-weight: 800;
      color: #0f172a;
      margin: 18px 0 8px 0;
      padding-bottom: 4px;
      border-bottom: 2px solid #2563eb;
      page-break-after: avoid;
      break-after: avoid;
    }
    h2.toc-heading {
      border-bottom-color: #94a3b8;
      color: #334155;
      font-size: 11pt;
    }
    h3 {
      font-size: 10.6pt;
      font-weight: 700;
      color: #1d4ed8;
      margin: 13px 0 6px 0;
      page-break-after: avoid;
      break-after: avoid;
    }
    h4 {
      font-size: 9.8pt;
      font-weight: 700;
      color: #334155;
      margin: 10px 0 4px 0;
      page-break-after: avoid;
      break-after: avoid;
    }
    p {
      margin: 5px 0 8px 0;
    }
    hr {
      border: 0;
      border-top: 1px solid #e2e8f0;
      margin: 14px 0;
    }
    ul, ol {
      margin: 4px 0 9px 0;
      padding-left: 20px;
    }
    li {
      margin-bottom: 4px;
    }
    li > ul {
      margin-top: 3px;
      margin-bottom: 4px;
    }
    code {
      font-family: 'Cascadia Code', Consolas, 'Courier New', monospace;
      font-size: 8.4pt;
      background: #f1f5f9;
      color: #0f172a;
      padding: 1px 4px;
      border-radius: 3px;
      border: 1px solid #e2e8f0;
      word-break: break-word;
    }
    .code-block {
      position: relative;
      background: #0f172a;
      color: #e2e8f0;
      border-radius: 7px;
      margin: 7px 0 10px 0;
      padding: 10px 12px;
      border-left: 3.5px solid #38bdf8;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .code-lang {
      font-size: 7pt;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #38bdf8;
      margin-bottom: 4px;
    }
    .code-block pre {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-all;
      font-family: 'Cascadia Code', Consolas, 'Courier New', monospace;
      font-size: 8.1pt;
      line-height: 1.45;
    }
    .code-block code {
      background: transparent;
      color: #f8fafc;
      border: none;
      padding: 0;
      font-size: inherit;
    }
    blockquote {
      margin: 8px 0 10px 0;
      padding: 9px 12px;
      border-radius: 6px;
      font-size: 9pt;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    blockquote.callout-info {
      background: #eff6ff;
      border-left: 4px solid #2563eb;
      color: #1e3a8a;
    }
    blockquote.callout-warn {
      background: #fffbeb;
      border-left: 4px solid #d97706;
      color: #78350f;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 8px 0 12px 0;
      font-size: 8.7pt;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      overflow: hidden;
    }
    thead {
      display: table-header-group;
    }
    tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    th {
      background: #1e293b;
      color: #ffffff;
      text-align: left;
      padding: 7px 9px;
      font-weight: 700;
      border-bottom: 2px solid #0f172a;
    }
    td {
      padding: 6px 9px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: top;
    }
    tbody tr:nth-child(even) {
      background: #f8fafc;
    }
    .toc-link {
      color: #1e40af;
      font-weight: 500;
    }
    .ext-link {
      color: #2563eb;
      text-decoration: underline;
    }
  </style>
</head>
<body>
  <header class="cover-banner">
    ${logoDataUri ? `<img class="cover-logo" src="${logoDataUri}" alt="EduNova Pro" />` : ''}
    <div class="cover-text">
      <h1>EduNova Pro — Guide Complet d'Installation Client</h1>
      <p class="subtitle">Déploiement Local (1 PC Autonome) &amp; Réseau Multi-PC (LAN) • Fonctionnement 100 % Hors-Ligne</p>
      <div class="cover-meta">
        <span>Docker Desktop + Supabase Local</span>
        <span>•</span>
        <span>Kit USB Hors-Ligne 1-Clic</span>
        <span>•</span>
        <span>Routeur LAN &amp; DBeaver Community</span>
        <span>•</span>
        <span>Édition : ${todayFr}</span>
      </div>
    </div>
  </header>

  <main>
    ${bodyHtml}
  </main>
</body>
</html>`;

  const candidateExecutables = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);

  let executablePath;
  for (const cand of candidateExecutables) {
    if (fs.existsSync(cand)) {
      executablePath = cand;
      break;
    }
  }

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({
      path: outRootPdf,
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      margin: {
        top: '16mm',
        bottom: '16mm',
        left: '13mm',
        right: '13mm',
      },
      headerTemplate: `
        <div style="width:100%; font-size:7.5pt; font-family:'Segoe UI',Arial,sans-serif; color:#64748b; padding:0 13mm; display:flex; justify-content:space-between; border-bottom:0.5pt solid #e2e8f0; padding-bottom:4px;">
          <span style="font-weight:600; color:#1e293b;">EduNova Pro — Manuel Technique d'Installation Client (Local &amp; LAN)</span>
          <span>100 % Hors-Ligne • Docker &amp; PostgreSQL</span>
        </div>
      `,
      footerTemplate: `
        <div style="width:100%; font-size:7.5pt; font-family:'Segoe UI',Arial,sans-serif; color:#64748b; padding:0 13mm; display:flex; justify-content:space-between; border-top:0.5pt solid #e2e8f0; padding-top:4px;">
          <span>Document Officiel de Déploiement — Confidentiel Établissement</span>
          <span>Page <span class="pageNumber"></span> / <span class="totalPages"></span></span>
        </div>
      `,
    });
  } finally {
    await browser.close();
  }

  const stat = fs.statSync(outRootPdf);
  console.log(`PDF genere avec succes (${Math.round(stat.size / 1024)} Ko) : ${outRootPdf}`);
}

main().catch((err) => {
  console.error('Erreur generation PDF:', err);
  process.exit(1);
});
