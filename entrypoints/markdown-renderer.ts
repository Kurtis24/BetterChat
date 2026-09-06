import katex from 'katex';

declare global {
  interface Window {
    __betterchatRenderMarkdown?: (markdown: string) => string;
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
}

// Handles exactly the markdown subset lib/chatgpt-dom.ts's domToMarkdown
// produces - bold/italic/code/fences/headers/lists/blockquotes/links/math -
// not general-purpose markdown. Pulling in react-markdown + remark-math +
// rehype-katex to cover that same subset made this on-demand script too
// large for chrome.scripting.executeScript's `files` to load (empirically,
// somewhere between ~315KB and ~590KB) - katex alone is already ~270KB, so
// dropping the rest of that stack down to a small hand-rolled pass is what
// gets this back under the limit.
function renderInline(text: string): string {
  const parts: string[] = [];
  const pattern = /\$\$([^$]+)\$\$|\$([^$]+)\$|\*\*([^*]+)\*\*|_([^_]+)_|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    parts.push(escapeHtml(text.slice(lastIndex, match.index)));
    const [, displayMath, inlineMath, bold, italic, code, linkText, linkHref] = match;
    if (displayMath != null) parts.push(katex.renderToString(displayMath, { throwOnError: false, displayMode: true }));
    else if (inlineMath != null) parts.push(katex.renderToString(inlineMath, { throwOnError: false }));
    else if (bold != null) parts.push(`<strong>${renderInline(bold)}</strong>`);
    else if (italic != null) parts.push(`<em>${renderInline(italic)}</em>`);
    else if (code != null) parts.push(`<code>${escapeHtml(code)}</code>`);
    else if (linkText != null) parts.push(`<a href="${escapeHtml(linkHref)}" target="_blank" rel="noreferrer">${renderInline(linkText)}</a>`);
    lastIndex = pattern.lastIndex;
  }
  parts.push(escapeHtml(text.slice(lastIndex)));
  return parts.join('');
}

// A block's text can wrap across multiple source lines (a list item or
// paragraph doesn't end until a blank line or a new block marker) - each
// line is only a fresh block if it starts a heading/list item/quote/fence,
// or the previous block was closed off by a blank line.
function renderMarkdown(markdown: string): string {
  const lines = markdown.split('\n');
  const html: string[] = [];
  let inCodeFence = false;
  let codeFenceLines: string[] = [];
  let listItems: string[] = [];
  let paragraphLines: string[] = [];

  function flushList() {
    if (listItems.length) {
      html.push(`<ul>${listItems.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ul>`);
      listItems = [];
    }
  }
  function flushParagraph() {
    if (paragraphLines.length) {
      html.push(`<p>${renderInline(paragraphLines.join(' '))}</p>`);
      paragraphLines = [];
    }
  }

  for (const line of lines) {
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      if (inCodeFence) {
        html.push(`<pre><code>${escapeHtml(codeFenceLines.join('\n'))}</code></pre>`);
        codeFenceLines = [];
      }
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) {
      codeFenceLines.push(line);
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)/);
    const listItem = line.match(/^[-*]\s+(.*)/);
    const quote = line.match(/^>\s*(.*)/);

    if (heading) {
      flushList();
      flushParagraph();
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
    } else if (listItem) {
      flushParagraph();
      listItems.push(listItem[1]);
    } else if (quote) {
      flushList();
      flushParagraph();
      html.push(`<blockquote>${renderInline(quote[1])}</blockquote>`);
    } else if (line.trim()) {
      if (listItems.length) listItems[listItems.length - 1] += ` ${line.trim()}`;
      else paragraphLines.push(line.trim());
    } else {
      flushList();
      flushParagraph();
    }
  }
  flushList();
  flushParagraph();
  return html.join('');
}

export default defineUnlistedScript(() => {
  window.__betterchatRenderMarkdown = renderMarkdown;
});
