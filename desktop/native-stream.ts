export const NATIVE_STREAM_CHUNK_BYTES = 256 * 1024;

/** One upstream SSE event can exceed the IPC frame limit. Split bytes, not UTF-8 text. */
export function limitNativeStream(body: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      for (let offset = 0; offset < chunk.length; offset += NATIVE_STREAM_CHUNK_BYTES) {
        controller.enqueue(chunk.subarray(offset, offset + NATIVE_STREAM_CHUNK_BYTES));
      }
    },
  }));
}

export function nativeBufferedStream(base64: string): ReadableStream<Uint8Array> {
  let offset = 0;
  const chars = Math.floor(NATIVE_STREAM_CHUNK_BYTES / 3) * 4;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= base64.length) { base64 = ""; controller.close(); return; }
      controller.enqueue(Buffer.from(base64.slice(offset, offset + chars), "base64"));
      offset += chars;
    },
    cancel() { base64 = ""; },
  });
}
