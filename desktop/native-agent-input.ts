import { openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { MAX_ATTACHED_IMAGES, MAX_ATTACHED_IMAGE_BYTES } from "../lib/image-attachments.ts";

export interface NativeAgentInput {
  sessionId: string;
  command: { type: "prompt"; message: string; streamingBehavior?: "steer" | "followUp" };
  images: { path: string; mimeType: string }[];
}
type MultipartRequest = {
  url: string;
  method: "POST";
  headers: Record<string, string>;
  bodyStream: ReadableStream<Uint8Array>;
};

/** Preserve the existing agent multipart validation without embedding images in IPC JSON. */
export async function sendNativeAgentInput<T>(input: NativeAgentInput, request: (input: MultipartRequest) => Promise<T>): Promise<T> {
  if (process.env.PI_NATIVE_TRANSPORT !== "stdio") throw new Error("Native image input requires stdio transport");
  if (!input || typeof input.sessionId !== "string" || !/^[a-zA-Z0-9-]+$/.test(input.sessionId)) throw new Error("Invalid session ID");
  if (input.command?.type !== "prompt" || typeof input.command.message !== "string") throw new Error("Invalid prompt command");
  if (input.command.streamingBehavior !== undefined && !["steer", "followUp"].includes(input.command.streamingBehavior)) throw new Error("Invalid streaming behavior");
  if (!Array.isArray(input.images) || input.images.length > MAX_ATTACHED_IMAGES) throw new Error("Too many images");
  if (input.images.some(image => !image || typeof image.path !== "string" || !path.isAbsolute(image.path) || typeof image.mimeType !== "string" || !image.mimeType.startsWith("image/"))) throw new Error("Invalid image attachment");
  const metadata = await Promise.all(input.images.map(image => stat(image.path)));
  if (metadata.some(file => !file.isFile() || file.size > MAX_ATTACHED_IMAGE_BYTES)) throw new Error("Each image must be a file of 10MB or smaller");
  const form = new FormData();
  form.append("command", JSON.stringify({ type: "prompt", message: input.command.message, ...(input.command.streamingBehavior ? { streamingBehavior: input.command.streamingBehavior } : {}) }));
  for (const image of input.images) form.append("image", await openAsBlob(image.path, { type: image.mimeType }), path.basename(image.path));
  const multipart = new Request("http://localhost/", { method: "POST", body: form });
  return request({
    url: `/api/agent/${input.sessionId}`,
    method: "POST",
    headers: { "content-type": multipart.headers.get("content-type")! },
    bodyStream: multipart.body!,
  });
}
