import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("./ChatWindow.tsx", import.meta.url), "utf8");

test("groups live subagent calls without opening their process by default", () => {
  assert.match(source, /const liveSubagentEnd = isLiveTail \? findLiveSubagentProcessEnd\(messages, userIdx, endIdx, displayOptions\) : -1/);
  assert.match(source, /if \(isLiveTail && liveSubagentEnd < 0\)/);
  assert.match(source, /const finalAssistantIdx = liveSubagentEnd >= 0\s*\? liveSubagentEnd/);
  assert.match(source, /<ProcessDetailsGroup[^>]*defaultExpanded=\{!isLiveTail && !finalAnswerMessage\}/);
  assert.match(source, /processViews\.push\(<MessageView key="live-process"/);
  assert.match(source, /splitFinalAssistantBlocks\(streamingMessage, \{ \.\.\.displayOptions, isStreaming: true \}\)/);
  assert.match(source, /streamingProcessAnswer = withAssistantBlocks\(streamingMessage, streamingSplit\.answerBlocks\)/);
  assert.match(source, /\(!streamingInProcess \|\| streamingProcessAnswer\)/);
  assert.match(source, /onClick=\{\(\) => setExpanded\(\(v\) => !v\)\}/);
  assert.match(source, /if \(reveal\) setExpanded\(true\)/);
  assert.doesNotMatch(source, /onBeforeResize|onAfterResize|viewportAnchor/);
});

test("filters hidden messages before card creation and only creates nonempty process groups", () => {
  const renderStart = source.indexOf("const renderMessage =");
  const visibilityGuard = source.indexOf("if (!isDisplayableMessage(msg, displayOptions)) return null;", renderStart);
  const cardStart = source.indexOf("<MessageView", renderStart);
  assert.ok(visibilityGuard > renderStart && visibilityGuard < cardStart);
  const customStart = source.indexOf('if (processMessage.role === "custom")');
  const customGuard = source.indexOf("if (!isDisplayableMessage(processMessage, displayOptions)) continue;", customStart);
  const append = source.indexOf("processViews.push", customStart);
  assert.ok(customGuard > customStart && customGuard < append);
  assert.match(source, /if \(processViews\.length > 0\) \{/);
  assert.match(source, /messageKeyFor\(messages\[idx\], entryIds\[idx\]\)/);
});

test("expands process details when a completed turn has no final answer", () => {
  assert.match(source, /const \[expanded, setExpanded\] = useState\(defaultExpanded\)/);
  assert.match(source, /defaultExpanded=\{!isLiveTail && !finalAnswerMessage\}/);
});
