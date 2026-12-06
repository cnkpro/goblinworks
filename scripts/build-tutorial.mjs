// The tutorial uses headings, paragraphs, bold text and inline code only.
import {readFile, writeFile} from 'node:fs/promises';

const source = await readFile(new URL('../docs/TUTORIAL.md', import.meta.url), 'utf8');
const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const inline = text => escape(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`([^`]+)`/g, '<code>$1</code>');
const sections = source.trim().split(/\n\s*\n/).map(block => {
  if (block.startsWith('# ')) return '<h1>'+inline(block.slice(2))+'</h1>';
  if (block.startsWith('## ')) return '<h2>'+inline(block.slice(3))+'</h2>';
  return '<p>'+inline(block)+'</p>';
});
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Getting started · Goblinworks</title><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="tutorial.css"></head>
<body><main class="guide"><nav aria-label="Market navigation"><a href="./">← Back to Goblinworks</a></nav>
${sections.join('\n')}
<p><a href="./">Return to the market explorer</a></p></main></body></html>
`;
await writeFile(new URL('../public/tutorial.html',import.meta.url), html);
