import type { InlineExtension, LoadExtensionsResult } from "@earendil-works/pi-coding-agent";
import { createProjectCommandBashFactory } from "../local-plugins/pi-shared-extensions/src/project-command-env";
export { sanitizeProjectCommandEnvironment, createProjectCommandBashOperations } from "../local-plugins/pi-shared-extensions/src/project-command-env";

const HOST_EXTENSION_NAME = "pi-desktop-project-command-environment";
const HOST_EXTENSION_PATH = `<inline:${HOST_EXTENSION_NAME}>`;

export function createProjectCommandBashExtension(options: Parameters<typeof createProjectCommandBashFactory>[0]): InlineExtension {
  return { name: HOST_EXTENSION_NAME, hidden: true, factory: createProjectCommandBashFactory(options) };
}

export function preferUserBashExtension(base: LoadExtensionsResult): LoadExtensionsResult {
  const hostExtensionIndex = base.extensions.findIndex((extension) => extension.path === HOST_EXTENSION_PATH);
  if (hostExtensionIndex < 0) return base;

  const userBashOwner = base.extensions
    .slice(0, hostExtensionIndex)
    .find((extension) => extension.tools.has("bash"));
  if (!userBashOwner) return base;

  return {
    ...base,
    extensions: base.extensions.filter((_, index) => index !== hostExtensionIndex),
    errors: base.errors.filter((error) => !(
      error.path === HOST_EXTENSION_PATH
      && error.error === `Tool "bash" conflicts with ${userBashOwner.path}`
    )),
  };
}
