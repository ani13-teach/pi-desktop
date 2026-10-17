export interface ViewportSnapshot {
  scope: string;
  navigation: number;
  following: boolean;
  scrollTop: number;
  anchors: { key: string; offset: number }[];
}

/** Geometry belongs to rendered blocks, not transcript indices or distance from the tail. */
export function captureChatViewport(
  container: HTMLElement,
  content: HTMLElement,
  scope: string,
  navigation: number,
  following: boolean,
): ViewportSnapshot {
  if (following) return { scope, navigation, following, scrollTop: container.scrollTop, anchors: [] };
  const top = container.getBoundingClientRect().top + container.clientTop;
  const blocks = Array.from(content.querySelectorAll<HTMLElement>("[data-scroll-key]"))
    .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    .filter(({ rect }) => rect.height > 0);
  let primary = blocks.findIndex(({ rect }) => rect.bottom > top);
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].rect.top <= top + 16 && blocks[i].rect.bottom > top + 16) primary = i;
  }
  const ordered = primary < 0 ? [] : [
    blocks[primary],
    ...blocks.slice(0, primary).reverse(),
    ...blocks.slice(primary + 1),
  ];
  return {
    scope, navigation, following, scrollTop: container.scrollTop,
    anchors: ordered.map(({ element, rect }) => ({ key: element.dataset.scrollKey!, offset: rect.top - top })),
  };
}

export function getChatViewportTarget(
  snapshot: ViewportSnapshot,
  container: HTMLElement,
  content: HTMLElement,
): number {
  const top = container.getBoundingClientRect().top + container.clientTop;
  const blocks = new Map(Array.from(content.querySelectorAll<HTMLElement>("[data-scroll-key]"))
    .filter((element) => element.getBoundingClientRect().height > 0)
    .map((element) => [element.dataset.scrollKey!, element]));
  for (const anchor of snapshot.anchors) {
    const element = blocks.get(anchor.key);
    if (element) return container.scrollTop + element.getBoundingClientRect().top - top - anchor.offset;
  }
  return Math.min(snapshot.scrollTop, Math.max(0, container.scrollHeight - container.clientHeight));
}

export function createChatMessageKeys() {
  const keys = new WeakMap<object, string>();
  let sequence = 0;
  return (message: object, entryId?: string): string => {
    if (entryId) return `entry:${entryId}`;
    let key = keys.get(message);
    if (!key) {
      key = `live:${++sequence}`;
      keys.set(message, key);
    }
    return key;
  };
}
