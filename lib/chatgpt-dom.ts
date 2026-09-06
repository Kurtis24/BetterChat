// chatgpt.com renders its composer and messages with internal class names
// that are not a stable contract. These selectors target the most durable
// hooks available (data-testid, semantic attributes) with fallbacks, but they
// WILL need updating if OpenAI reworks the page - that's the accepted
// tradeoff of automating a third-party site's UI instead of a versioned API.
const SELECTORS = {
  composer: '#prompt-textarea, [data-testid="prompt-textarea"]',
  sendButton: '[data-testid="send-button"], button[aria-label="Send prompt"], button[aria-label="Send message"]',
  stopButton: '[data-testid="stop-button"], button[aria-label="Stop generating"], button[aria-label="Stop generating response"]',
  assistantMessage: '[data-message-author-role="assistant"]',
};

// Matches the project/folder prefix of a chatgpt.com URL, e.g. the
// "/g/g-p-<id>" in "https://chatgpt.com/g/g-p-<id>/project" or
// ".../g/g-p-<id>/c/<chatId>".
const PROJECT_PATH_PATTERN = /^\/g\/(g-p-[^/]+)/;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getComposer(): HTMLElement | null {
  return document.querySelector<HTMLElement>(SELECTORS.composer);
}

export function getComposerText(): string {
  const composer = getComposer();
  if (!composer) return '';
  return (composer.innerText || composer.textContent || '').trim();
}

export function hasAnyMessages(): boolean {
  return document.querySelectorAll(SELECTORS.assistantMessage).length > 0;
}

// Plain innerText/textContent flattens all structure - bold, headers, code
// fences, and lists disappear, and KaTeX equations turn into garbled
// character soup because KaTeX builds the visible math out of many small
// positioned spans. This walks the actual rendered DOM and reconstructs
// markdown so the carried-forward text keeps the same shape as the original
// response. KaTeX always embeds the source in a hidden
// `annotation[encoding="application/x-tex"]` node - a stable KaTeX
// implementation detail, not something specific to chatgpt.com - which is
// what recovers real equations instead of rendered glyphs.
function domToMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent || '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const el = node as HTMLElement;
  const children = () => Array.from(el.childNodes).map(domToMarkdown).join('');

  if (el.classList?.contains('katex')) {
    const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (tex) return el.closest('.katex-display') ? `\n$$${tex}$$\n` : `$${tex}$`;
  }

  switch (el.tagName) {
    case 'STRONG':
    case 'B':
      return `**${children()}**`;
    case 'EM':
    case 'I':
      return `_${children()}_`;
    case 'CODE':
      return el.closest('pre') ? children() : `\`${children()}\``;
    case 'PRE': {
      const codeEl = el.querySelector('code');
      const lang = codeEl?.className.match(/language-(\w+)/)?.[1] ?? '';
      return `\n\`\`\`${lang}\n${(codeEl ?? el).textContent?.trim() ?? ''}\n\`\`\`\n`;
    }
    case 'H1':
    case 'H2':
    case 'H3':
    case 'H4': {
      const level = Number(el.tagName[1]);
      return `\n${'#'.repeat(level)} ${children()}\n`;
    }
    case 'LI':
      return `- ${children()}\n`;
    case 'BLOCKQUOTE':
      return `\n> ${children()}\n`;
    case 'BR':
      return '\n';
    case 'A': {
      const href = el.getAttribute('href');
      return href ? `[${children()}](${href})` : children();
    }
    case 'P':
    case 'DIV':
    case 'UL':
    case 'OL':
      return `${children()}\n`;
    default:
      return children();
  }
}

export function getLastAssistantMessageText(): string | null {
  const nodes = document.querySelectorAll<HTMLElement>(SELECTORS.assistantMessage);
  const last = nodes[nodes.length - 1];
  if (!last) return null;
  const markdown = domToMarkdown(last)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return markdown || null;
}

// Setting .textContent directly doesn't fire the input events React listens
// for, so the page's own state goes stale. execCommand still triggers real
// input/beforeinput events and is the standard trick for this.
export function setComposerText(text: string): boolean {
  const composer = getComposer();
  if (!composer) return false;
  composer.focus();
  document.execCommand('selectAll');
  document.execCommand('insertText', false, text);
  return true;
}

export function clickSend(): boolean {
  const button = document.querySelector<HTMLButtonElement>(SELECTORS.sendButton);
  if (!button || button.disabled) return false;
  button.click();
  return true;
}

// The send button stays disabled until React finishes processing the
// composer's input event, and that takes longer for a long pasted message
// (e.g. a full previous response) than for a short one - a fixed short delay
// before clicking send isn't reliable. Poll instead of guessing a delay.
export async function waitAndClickSend(timeoutMs = 8000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (clickSend()) return true;
    await sleep(150);
  }
  return false;
}

// Hunting for a "New chat" button is exactly what kept breaking - its
// markup/labels change and vary by page. The "/" route (or "/g/g-p-<id>" for
// a project/folder) has been the stable "new chat" URL for as long as
// chatgpt.com has existed, so navigate there directly instead of depending on
// any particular button. This is a real (hard) navigation - a prior attempt
// at faking an in-app route change via a synthetic link click caused visible
// glitching, so this stays a plain reload. The compact-and-continue flow
// hands off the pending seed through sessionStorage rather than trying to
// keep running past this call.
//
// `suffix` must be a query string (e.g. "?x=1"), never a hash fragment -
// changing only the hash is always a same-document navigation in every
// browser, even when the hash value itself changes, so it would never
// actually reload the page or re-run this content script.
export function navigateToNewChat(suffix = ''): void {
  const match = window.location.pathname.match(PROJECT_PATH_PATTERN);
  const path = match ? `/g/${match[1]}` : '/';
  window.location.assign(`https://chatgpt.com${path}${suffix}`);
}

// Confirms generation actually began before anything starts measuring
// "quiet" - without this gate, a brief pre-stream network gap looks
// identical to "already done".
export async function waitForResponseStart(timeoutMs = 15_000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (document.querySelector(SELECTORS.stopButton)) return true;
    await sleep(150);
  }
  return false;
}

// Only trusting the stop button flipping back to a send button is too
// fragile on its own - it and the DOM writes it gates aren't perfectly in
// phase. Requiring both the button reverting AND the message DOM going quiet
// for a debounce window before extracting text avoids both a false-early
// read mid-stream and a false-complete read from a momentary button flicker.
export async function waitForResponseComplete(timeoutMs = 120_000): Promise<boolean> {
  const start = Date.now();
  const quietMs = 700;
  let lastMutation = Date.now();

  const observer = new MutationObserver(() => {
    lastMutation = Date.now();
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });

  try {
    while (Date.now() - start < timeoutMs) {
      const isQuiet = Date.now() - lastMutation >= quietMs;
      const stillGenerating = document.querySelector(SELECTORS.stopButton) !== null;
      if (isQuiet && !stillGenerating) return true;
      await sleep(150);
    }
    return false;
  } finally {
    observer.disconnect();
  }
}

export async function waitForComposer(timeoutMs = 15_000): Promise<HTMLElement> {
  const start = Date.now();
  let composer = getComposer();
  while (!composer) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for the new chat's message box to appear.");
    }
    await sleep(200);
    composer = getComposer();
  }
  return composer;
}
