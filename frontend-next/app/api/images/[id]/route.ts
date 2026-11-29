export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return new Response(null, { status: 404 });
  }
  const backend = process.env.BACKEND_URL || 'http://127.0.0.1:8000';
  try {
    const response = await fetch(backend.replace(/\/$/, '') + '/chat/images/' + id, {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]), cache: 'no-store',
    });
    if (!response.ok) return new Response(null, { status: response.status });
    return new Response(response.body, { headers: {
      'Content-Type': response.headers.get('content-type') || 'application/octet-stream',
      'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff',
    } });
  } catch {
    return new Response(null, { status: 502 });
  }
}
