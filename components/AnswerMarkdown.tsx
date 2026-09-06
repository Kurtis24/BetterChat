import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { RENDER_MARKDOWN } from '@/lib/messages';
import 'katex/dist/katex.min.css';

export default function AnswerMarkdown({ markdown }: { markdown: string }) {
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHtml(null);
    void browser.runtime.sendMessage({ type: RENDER_MARKDOWN, markdown }).then((rendered: string | null) => {
      if (!cancelled && rendered) setHtml(rendered);
    });
    return () => {
      cancelled = true;
    };
  }, [markdown]);

  if (html == null) return <>{markdown}</>;
  // eslint-disable-next-line react/no-danger
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
