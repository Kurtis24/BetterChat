import { useEffect, useState } from 'react';
import { hasAnyMessages } from '@/lib/chatgpt-dom';
import { runCompactAndContinue, type CompactStatus } from '@/lib/compact-and-continue';
import { TRIGGER_COMPACT_AND_CONTINUE } from '@/lib/messages';

function labelFor(status: CompactStatus | null): string {
  if (!status) return 'Compact & Continue';
  switch (status.phase) {
    case 'starting-new-chat':
      return 'Starting new chat...';
    case 'error':
      return status.message;
  }
}

export function CompactContinueButton() {
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState<CompactStatus | null>(null);
  const running = status !== null && status.phase !== 'error';

  useEffect(() => {
    setEnabled(hasAnyMessages());
    const id = setInterval(() => setEnabled(hasAnyMessages()), 2000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (status?.phase === 'error') {
      const timer = setTimeout(() => setStatus(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [status]);

  const handleClick = () => {
    if (running) return;
    void runCompactAndContinue(setStatus);
  };

  useEffect(() => {
    const handler = () => {
      if (!running && hasAnyMessages()) void runCompactAndContinue(setStatus);
    };
    window.addEventListener(TRIGGER_COMPACT_AND_CONTINUE, handler);
    return () => window.removeEventListener(TRIGGER_COMPACT_AND_CONTINUE, handler);
  }, [running]);

  return (
    <button
      className={`bc-fab${status?.phase === 'error' ? ' bc-fab-error' : ''}`}
      disabled={!enabled || running}
      onClick={handleClick}
      title={
        enabled
          ? 'Start a fresh chat seeded with the previous response and your typed question'
          : 'Start a conversation first'
      }
    >
      {labelFor(status)}
    </button>
  );
}
