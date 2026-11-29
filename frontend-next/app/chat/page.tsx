'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Markdown from 'react-markdown';

type Source = { title: string; location?: string | null; excerpt?: string | null; url?: string | null };
type SourceImage = { image_id: string; page?: number | null; caption: string; document_name: string };
type Reply = { answer: string; sources: Source[]; images: SourceImage[] };
type Turn = { question: string; reply?: Reply; error?: string; complete?: boolean };
const example = 'What PPE should employees wear?';

function webUrl(value?: string | null) {
  return value && /^https?:\/\//i.test(value) ? value : undefined;
}

function DocumentImage({ image }: { image: SourceImage }) {
  const [failed, setFailed] = useState(false);
  const url = '/api/images/' + encodeURIComponent(image.image_id);
  if (failed) return <details className="missing">
    <summary>Image could not load{image.page != null && ' · Page ' + image.page}</summary>
    <p>{image.document_name}</p><p>{image.caption}</p>
    <button type="button" className="textButton" onClick={() => setFailed(false)}>Reload preview</button>
  </details>;
  return <figure>
    <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={image.caption} onError={() => setFailed(true)} /></a>
    <figcaption>{image.document_name}{image.page != null && ' · Page ' + image.page}</figcaption>
  </figure>;
}

function Evidence({ reply }: { reply: Reply }) {
  return <div className="references">
    {reply.sources.length > 0 && <details className="group">
      <summary>Sources <span>{reply.sources.length}</span></summary>
      {reply.sources.map((source, index) => <details className="source" key={index}>
        <summary>{source.title}{source.location && <small> · {source.location}</small>}</summary>
        {source.excerpt && <blockquote>{source.excerpt}</blockquote>}
        {webUrl(source.url) && <a href={webUrl(source.url)} target="_blank" rel="noreferrer">Open original source</a>}
        {!source.excerpt && !webUrl(source.url) && <p>Only the document reference is available.</p>}
      </details>)}
    </details>}
    {reply.images.length > 0 ? <section aria-label="Document images">
      <h3>Document images</h3>
      <div className="gallery">{reply.images.map(image => <DocumentImage key={image.image_id} image={image} />)}</div>
    </section> : <p className="imageNote">No document images were returned for this answer.</p>}
  </div>;
}

export default function Chat() {
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const scrollArea = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const area = scrollArea.current;
    if (area && follow.current) area.scrollTop = area.scrollHeight;
  }, [turns]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    follow.current = true;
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
            update({ reply: event.reply, complete: true });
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
    <header><div className="bar"><span className="mark" aria-hidden="true">K</span><strong>Engineering Knowledge Assistant</strong></div></header>
    <div className="scrollArea" ref={scrollArea} onScroll={event => {
      const area = event.currentTarget;
      follow.current = area.scrollHeight - area.scrollTop - area.clientHeight < 64;
    }}><div className="thread">
    {!turns.length && <section className="intro">
      <h1>What are you working on?</h1>
      <p>Ask about an engineering procedure and check the original document passages.</p>
      <button className="example" onClick={() => { setDraft(example); input.current?.focus(); }}>{example}</button>
    </section>}
    <div aria-label="Conversation">{turns.map((turn, index) => <article key={index}>
      <div className="question">{turn.question}</div>
      {busy && index === turns.length - 1 && !turn.reply && <p role="status">Searching for sources…</p>}
      {turn.reply && <><div className="answer"><Markdown>{turn.reply.answer}</Markdown></div>{turn.complete && <Evidence reply={turn.reply} />}</>}
      {turn.error && <p role="alert">{turn.error}</p>}
    </article>)}</div></div></div>
    <footer><form onSubmit={submit}>
      <label htmlFor="question">Your question</label>
      <textarea id="question" ref={input} maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Ask about an engineering procedure…" rows={1} onKeyDown={event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }
      }} />
      <div className="actions">{busy
        ? <button type="button" onClick={() => active.current?.abort()}>Stop</button>
        : <button type="submit" disabled={!draft.trim()}>Send</button>}</div>
    </form></footer>
  </main>;
}
