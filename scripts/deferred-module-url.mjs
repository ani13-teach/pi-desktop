const prefix = "deferred-module-url:";

/** Expose the emitted entry URL so retries can bypass Chromium's failed-import cache. */
export function deferredModuleUrl() {
  const entries = new Map();
  return {
    name: "deferred-module-url",
    resolveId(id) { if (id.startsWith(prefix)) return "\0" + id; },
    async load(id) {
      if (!id.startsWith("\0" + prefix)) return;
      const target = await this.resolve(id.slice(prefix.length + 1));
      if (!target) this.error(`Cannot resolve ${id}`);
      let reference = entries.get(target.id);
      if (!reference) {
        reference = this.emitFile({ type: "chunk", id: target.id });
        entries.set(target.id, reference);
      }
      return `export default import.meta.ROLLUP_FILE_URL_${reference};`;
    },
  };
}
