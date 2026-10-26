/** Match the SDK models.json reader: BOM, line comments and trailing commas. */
export function parseModelsConfigJson(content: string): Record<string, unknown> {
  return JSON.parse(content.replace(/^\uFEFF/, "")
    .replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*/g, match => match[0] === '"' ? match : "")
    .replace(/"(?:\\.|[^"\\])*"|,(\s*[}\]])/g, (match, tail) => tail ?? (match[0] === '"' ? match : "")));
}
