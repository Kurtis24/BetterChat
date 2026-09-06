import { browser } from 'wxt/browser';
import {
  GET_SESSION_STATE,
  RENDER_MARKDOWN,
  REQUEST_TURN,
  RUN_TURN,
  SESSION_STATE_UPDATED,
  TURN_ERROR,
  TURN_RESULT,
  WORKER_PARAM,
  type BetterChatMessage,
  type RenderMarkdownMessage,
  type RequestTurnMessage,
  type TurnErrorMessage,
  type TurnResultMessage,
} from '@/lib/messages';
import { getSessionState, initialSessionState, patchSessionState, setSessionState, type SessionState } from '@/lib/session-state';

const CHATGPT_URL_PATTERNS = ['*://chatgpt.com/*', '*://chat.openai.com/*'];

function isWorkerTab(tab: { url?: string }): boolean {
  return (tab.url ?? '').includes(`${WORKER_PARAM}=`);
}

async function broadcastSessionState(state: SessionState): Promise<void> {
  const tabs = await browser.tabs.query({ url: CHATGPT_URL_PATTERNS });
  await Promise.all(
    tabs
      .filter((tab) => !isWorkerTab(tab) && tab.id != null)
      .map((tab) => browser.tabs.sendMessage(tab.id!, { type: SESSION_STATE_UPDATED, state }).catch(() => {})),
  );
}

function tabExists(tabId: number): Promise<boolean> {
  return browser.tabs.get(tabId).then(
    () => true,
    () => false,
  );
}

function waitForTabLoad(tabId: number, timeoutMs = 20_000): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(listener);
    }
    function listener(updatedTabId: number, changeInfo: { status?: string }) {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        cleanup();
        resolve();
      }
    }

    browser.tabs.onUpdated.addListener(listener);
    // Covers the case where the tab already finished loading before this
    // listener was attached (a real possibility given the awaits above it).
    browser.tabs.get(tabId).then((tab) => {
      if (tab.status === 'complete') {
        cleanup();
        resolve();
      }
    });
  });
}

// The content script's RUN_TURN listener is normally attached well before
// Chrome reports the tab as "complete", but this retries a couple of times
// in case of a slow first paint rather than failing the whole turn outright.
async function sendMessageWithRetry(tabId: number, message: BetterChatMessage, attempts = 3): Promise<void> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      await browser.tabs.sendMessage(tabId, message);
      return;
    } catch (err) {
      if (attempt === attempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
}

async function ensureWorkerTab(): Promise<number> {
  const state = await getSessionState();
  if (state.workerTabId != null && (await tabExists(state.workerTabId))) {
    return state.workerTabId;
  }

  const tab = await browser.tabs.create({ url: `https://chatgpt.com/?${WORKER_PARAM}=init`, active: false });
  if (tab.id == null) throw new Error('Failed to create the worker tab.');
  await waitForTabLoad(tab.id);
  await patchSessionState({ workerTabId: tab.id });
  return tab.id;
}

async function handleRequestTurn(message: RequestTurnMessage): Promise<SessionState> {
  const current = await getSessionState();
  const cardId = crypto.randomUUID();
  const previousAnswer = current.turns.length > 0 ? current.turns[current.turns.length - 1].answerMarkdown : null;
  const seed = previousAnswer ? `Previous Response: ${previousAnswer}\n\n${message.question}` : message.question;

  const next = await patchSessionState({
    cardId,
    phase: 'navigating',
    error: null,
    pendingQuestion: message.question,
  });
  await broadcastSessionState(next);

  try {
    const workerTabId = await ensureWorkerTab();
    await sendMessageWithRetry(workerTabId, { type: RUN_TURN, cardId, seed });
  } catch (err) {
    const errored = await patchSessionState({
      phase: 'error',
      error: { code: 'worker-unavailable', message: err instanceof Error ? err.message : 'Could not reach the worker tab.' },
    });
    await broadcastSessionState(errored);
  }

  return next;
}

async function handleTurnResult(message: TurnResultMessage): Promise<void> {
  const current = await getSessionState();
  if (current.cardId !== message.cardId) return; // stale/late result from an abandoned turn - discard
  const next = await patchSessionState({
    turns: [...current.turns, { question: current.pendingQuestion ?? '', answerMarkdown: message.answerMarkdown }],
    pendingQuestion: null,
    phase: 'done',
    error: null,
  });
  await broadcastSessionState(next);
}

async function handleTurnError(message: TurnErrorMessage): Promise<void> {
  const current = await getSessionState();
  if (current.cardId !== message.cardId) return;
  const next = await patchSessionState({ phase: 'error', error: message.error });
  await broadcastSessionState(next);
}

// react-markdown/remark-math/rehype-katex/katex are too heavy to bundle into
// the always-loaded content script (see lib/messages.ts RENDER_MARKDOWN), so
// this injects a separate on-demand script into the requesting tab instead,
// once per tab, and calls the render function it defines on `window`.
const tabsWithRenderer = new Set<number>();

async function handleRenderMarkdown(message: RenderMarkdownMessage, tabId: number | undefined): Promise<string | null> {
  if (tabId == null) return null;
  try {
    if (!tabsWithRenderer.has(tabId)) {
      // chrome.scripting.executeScript's `files` wants extension-root-relative
      // paths with no leading slash, unlike getURL's PublicPath (which this
      // type is borrowed from) - a leading slash makes Chrome fail to
      // resolve the file.
      await browser.scripting.executeScript({ target: { tabId }, files: ['markdown-renderer.js' as '/markdown-renderer.js'] });
      tabsWithRenderer.add(tabId);
    }
    const results = await browser.scripting.executeScript({
      target: { tabId },
      func: (markdown: string) => window.__betterchatRenderMarkdown?.(markdown) ?? null,
      args: [message.markdown],
    });
    return results[0]?.result ?? null;
  } catch {
    return null;
  }
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: BetterChatMessage, sender) => {
    switch (message.type) {
      case GET_SESSION_STATE:
        return getSessionState();
      case REQUEST_TURN:
        return handleRequestTurn(message);
      case TURN_RESULT:
        return handleTurnResult(message);
      case TURN_ERROR:
        return handleTurnError(message);
      case RENDER_MARKDOWN:
        return handleRenderMarkdown(message, sender.tab?.id);
      default:
        return undefined;
    }
  });

  browser.action.onClicked.addListener(async () => {
    const tabs = await browser.tabs.query({ url: CHATGPT_URL_PATTERNS });
    const visibleTab = tabs.find((tab) => !isWorkerTab(tab));
    if (visibleTab?.id != null) {
      await browser.tabs.update(visibleTab.id, { active: true });
      return;
    }
    await browser.tabs.create({ url: 'https://chatgpt.com/' });
  });

  // Tears the worker tab down once nobody's left to use it, and clears the
  // stored workerTabId if it was the worker tab itself that closed (e.g. the
  // user closed it manually) so the next turn recreates it.
  browser.tabs.onRemoved.addListener(async (tabId) => {
    tabsWithRenderer.delete(tabId);
    const current = await getSessionState();
    if (current.workerTabId === tabId) {
      await patchSessionState({ workerTabId: null });
    }

    const remaining = await browser.tabs.query({ url: CHATGPT_URL_PATTERNS });
    const hasVisibleTab = remaining.some((tab) => !isWorkerTab(tab));
    if (hasVisibleTab) return;

    const latest = await getSessionState();
    if (latest.workerTabId != null) {
      await browser.tabs.remove(latest.workerTabId).catch(() => {});
    }
    await setSessionState(initialSessionState);
  });
});
