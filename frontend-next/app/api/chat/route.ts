export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question || [...question].length > 2000) {
    return Response.json({ error: 'Enter a question of up to 2,000 characters.' }, { status: 422 });
  }

  const backend = process.env.BACKEND_URL || 'http://127.0.0.1:8000';
  const timeout = AbortSignal.timeout(60_000);
  try {
    const response = await fetch(backend.replace(/\/$/, '') + '/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question }),
      signal: AbortSignal.any([request.signal, timeout]),
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('Upstream request failed');
    const result = await response.json();
    if (typeof result?.answer !== 'string' || !Array.isArray(result.sources)) {
      throw new Error('Invalid chat response');
    }
    return Response.json({ answer: result.answer, sources: result.sources, images: result.images ?? [] });
  } catch {
    const error = timeout.aborted ? 'The request timed out. Please try again.' : 'The knowledge service is unavailable. Please try again.';
    return Response.json({ error }, { status: timeout.aborted ? 504 : 502 });
  }
}
