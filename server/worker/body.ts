/**
 * A request's body, or null past `max` bytes. A declared Content-Length past
 * it is refused before a byte is read (a browser declares one for every body
 * it sends here); an undeclared length is counted as it streams, so a body
 * is refused at most a chunk past `max`.
 */
export async function cappedBody(
  request: Request,
  max: number,
): Promise<Uint8Array | null> {
  const declared = request.headers.get('content-length');
  if (declared !== null && !(Number(declared) <= max)) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}
