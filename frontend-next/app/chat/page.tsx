'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';

type Source = { title: string; location?: string | null; excerpt?: string | null; url?: string | null };
type SourceImage = { image_id: string; page?: number | null; caption: string; document_name: string };
type Reply = { answer: string; sources: Source[]; images: SourceImage[] };
type Turn = { question: string; reply?: Reply; error?: string };
const example = 'What PPE should employees wear?';

function webUrl(value?: string | null) {
  return value && /^https?:\/\//i.test(value) ? value : undefined;
}

function DocumentImage({ image }: { image: SourceImage }) {
  const [failed, setFailed] = useState(false);
  const url = '/api/images/' + encodeURIComponent(image.image_id);
  return <figure>
    {failed ? <p>Image unavailable. <button type="button" onClick={() => setFailed(false)}>Retry image</button></p>
      : <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={image.caption} onError={() => setFailed(true)} /></a>}
    <figcaption>{image.document_name}{image.page != null && ' · Page ' + image.page}</figcaption>
  </figure>;
}

function Evidence({ reply }: { reply: Reply }) {
  return <>
    {reply.images.length > 0 && <section><h3>Document images</h3><div className="gallery">{reply.images.slice(0, 2).map(image => <DocumentImage key={image.image_id} image={image} />)}</div></section>}
    {reply.sources.length > 0 && <section aria-label="Retrieved sources">
      <h3>Sources</h3>
      {reply.sources.map((source, index) => <details key={index}>
        <summary>{source.title}{source.location && <small> · {source.location}</small>}</summary>
        {source.excerpt && <blockquote>{source.excerpt}</blockquote>}
        {webUrl(source.url) && <a href={webUrl(source.url)} target="_blank" rel="noreferrer">Open original source</a>}
        {!source.excerpt && !webUrl(source.url) && <p>Only the document reference is available.</p>}
      </details>)}
    </section>}
  </>;
}

export default function Chat() {
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const latest = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    latest.current?.scrollIntoView({ block: 'start' });
  }, [turns.length]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setDraft('');
    setTurns(previous => [...previous, { question }]);
    function update(patch: Partial<Turn>) {
      setTurns(previous => [...previous.slice(0, -1), { ...previous[previous.length - 1], ...patch }]);
    }
    try {
      const response = await fetch('/api/chat', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      if (!response.ok || !response.body) throw new Error('The knowledge service is unavailable. Please try again.');
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      let answer = '';
      let completed = false;
      while (!completed) {
        const { value, done } = await reader.read();
        if (done) throw new Error('Connection interrupted. Please try again.');
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line);
          if (event.type === 'delta') {
            answer += event.text;
            update({ reply: { answer, sources: [], images: [] } });
          } else if (event.type === 'done') {
            update({ reply: event.reply });
            completed = true;
          } else if (event.type === 'error') {
            throw new Error(event.message);
          }
        }
      }
    } catch (error) {
      const message = controller.signal.aborted ? 'Response stopped.' : error instanceof Error ? error.message : 'Connection interrupted.';
      update({ error: message });
      setDraft(current => current || question);
    } finally {
      controller.abort();
      active.current = null;
      setBusy(false);
    }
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
      {busy && index === turns.length - 1 && !turn.reply && <p role="status">Searching for sources…</p>}
      {turn.reply && <><Markdown>{turn.reply.answer}</Markdown><Evidence reply={turn.reply} /></>}
      {turn.error && <p role="alert">{turn.error}</p>}
    </article>)}</div>
    <form onSubmit={submit}>
      <label htmlFor="question">Your question</label>
      <textarea id="question" ref={input} maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Ask about an engineering procedure…" rows={2} onKeyDown={event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }
      }} />
      <div className="actions"><span>Shift + Enter for a new line</span>{busy
        ? <button type="button" onClick={() => active.current?.abort()}>Stop</button>
        : <button type="submit" disabled={!draft.trim()}>Send</button>}</div>
    </form>
  </main>;
}
