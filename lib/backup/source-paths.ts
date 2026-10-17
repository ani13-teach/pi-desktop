import path from "node:path";

export const sourceAbsolute = (value: string) => path.posix.isAbsolute(value) || path.win32.isAbsolute(value);
export function sourceApi(value: string) { return /^(?:[a-z]:[\\/]|\\\\)/i.test(value) ? path.win32 : path.posix; }
export function resolveSource(base: string, value = ""): string {
  const api=sourceAbsolute(value)?sourceApi(value):sourceApi(base);
  return api.resolve(base,value);
}
export function sourceRelative(base: string, value: string): string | undefined {
  if (sourceApi(base) !== sourceApi(value)) return;
  const api=sourceApi(base),relative=api.relative(base,value);
  if(relative===""||relative!==".."&&!relative.startsWith(".."+api.sep)&&!api.isAbsolute(relative))return relative.split(api.sep).join("/");
}
