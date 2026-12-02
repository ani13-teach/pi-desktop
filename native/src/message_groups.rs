use crate::state::{AppState, Phase};
use serde_json::Value;
use std::ops::Range;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MessagePart {
    pub index: usize,
    pub blocks: Option<Range<usize>>,
    pub usage: bool,
}
#[derive(Debug, Clone)]
pub enum Row {
    Message(MessagePart),
    Process {
        anchor: usize,
        parts: Vec<MessagePart>,
        messages: usize,
        tools: usize,
        expanded: bool,
    },
}
fn anchor(message: &Value) -> bool {
    message["role"] == "user"
        || (message["role"] == "custom"
            && message["display"] != false
            && message["customType"] == "compaction")
}
fn blocks(message: &Value) -> &[Value] {
    message["content"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[])
}
fn displayable(state: &AppState, block: &Value) -> bool {
    if crate::subagent_display::hidden_tool(state, block) {
        return false;
    }
    match block["type"].as_str() {
        Some("text") => !block["text"].as_str().unwrap_or("").trim().is_empty(),
        Some("thinking") => {
            block["deferred"] == true || !block["thinking"].as_str().unwrap_or("").trim().is_empty()
        }
        _ => true,
    }
}
fn split(state: &AppState, message: &Value) -> usize {
    let values = blocks(message);
    values
        .iter()
        .rposition(|block| {
            displayable(state, block) && !matches!(block["type"].as_str(), Some("text" | "image"))
        })
        .map(|index| index + 1)
        .unwrap_or(0)
}
fn answer(state: &AppState, message: &Value) -> bool {
    blocks(message)
        .iter()
        .skip(split(state, message))
        .any(|block| {
            displayable(state, block) && matches!(block["type"].as_str(), Some("text" | "image"))
        })
}
fn full(index: usize) -> Row {
    Row::Message(MessagePart {
        index,
        blocks: None,
        usage: true,
    })
}
fn visible(state: &AppState, message: &Value) -> bool {
    !crate::subagent_display::hidden_message(state, message)
        && message["display"] != false
        && message["role"] != "toolResult"
        && (message["role"] != "assistant"
            || blocks(message)
                .iter()
                .any(|block| displayable(state, block))
            || message["stopReason"] == "error")
}
pub fn key(state: &AppState, anchor: usize) -> String {
    state
        .entry_ids
        .get(anchor)
        .filter(|id| !id.is_empty())
        .cloned()
        .unwrap_or_else(|| format!("live-{anchor}"))
}
pub fn row_key(state: &AppState, row: &Row) -> String {
    match row {
        Row::Message(part) => format!("message-{}", key(state, part.index)),
        Row::Process { anchor, .. } => format!("process-{}", key(state, *anchor)),
    }
}
pub fn project(state: &AppState) -> Vec<Row> {
    let messages = &state.messages;
    let is_anchor = |index: usize| {
        anchor(&messages[index])
            || state
                .entry_ids
                .get(index)
                .is_some_and(|id| state.history.standalone.contains(id))
    };
    let mut result = Vec::new();
    let mut index = 0;
    while index < messages.len() {
        if !is_anchor(index) {
            if visible(state, &messages[index]) {
                result.push(full(index));
            }
            index += 1;
            continue;
        }
        let start = index;
        let end = (start + 1..messages.len())
            .find(|index| is_anchor(*index))
            .unwrap_or(messages.len());
        let candidates = || {
            (start + 1..end)
                .rev()
                .filter(|index| messages[*index]["role"] == "assistant")
        };
        let live = end == messages.len() && state.phase == Phase::Running;
        let live_subagent = live
            && (start + 1..end).any(|index| {
                messages[index]["role"] == "assistant"
                    && blocks(&messages[index]).iter().any(|block| {
                        block["type"] == "toolCall"
                            && (block["name"] == "Agent" || block["toolName"] == "Agent")
                            && displayable(state, block)
                    })
            });
        let final_index = if live_subagent {
            candidates().find(|index| visible(state, &messages[*index]))
        } else {
            candidates()
                .find(|index| answer(state, &messages[*index]))
                .or_else(|| candidates().find(|index| visible(state, &messages[*index])))
        };
        let Some(final_index) = final_index.filter(|_| !live || live_subagent) else {
            for index in start..end {
                if visible(state, &messages[index]) {
                    result.push(full(index));
                }
            }
            index = end;
            continue;
        };
        result.push(full(start));
        let split = split(state, &messages[final_index]);
        let has_answer =
            answer(state, &messages[final_index]) || messages[final_index]["stopReason"] == "error";
        let mut parts = Vec::new();
        let mut count = 0;
        let mut tools = 0;
        for index in start + 1..=final_index {
            let message = &messages[index];
            if !visible(state, message) {
                continue;
            }
            if message["role"] == "assistant" {
                let range = 0..if index == final_index {
                    split
                } else {
                    blocks(message).len()
                };
                let items = &blocks(message)[range.clone()];
                if !items.iter().any(|block| displayable(state, block))
                    && !(message["stopReason"] == "error" && index != final_index)
                {
                    continue;
                }
                count += 1;
                tools += items
                    .iter()
                    .filter(|block| block["type"] == "toolCall" && displayable(state, block))
                    .count();
                parts.push(MessagePart {
                    index,
                    blocks: Some(range),
                    usage: index != final_index || !has_answer,
                });
            } else if message["role"] == "custom" {
                count += 1;
                parts.push(MessagePart {
                    index,
                    blocks: None,
                    usage: true,
                });
            } else if message["role"] == "toolResult" {
                parts.push(MessagePart {
                    index,
                    blocks: None,
                    usage: true,
                });
            }
        }
        if count > 0 {
            result.push(Row::Process {
                anchor: start,
                parts,
                messages: count,
                tools,
                expanded: !live && !has_answer,
            });
        }
        if has_answer {
            result.push(Row::Message(MessagePart {
                index: final_index,
                blocks: Some(split..blocks(&messages[final_index]).len()),
                usage: true,
            }));
        }
        for index in final_index + 1..end {
            if visible(state, &messages[index]) {
                result.push(full(index));
            }
        }
        index = end;
    }
    result
}
#[cfg(test)]
mod tests {
    #[test]
    fn native_subagent_controls_and_notifications_leave_no_parent_process_or_tool_result_rows() {
        let mut s = crate::state::AppState::new();
        s.selected = "main".into();
        s.phase = crate::state::Phase::Idle;
        s.messages = vec![
            serde_json::json!({"role":"user","content":"parent"}),
            serde_json::json!({"role":"assistant","content":[{"type":"toolCall","name":"Agent","id":"call","displayOrigin":"pi-subagents"}]}),
            serde_json::json!({"role":"toolResult","toolCallId":"call","content":[{"type":"text","text":"INTERNAL"}]}),
            serde_json::json!({"role":"custom","customType":"subagent-notification","details":{"displayOrigin":"pi-subagents"},"content":"INTERNAL"}),
            serde_json::json!({"role":"assistant","content":[{"type":"text","text":"visible answer"}]}),
        ];
        let rows = super::project(&s);
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().all(|row| matches!(row, super::Row::Message(_))));
        s.sessions = vec![serde_json::json!({"id":"main","relation":{"kind":"subagent"}})];
        assert!(
            super::project(&s)
                .iter()
                .any(|row| matches!(row, super::Row::Process { tools: 1, .. }))
        );
    }

    use super::*;
    use serde_json::json;
    #[test]
    fn row_identity_follows_entry_id_after_prepend_and_empty_ids_do_not_collide() {
        let mut state = AppState::new();
        state.messages = vec![
            json!({"role":"user","content":"same"}),
            json!({"role":"user","content":"same"}),
        ];
        state.entry_ids = vec!["persisted".into(), "".into()];
        assert_eq!(row_key(&state, &full(0)), "message-persisted");
        assert_eq!(key(&state, 1), "live-1");
        state
            .messages
            .insert(0, json!({"role":"user","content":"same"}));
        state.entry_ids.insert(0, "older".into());
        assert_eq!(row_key(&state, &full(1)), "message-persisted");
    }
    #[test]
    fn prepend_redundant_history_keeps_reader_fixed_on_every_frame_and_wheel_moves_only_locally() {
        let message = || json!({"role":"assistant","content":[{"type":"text","text":"Repeated historical content. ".repeat(28)}]});
        for size in [(900.0, 650.0), (1100.0, 650.0)] {
            let mut state = AppState::new();
            state.phase = Phase::Idle;
            state.selected = "history".into();
            state.messages = (100..180).map(|_| message()).collect();
            state.entry_ids = (100..180).map(|i| format!("entry-{i}")).collect();
            let mut rt = rune::Runtime::new(
                state,
                crate::view::view,
                size,
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..20 {
                rt.frame(1.0 / 60.0);
            }
            rt.update(|_, tx| tx.scroll_key_to("message-entry-140", 40.0));
            for _ in 0..20 {
                rt.frame(1.0 / 60.0);
            }
            let before = rt.presented("message-entry-140").expect("reader row").0[1];
            rt.update(|s, _| {
                s.messages.splice(0..0, (0..100).map(|_| message()));
                s.entry_ids
                    .splice(0..0, (0..100).map(|i| format!("entry-{i}")));
            });
            for _ in 0..30 {
                rt.frame(1.0 / 60.0);
                let after = rt
                    .presented("message-entry-140")
                    .expect("same reader row after prepend")
                    .0[1];
                assert!(
                    (after - before).abs() <= 1.0,
                    "reader moved {before} -> {after}"
                );
            }
            let viewport = rt.presented("chat-scroll").unwrap().0;
            rt.wheel(viewport[0] + 80.0, viewport[1] + 100.0, 60.0);
            for _ in 0..30 {
                rt.frame(1.0 / 60.0);
            }
            let after = rt
                .presented("message-entry-140")
                .expect("wheel must not jump away")
                .0[1];
            assert!(
                after > before && after - before <= 100.0,
                "wheel moved {before} -> {after}"
            );
        }
    }
    #[test]
    fn completed_thinking_turn_hides_process_and_keeps_original_block_indices() {
        let mut state = AppState::new();
        state.phase = Phase::Idle;
        state.messages = vec![
            json!({"role":"user","content":"question"}),
            json!({"role":"assistant","content":[{"type":"thinking","thinking":"first"},{"type":"text","text":"answer"}]}),
        ];
        let rows = project(&state);
        assert_eq!(rows.len(), 3);
        assert!(
            matches!(&rows[1],Row::Process{messages:1,expanded:false,parts,..}if parts[0].blocks==Some(0..1)&&!parts[0].usage)
        );
        assert!(matches!(&rows[2],Row::Message(part)if part.blocks==Some(1..2)&&part.usage));
        state.phase = Phase::Running;
        let rows = project(&state);
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().all(|row| matches!(row, Row::Message(_))));
    }
    #[test]
    fn completed_turn_without_answer_defaults_process_open() {
        let mut state = AppState::new();
        state.phase = Phase::Idle;
        state.messages = vec![
            json!({"role":"user"}),
            json!({"role":"assistant","content":[{"type":"thinking","thinking":"only thinking"}]}),
        ];
        assert!(matches!(
            &project(&state)[1],
            Row::Process { expanded: true, .. }
        ));
    }
}
