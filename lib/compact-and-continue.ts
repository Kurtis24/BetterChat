import {
  getComposerText,
  getLastAssistantMessageText,
  hasAnyMessages,
  navigateToNewChat,
  setComposerText,
  waitAndClickSend,
  waitForComposer,
} from './chatgpt-dom';
import { hideTransitionOverlay, showTransitionOverlay } from './transition-overlay';

const PENDING_SEED_KEY = 'betterchat:pending-seed';

export type CompactStatus = { phase: 'starting-new-chat' } | { phase: 'error'; message: string };

// Carries forward the last actual response instead of asking the model to
// summarize itself - that step was inconsistent (different summary every
// time) and cost an extra round trip. The last response is already sitting
// in the DOM, so this is instant and deterministic.
export async function runCompactAndContinue(onStatus: (status: CompactStatus) => void): Promise<void> {
  if (!hasAnyMessages()) {
    onStatus({ phase: 'error', message: 'Start a conversation first.' });
    return;
  }

  const question = getComposerText();
  if (!question) {
    onStatus({ phase: 'error', message: 'Type your next question first.' });
    return;
  }

  const previousResponse = getLastAssistantMessageText();
  if (!previousResponse) {
    onStatus({ phase: 'error', message: "Couldn't read the previous response." });
    return;
  }

  onStatus({ phase: 'starting-new-chat' });
  // Covers the current page until the destination page's resumePendingSeed()
  // takes over and hides it. If navigation never actually happens for some
  // reason, this safety timer keeps the overlay from getting stuck forever.
  showTransitionOverlay();
  const safety = setTimeout(hideTransitionOverlay, 10_000);

  try {
    const seed = `Previous Response: ${previousResponse}\n\n${question}`;
    sessionStorage.setItem(PENDING_SEED_KEY, JSON.stringify({ seed }));
    navigateToNewChat();
  } catch (err) {
    clearTimeout(safety);
    hideTransitionOverlay();
    onStatus({ phase: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' });
  }
}

// Called once when the content script loads. If a compact-and-continue run
// just navigated us here, this picks up the handoff and pastes the seed into
// the (now fresh) chat's composer. A no-op on any normal page load.
export async function resumePendingSeed(): Promise<void> {
  const raw = sessionStorage.getItem(PENDING_SEED_KEY);
  if (!raw) return;
  sessionStorage.removeItem(PENDING_SEED_KEY);

  // Re-shows (or, for a soft navigation, simply keeps) the overlay from
  // before the navigation - either way the user never sees the fresh chat's
  // own blank/loading state underneath.
  showTransitionOverlay();
  try {
    const { seed } = JSON.parse(raw) as { seed: string };
    await waitForComposer();
    if (!setComposerText(seed)) return;
    if (!(await waitAndClickSend())) {
      console.warn('BetterChat: send button never became enabled - message left pre-filled for manual send.');
    }
  } catch {
    // Best effort - if this fails there's nothing destructive to undo, the
    // user just lands on a plain fresh chat instead of a pre-filled one.
  } finally {
    hideTransitionOverlay();
  }
}
