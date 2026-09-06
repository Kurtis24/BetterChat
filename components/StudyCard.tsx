import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { browser } from 'wxt/browser';
import AnswerMarkdown from './AnswerMarkdown';
import { GET_SESSION_STATE, REQUEST_TURN, SESSION_STATE_UPDATED, type BetterChatMessage } from '@/lib/messages';
import { hideTransitionOverlay } from '@/lib/transition-overlay';
import type { SessionState } from '@/lib/session-state';

const BUSY_PHASES: SessionState['phase'][] = ['navigating', 'waiting-for-composer', 'sending', 'generating'];

function statusLabel(phase: SessionState['phase']): string {
  switch (phase) {
    case 'navigating':
      return 'Starting a fresh chat…';
    case 'waiting-for-composer':
      return 'Getting ready…';
    case 'sending':
      return 'Sending…';
    case 'generating':
      return 'Thinking…';
    default:
      return 'Working…';
  }
}

export function StudyCard() {
  const [state, setState] = useState<SessionState | null>(null);
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const hasHiddenCover = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void browser.runtime.sendMessage({ type: GET_SESSION_STATE }).then((initial: SessionState) => {
      if (!cancelled) setState(initial);
    });
    const listener = (message: BetterChatMessage) => {
      if (message.type === SESSION_STATE_UPDATED) setState(message.state);
    };
    browser.runtime.onMessage.addListener(listener);
    return () => {
      cancelled = true;
      browser.runtime.onMessage.removeListener(listener);
    };
  }, []);

  // The cover shown at document_start stays up until the card has actually
  // rendered real content, so the real ChatGPT UI is never visible even for
  // a frame - only removed once, the first time state arrives.
  useEffect(() => {
    if (state && !hasHiddenCover.current) {
      hasHiddenCover.current = true;
      hideTransitionOverlay();
    }
  }, [state]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [state?.turns.length, state?.pendingQuestion]);

  if (!state) return null;

  const busy = BUSY_PHASES.includes(state.phase);

  function submit(question: string) {
    if (busy || !question.trim()) return;
    setDraft('');
    void browser.runtime.sendMessage({ type: REQUEST_TURN, question: question.trim() });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submit(draft);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit(draft);
    }
  }

  function retry() {
    if (state?.pendingQuestion) submit(state.pendingQuestion);
  }

  return (
    <div className="bc-root">
      <div className="bc-scroll" ref={scrollRef}>
        {state.turns.length === 0 && !state.pendingQuestion && (
          <div className="bc-empty">
            Ask a question to get started. Every turn starts a fresh chat behind the scenes, so only the last
            answer carries forward as context.
          </div>
        )}
        {state.turns.map((turn, i) => (
          <div className="bc-turn" key={i}>
            <div className="bc-question">{turn.question}</div>
            <div className="bc-answer">
              <AnswerMarkdown markdown={turn.answerMarkdown} />
            </div>
          </div>
        ))}
        {state.pendingQuestion && (
          <div className="bc-turn">
            <div className="bc-question">{state.pendingQuestion}</div>
            {state.phase === 'error' && state.error ? (
              <div className="bc-error">
                {state.error.message}
                <button className="bc-retry" onClick={retry} type="button">
                  Retry
                </button>
              </div>
            ) : (
              <div className="bc-status">{statusLabel(state.phase)}</div>
            )}
          </div>
        )}
      </div>
      <form className="bc-composer" onSubmit={handleSubmit}>
        <textarea
          className="bc-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={busy ? 'Working on the last question…' : 'Ask a question…'}
          disabled={busy}
        />
        <button className="bc-send" type="submit" disabled={busy || !draft.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}
