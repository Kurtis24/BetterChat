import { storage } from 'wxt/utils/storage';
import type { TurnError } from './messages';

// Only the background script reads/writes this. Content scripts don't get
// access to session storage by default (it requires an explicit
// setAccessLevel call from a trusted context, which WXT doesn't wrap), so
// rather than fight that, background stays the single source of truth and
// pushes updates to content scripts over runtime messages instead.
const STORAGE_KEY = 'session:betterchat-session-state';

export type TurnPhase =
  | 'idle'
  | 'navigating'
  | 'waiting-for-composer'
  | 'sending'
  | 'generating'
  | 'done'
  | 'error';

export type CompletedTurn = { question: string; answerMarkdown: string };

export type SessionState = {
  version: 1;
  cardId: string;
  phase: TurnPhase;
  error: TurnError | null;
  turns: CompletedTurn[];
  pendingQuestion: string | null;
  workerTabId: number | null;
};

export const initialSessionState: SessionState = {
  version: 1,
  cardId: '',
  phase: 'idle',
  error: null,
  turns: [],
  pendingQuestion: null,
  workerTabId: null,
};

export async function getSessionState(): Promise<SessionState> {
  return storage.getItem<SessionState>(STORAGE_KEY, { fallback: initialSessionState });
}

export async function setSessionState(state: SessionState): Promise<void> {
  await storage.setItem(STORAGE_KEY, state);
}

export async function patchSessionState(patch: Partial<SessionState>): Promise<SessionState> {
  const next = { ...(await getSessionState()), ...patch };
  await setSessionState(next);
  return next;
}
