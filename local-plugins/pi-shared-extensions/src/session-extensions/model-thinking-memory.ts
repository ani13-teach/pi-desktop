import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  type ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";

type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
type ModelReference = { provider: string; id: string };
type Ledger = Record<string, ThinkingLevel>;
type NotificationContext = Pick<ExtensionContext, "hasUI" | "ui">;

const LEDGER_FILE = "model-thinking-levels.json";

/**
 * 切模型时 pi 可能顺手把等级钳一下，这个变化紧跟着 model_select 到达。
 * 等这个窗口过去再落盘，就能把"用户手动改的"和"切模型顺带钳出来的"分开。
 */
const SETTLE_MS = 150;

const VALID_LEVELS = new Set<ThinkingLevel>([
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

function modelKey(model: ModelReference): string {
  return `${model.provider}/${model.id}`;
}

function loadLedger(path: string): Ledger {
  if (!existsSync(path)) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    console.warn(`[model-thinking-memory] Failed to read ${path}: ${String(error)}`);
    return {};
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    console.warn(`[model-thinking-memory] Invalid ledger ${path}: root must be an object`);
    return {};
  }

  const ledger: Ledger = {};
  for (const [key, level] of Object.entries(parsed)) {
    if (typeof level === "string" && VALID_LEVELS.has(level as ThinkingLevel)) {
      ledger[key] = level as ThinkingLevel;
    } else {
      console.warn(`[model-thinking-memory] Ignoring invalid level for ${key}: ${String(level)}`);
    }
  }
  return ledger;
}

function saveLedger(path: string, ledger: Ledger): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(ledger, null, 2)}\n`, "utf8");
  } catch (error) {
    console.warn(`[model-thinking-memory] Failed to write ${path}: ${String(error)}`);
  }
}

export default function modelThinkingMemory(pi: ExtensionAPI, agentDir: string) {
  const ledgerPath = join(agentDir, LEDGER_FILE);
  let ledger = loadLedger(ledgerPath);
  let pending: { key: string; level: ThinkingLevel } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let ignoreNextChange = false;

  function clearPending(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  }

  function commitPending(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (!pending) return;

    const { key, level } = pending;
    pending = null;

    ledger = { ...loadLedger(ledgerPath), [key]: level };
    saveLedger(ledgerPath, ledger);
    console.log(`[model-thinking-memory] remembered ${key} = ${level}`);
  }

  /** 账本里有记录就套上去；没有就什么都不做，保持 pi 自己的行为。 */
  function applyRemembered(model: ModelReference | undefined, ctx: NotificationContext): void {
    if (!model) return;

    const key = modelKey(model);
    const remembered = ledger[key];
    if (remembered === undefined) {
      console.log(`[model-thinking-memory] No record for ${key}; leaving pi default alone`);
      return;
    }

    const before = pi.getThinkingLevel();
    if (before === remembered) return;

    ignoreNextChange = true;
    pi.setThinkingLevel(remembered);
    const after = pi.getThinkingLevel();
    if (after === before) ignoreNextChange = false;

    if (after !== remembered) {
      console.warn(
        `[model-thinking-memory] ${key}: requested ${remembered}, actual ${after} (clamped)`,
      );
    }
    console.log(`[model-thinking-memory] ${key}: ${before} -> ${after}`);

    if (ctx.hasUI) {
      try {
        ctx.ui.notify(`Thinking level: ${after}`, "info");
      } catch (error) {
        console.warn(`[model-thinking-memory] Failed to notify: ${String(error)}`);
      }
    }
  }

  pi.on("session_start", (_event, ctx) => {
    clearPending();
    ignoreNextChange = false;
    ledger = loadLedger(ledgerPath);
    applyRemembered(ctx.model, ctx);
  });

  pi.on("model_select", (event, ctx) => {
    // 切模型引起的等级变化到这里就丢掉，不算用户手动改的。
    clearPending();
    ledger = loadLedger(ledgerPath);
    applyRemembered(event.model ?? ctx.model, ctx);
  });

  pi.on("thinking_level_select", (event, ctx) => {
    if (ignoreNextChange) {
      ignoreNextChange = false;
      return;
    }

    const model = ctx.model;
    if (!model) return;

    const key = modelKey(model);
    if (ledger[key] === event.level) {
      clearPending();
      return;
    }

    pending = { key, level: event.level };
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(commitPending, SETTLE_MS);
  });

  pi.on("session_shutdown", () => {
    commitPending();
  });
}
