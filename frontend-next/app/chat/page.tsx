'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';

type Source = { title: string; location?: string | null; excerpt?: string | null; url?: string | null };
type SourceImage = { image_id: string; image_url?: string | null; caption: string; document_name: string };
type Reply = { answer: string; sources: Source[]; images: SourceImage[] };
type Turn = { question: string; reply?: Reply; error?: string };
const example = 'What PPE should employees wear?';

function webUrl(value?: string | null) {
  return value && /^https?:\/\//i.test(value) ? value : undefined;
}

function Evidence({ reply }: { reply: Reply }) {
  return <>
    {reply.sources.length > 0 && <section aria-label="Retrieved sources">
      <h3>Sources</h3>
      {reply.sources.map((source, index) => <details key={index}>
        <summary>{source.title}{source.location && <small> · {source.location}</small>}</summary>
        {source.excerpt && <blockquote>{source.excerpt}</blockquote>}
        {webUrl(source.url) && <a href={webUrl(source.url)} target="_blank" rel="noreferrer">Open original source</a>}
        {!source.excerpt && !webUrl(source.url) && <p>Only the document reference is available.</p>}
      </details>)}
    </section>}
    {reply.images.filter(image => webUrl(image.image_url)).slice(0, 2).map(image =>
      <figure key={image.image_id}><img src={webUrl(image.image_url)} alt={image.caption} loading="lazy" /><figcaption>{image.document_name}</figcaption></figure>
    )}
  </>;
}

export default function Chat() {
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const latest = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    latest.current?.scrollIntoView({ block: 'start' });
  }, [turns]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || lock.current) return;
    lock.current = true;
    setBusy(true);
    setDraft('');
    setTurns(previous => [...previous, { question }]);
    let turn: Turn;
    try {
      const response = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Please try again.');
      turn = { question, reply: result };
    } catch (error) {
      turn = { question, error: error instanceof Error ? error.message : 'Unable to reach the service.' };
      setDraft(current => current || question);
    }
    setTurns(previous => [...previous.slice(0, -1), turn]);
    setBusy(false);
    lock.current = false;
  }

  return <main>
    <header><span className="mark" aria-hidden="true">K</span> Engineering Knowledge Assistant</header>
    {!turns.length && <section className="intro">
      <h1>Ask the engineering<br />knowledge base.</h1>
      <p>Explore engineering procedures and inspect the sources behind each answer.</p>
      <button className="example" onClick={() => { setDraft(example); input.current?.focus(); }}>{example}</button>
    </section>}
    <div aria-label="Conversation">{turns.map((turn, index) => <article key={index} ref={index === turns.length - 1 ? latest : undefined}>
      <h2>{turn.question}</h2>
      {turn.reply && <><Markdown>{turn.reply.answer}</Markdown><Evidence reply={turn.reply} /></>}
      {turn.error && <p role="alert">{turn.error}</p>}
    </article>)}</div>
    <form onSubmit={submit}>
      <label htmlFor="question">Your question</label>
      <textarea id="question" ref={input} maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Ask about an engineering procedure…" rows={2} />
      <div className="actions"><span role="status">{busy ? 'Finding an answer…' : 'Each question is searched independently.'}</span><button disabled={busy || !draft.trim()}>Send</button></div>
    </form>
  </main>;
}
