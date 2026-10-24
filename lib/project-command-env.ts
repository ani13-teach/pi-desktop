import { createLocalBashOperations, getAgentDir, type BashOperations } from "@earendil-works/pi-coding-agent";
import { join } from "node:path";

type ProjectCommandBashOperationsOptions = {
  agentBinDir?: string;
  baseEnvironment?: NodeJS.ProcessEnv;
  localOperations?: BashOperations;
  platform?: NodeJS.Platform;
  shellPath?: string;
};

export function sanitizeProjectCommandEnvironment(
  baseEnvironment: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const environment = { ...baseEnvironment };
  for (const name of Object.keys(environment)) {
    const comparableName = platform === "win32" ? name.toUpperCase() : name;
    if (comparableName === "PORT" || comparableName === "NODE_ENV" || comparableName.startsWith("NEXT_")) delete environment[name];
  }
  return environment;
}

export function createProjectCommandBashOperations(
  options: ProjectCommandBashOperationsOptions = {},
): BashOperations {
  const {
    agentBinDir = join(getAgentDir(), "bin"),
    baseEnvironment = process.env,
    localOperations = createLocalBashOperations({ shellPath: options.shellPath }),
    platform = process.platform,
  } = options;
  return {
    exec(command, cwd, executionOptions) {
      const environment = sanitizeProjectCommandEnvironment(executionOptions.env ?? baseEnvironment, platform);
      const pathKey = platform === "win32"
        ? Object.keys(environment).find(name => name.toUpperCase() === "PATH") ?? "PATH"
        : "PATH";
      const delimiter = platform === "win32" ? ";" : ":";
      const currentPath = environment[pathKey] ?? "";
      if (!currentPath.split(delimiter).includes(agentBinDir)) {
        environment[pathKey] = [agentBinDir, currentPath].filter(Boolean).join(delimiter);
      }
      return localOperations.exec(command, cwd, { ...executionOptions, env: environment });
    },
  };
}
