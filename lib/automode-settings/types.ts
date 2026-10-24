export type ClassifierReasoningLevel = "low" | "medium" | "high" | "xhigh" | "max";

export type LogConfig = {
  enabled: boolean;
  /** When true, also log classifier prompt/response payloads. */
  classifierIo: boolean;
};

export type AutoModeSettings = {
  enabled?: boolean;
  classifierModel?: string;
  /** Ordered fallback classifier models. */
  classifierFallbackModels?: string[];
  classifierReasoningLevel?: ClassifierReasoningLevel;
  /** When true, read-only tools (read/grep/find/ls) are classified instead of auto-allowed. */
  classifyReadOnlyTools?: boolean;
  /** Override the fast-stage completion token budget (default 512). */
  fastClassifierMaxTokens?: number;
  /** Per-request timeout for classifier completions in milliseconds (default 20000). */
  classifierTimeoutMs?: number;
  /** When true, file tools whose resolved path is inside the working directory are allowed deterministically (no classifier), and outside-CWD file access is classified. */
  allowInsideWorkingDirectory?: boolean;
  /** Path glob patterns (file tools) that are always denied before the classifier. Supports `~` and `*` (matches any characters, including `/`). */
  deniedPaths?: unknown;
  maxUserTranscriptTokens?: number;
  maxToolTranscriptTokens?: number;
  environment?: unknown;
  allow?: unknown;
  protectedPaths?: unknown;
  soft_deny?: unknown;
  softDeny?: unknown;
  hard_deny?: unknown;
  hardDeny?: unknown;
  log?: Partial<LogConfig>;
};

export type SettingsFile = {
  autoMode?: AutoModeSettings;
  permissions?: {
    deny?: unknown;
    ask?: unknown;
    /**
     * Deterministic allow tier: matching calls skip the classifier only. Read
     * from user-owned config sources, never shared project config.
     */
    allow?: unknown;
  };
};

export type LoadedSettingsFile = {
  path: string;
  settings?: SettingsFile;
  diagnostics: string[];
};

export type EffectiveConfig = {
  enabled: boolean;
  classifierModel?: string;
  classifierFallbackModels: string[];
  classifierReasoningLevel?: ClassifierReasoningLevel;
  classifyReadOnlyTools: boolean;
  fastClassifierMaxTokens: number;
  classifierTimeoutMs: number;
  allowInsideWorkingDirectory: boolean;
  deniedPaths: string[];
  maxUserTranscriptTokens: number;
  maxToolTranscriptTokens: number;
  log: LogConfig;
};


export type SettingsSources = {
  globalSettings?: SettingsFile[];
  projectLocalSettings?: SettingsFile[];
  projectSharedSettings?: SettingsFile[];
  inlineSettings?: SettingsFile[];
};

export type ConfigLoadResult = {
  config: EffectiveConfig;
  diagnostics: string[];
};

