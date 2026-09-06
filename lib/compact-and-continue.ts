import { browser } from 'wxt/browser';
import {
  getLastAssistantMessageText,
  navigateToNewChat,
  setComposerText,
  waitAndClickSend,
  waitForComposer,
  waitForResponseComplete,
  waitForResponseStart,
} from './chatgpt-dom';
import { TURN_ERROR, TURN_RESULT, WORKER_PARAM, type RunTurnMessage, type TurnError } from './messages';

const PENDING_TURN_KEY = 'betterchat:pending-turn';

type PendingTurn = { cardId: string; seed: string; startedAt: number };

class TurnFailure extends Error {
  constructor(public error: TurnError) {
    super(error.message);
  }
}

// Runs only in the worker tab. Stashes the turn in sessionStorage - this tab
// is about to hard navigate, which wipes its JS context entirely - then
// reloads to a brand-new chat. resumePendingTurn() picks up from there on
// the next load.
export function startWorkerTurn(message: RunTurnMessage): void {
  const pending: PendingTurn = { cardId: message.cardId, seed: message.seed, startedAt: Date.now() };
  sessionStorage.setItem(PENDING_TURN_KEY, JSON.stringify(pending));
  navigateToNewChat(`?${WORKER_PARAM}=${message.cardId}`);
}

// Called once when the worker tab's content script loads. A no-op unless a
// turn is actually in flight (e.g. the tab's very first load, before
// background has sent any RUN_TURN yet).
export async function resumePendingTurn(): Promise<void> {
  const raw = sessionStorage.getItem(PENDING_TURN_KEY);
  if (!raw) return;
  sessionStorage.removeItem(PENDING_TURN_KEY);
  const { cardId, seed } = JSON.parse(raw) as PendingTurn;

  try {
    await waitForComposer();
    if (!setComposerText(seed)) {
      throw new TurnFailure({ code: 'composer-not-found', message: "Couldn't find the message box." });
    }
    if (!(await waitAndClickSend())) {
      throw new TurnFailure({ code: 'send-never-enabled', message: 'The send button never became active.' });
    }
    if (!(await waitForResponseStart())) {
      throw new TurnFailure({ code: 'response-timeout', message: 'The response never started.' });
    }
    if (!(await waitForResponseComplete())) {
      throw new TurnFailure({ code: 'response-timeout', message: 'The response took too long to finish.' });
    }
    // waitForResponseComplete's stop-button-gone + DOM-quiet signal can fire
    // a beat before the assistant message's text has actually landed (e.g.
    // a brief pause between reasoning steps looks identical to "done") - a
    // short poll here is cheap insurance against that race, rather than
    // failing a turn that would have succeeded a few hundred ms later.
    let answerMarkdown = getLastAssistantMessageText();
    for (let attempt = 0; !answerMarkdown && attempt < 10; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      answerMarkdown = getLastAssistantMessageText();
    }
    if (!answerMarkdown) {
      throw new TurnFailure({ code: 'extract-failed', message: "Couldn't read the response." });
    }
    await browser.runtime.sendMessage({ type: TURN_RESULT, cardId, answerMarkdown });
  } catch (err) {
    const error =
      err instanceof TurnFailure
        ? err.error
        : { code: 'unknown', message: err instanceof Error ? err.message : 'Something went wrong.' };
    await browser.runtime.sendMessage({ type: TURN_ERROR, cardId, error });
  }
}
