import { openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

export interface NativeUploadInput {
  cwd: string;
  paths: string[];
  conflict?: "error" | "overwrite" | "skip";
}

type UploadRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  bodyStream: ReadableStream<Uint8Array>;
};

/** Files stay on disk until the existing multipart route reads them. */
export async function uploadNativeFiles(
  input: NativeUploadInput,
  request: (input: UploadRequest) => Promise<unknown>,
): Promise<unknown> {
  if (process.env.PI_NATIVE_TRANSPORT !== "stdio") throw new Error("Native upload requires stdio transport");
  if (!input || typeof input.cwd !== "string" || !path.isAbsolute(input.cwd)) throw new Error("cwd must be an absolute path");
  if (!Array.isArray(input.paths) || !input.paths.length || input.paths.some(p => typeof p !== "string" || !path.isAbsolute(p))) throw new Error("Select local files to upload");
  const strategy = input.conflict ?? "error";
  if (!["error", "overwrite", "skip"].includes(strategy)) throw new Error("Invalid conflict strategy");
  const metadata = await Promise.all(input.paths.map(p => stat(p)));
  if (metadata.some(s => !s.isFile())) throw new Error("Select files, not directories");
  if (metadata.some(s => s.size > 25 * 1024 * 1024)) throw new Error("Each upload must be 25MB or smaller");
  if (metadata.reduce((total, s) => total + s.size, 0) > 100 * 1024 * 1024) throw new Error("Uploads must total 100MB or less");
  const form = new FormData();
  for (const source of input.paths) form.append("files", await openAsBlob(source), path.basename(source));
  const multipart = new Request("http://localhost/", { method: "POST", body: form });
  return request({
    method: "POST",
    url: `/api/files/${encodeURIComponent(input.cwd)}?type=upload&conflict=${strategy}`,
    headers: { "content-type": multipart.headers.get("content-type")! },
    bodyStream: multipart.body!,
  });
}
