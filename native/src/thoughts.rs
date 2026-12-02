use crate::{
    bridge::encode_path,
    i18n::t as tr,
    state::{AppState, Event, Phase},
};
use rune::{El, TextStyle, col, icon, row, text};
use rune_kit::Kit;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Clone, Debug, Hash, PartialEq, Eq)]
pub struct BlockKey {
    pub entry: String,
    pub block: usize,
}
#[derive(Default)]
pub struct Thoughts {
    expanded: HashMap<BlockKey, bool>,
    pending: HashSet<BlockKey>,
    content: HashMap<BlockKey, Result<String, String>>,
    order: VecDeque<BlockKey>,
}
pub struct Loaded {
    pub revision: u64,
    pub key: BlockKey,
    pub result: Result<String, String>,
}
impl Thoughts {
    pub fn key(s: &AppState, message: usize, block: usize) -> BlockKey {
        BlockKey {
            entry: s
                .entry_ids
                .get(message)
                .filter(|id| !id.is_empty())
                .cloned()
                .unwrap_or_else(|| format!("live-{message}")),
            block,
        }
    }
    fn open(&self, key: &BlockKey, default: bool) -> bool {
        self.expanded.get(key).copied().unwrap_or(default)
    }
    pub fn reset_expanded(&mut self) {
        self.expanded.clear();
    }
    fn insert(&mut self, key: BlockKey, result: Result<String, String>) {
        self.order.retain(|existing| existing != &key);
        self.order.push_back(key.clone());
        self.content.insert(key, result);
        while self.order.len() > 128 {
            if let Some(key) = self.order.pop_front() {
                self.content.remove(&key);
            }
        }
    }
}
impl AppState {
    pub fn toggle_thought(&mut self, key: BlockKey) {
        let open = self.thoughts.open(&key, self.preferences.thinking_expanded);
        self.thoughts.expanded.insert(key.clone(), !open);
        if !open && self.thoughts.content.get(&key).is_some_and(Result::is_err) {
            self.thoughts.content.remove(&key);
        }
    }
    fn ensure_thought(&mut self, key: BlockKey) {
        if self.client.is_none()
            || self.selected.is_empty()
            || !self.entry_ids.contains(&key.entry)
            || !self.thoughts.open(&key, self.preferences.thinking_expanded)
            || self.thoughts.pending.contains(&key)
            || self.thoughts.content.contains_key(&key)
        {
            return;
        }
        self.thoughts.pending.insert(key.clone());
        let revision = self.revision;
        let session = encode_path(&self.selected);
        self.worker(move |client, emitter| {
            let result = client
                .http(
                    &format!(
                        "/api/sessions/{session}/entries/{}/thinking?blockIndex={}",
                        encode_path(&key.entry),
                        key.block
                    ),
                    None,
                )
                .and_then(|value| {
                    value["thinking"]
                        .as_str()
                        .map(str::to_owned)
                        .ok_or_else(|| "思考响应格式错误".into())
                });
            emitter.send(Event::Thought(Loaded {
                revision,
                key,
                result,
            }));
        });
    }
    pub fn thought_loaded(&mut self, loaded: Loaded) {
        if loaded.revision != self.revision {
            return;
        }
        if self.thoughts.pending.remove(&loaded.key) {
            self.thoughts.insert(loaded.key, loaded.result);
        }
    }
}
fn preview(value: &str) -> String {
    let snippet = value
        .trim_start()
        .split(['\r', '\n'])
        .next()
        .unwrap_or("")
        .chars()
        .take(240)
        .collect::<String>()
        .trim_end()
        .to_owned();
    let mut output = String::new();
    let mut image = false;
    for event in pulldown_cmark::Parser::new(&snippet) {
        match event {
            pulldown_cmark::Event::Start(pulldown_cmark::Tag::Image { .. }) => image = true,
            pulldown_cmark::Event::End(pulldown_cmark::TagEnd::Image) => image = false,
            pulldown_cmark::Event::Text(value) | pulldown_cmark::Event::Code(value) if !image => {
                output.push_str(&value)
            }
            _ => {}
        }
    }
    output
}
pub fn view(s: &AppState, message: usize, block_index: usize, block: &Value, k: &Kit) -> El {
    let raw = block["thinking"].as_str().unwrap_or("");
    let deferred = block["deferred"] == true;
    if raw.trim().is_empty()
        && !deferred
        && !(s.phase == Phase::Running && message + 1 == s.messages.len())
    {
        return col();
    }
    let key = Thoughts::key(s, message, block_index);
    let expanded = s.thoughts.open(&key, s.preferences.thinking_expanded);
    let size = (k.ty.body.size - 3.0).max(9.0);
    let font = TextStyle {
        size,
        line_height: size * 1.5,
        ..k.ty.mono
    };
    let toggle_key = key.clone();
    let mut toggle = row()
        .min_h(size * 1.5)
        .gap(6.0)
        .center_y()
        .role("button")
        .expanded(expanded)
        .label(tr("i18n.thinking"))
        .focusable(true)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .focus_ring_radius(4.0)
        .hit()
        .on_press(move |s: &mut AppState| s.toggle_thought(toggle_key.clone()))
        .child(
            icon(
                if expanded {
                    &crate::icons::THINKING_ACTIVE
                } else {
                    &crate::icons::THINKING
                },
                14.0,
            )
            .color(if expanded {
                rune::color::hex("#d4a017").unwrap()
            } else {
                k.c.text_muted
            }),
        )
        .key(format!("thought-{message}-{block_index}"));
    if !expanded {
        let snippet = preview(raw);
        toggle = toggle.grow(1.0).min_w(0.0).child(
            text(if snippet.is_empty() {
                "...".into()
            } else {
                snippet
            })
            .font(font)
            .color(k.c.text_muted)
            .truncate(),
        );
    }
    let mut container = row()
        .items_start()
        .w_full()
        .min_w(0.0)
        .gap(6.0)
        .px(10.0)
        .py(6.0)
        .radius(7.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.bg_base)
        .child(toggle);
    if expanded {
        let (content, error) = if !deferred {
            (raw.to_owned(), false)
        } else {
            match s.thoughts.content.get(&key) {
                Some(Ok(value)) => (value.clone(), false),
                Some(Err(error)) => (tr(error), true),
                None => (tr("i18n.loadingThinking"), false),
            }
        };
        container = container.child(
            text(content)
                .font(font)
                .color(if error { k.c.danger.fg } else { k.c.text_muted })
                .wrap()
                .selectable(true)
                .grow(1.0)
                .min_w(0.0)
                .key(format!("thought-content-{message}-{block_index}")),
        );
        if deferred {
            container =
                container.on_layout(move |s: &mut AppState, _| s.ensure_thought(key.clone()));
        }
    }
    container
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_matches_first_unicode_line_limit() {
        assert_eq!(preview(" \n中文思考\r\n正文"), "中文思考");
        assert_eq!(preview(&"🙂".repeat(300)).chars().count(), 240);
        assert_eq!(
            preview("**重点** `代码` [说明](https://example.test) ![图片](picture.png)"),
            "重点 代码 说明 "
        );
    }
    #[test]
    fn stale_thoughts_never_cross_sessions_and_errors_can_retry() {
        let mut s = AppState::new();
        s.revision = 2;
        let key = BlockKey {
            entry: "entry".into(),
            block: 0,
        };
        s.thoughts.pending.insert(key.clone());
        s.thought_loaded(Loaded {
            revision: 1,
            key: key.clone(),
            result: Ok("wrong".into()),
        });
        assert!(s.thoughts.pending.contains(&key));
        assert!(s.thoughts.content.is_empty());
        s.thought_loaded(Loaded {
            revision: 2,
            key: key.clone(),
            result: Err("retry".into()),
        });
        assert!(!s.thoughts.pending.contains(&key));
        s.toggle_thought(key.clone());
        assert!(!s.thoughts.content.contains_key(&key));
        assert!(s.thoughts.open(&key, false));
        s.preferences.thinking_expanded = true;
        s.thoughts.reset_expanded();
        assert!(s.thoughts.open(&key, true));
        s.toggle_thought(key.clone());
        assert!(!s.thoughts.open(&key, true));
    }
    #[test]
    fn collapsed_preview_and_full_thinking_are_separate_at_both_window_sizes() {
        for width in [900.0, 1100.0] {
            let mut state = AppState::new();
            state.phase = Phase::Idle;
            state.messages = vec![
                serde_json::json!({"role":"assistant","content":[{"type":"thinking","thinking":"预览第一行\n完整思考第二行"},{"type":"text","text":"实际回答"}]}),
            ];
            let mut runtime = rune::Runtime::new(
                state,
                crate::view::view,
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..4 {
                runtime.frame(1.0 / 60.0);
            }
            assert!(runtime.find("thought-0-0").is_some());
            assert!(runtime.find("thought-content-0-0").is_none());
            runtime.update(|state, _| state.toggle_thought(Thoughts::key(state, 0, 0)));
            for _ in 0..4 {
                runtime.frame(1.0 / 60.0);
            }
            assert!(runtime.find("thought-content-0-0").is_some());
            let (rect, _) = runtime.presented("thought-0-0").unwrap();
            assert!(rect[0] >= 0.0 && rect[0] + rect[2] <= width);
        }
    }
    #[test]
    #[ignore = "requires PI_NATIVE_THOUGHT_SESSION with isolated history and backend runtime"]
    fn native_thinking_backend_round_trip() {
        let mut state = AppState::new();
        state.setup(std::sync::Arc::new(|| {}));
        let client = crate::bridge::Client::start().unwrap();
        state.client = Some(client.clone());
        let cwd = std::env::var("PI_NATIVE_CWD").unwrap();
        client
            .http("/api/cwd/validate", Some(serde_json::json!({"cwd":cwd})))
            .unwrap();
        state.select(std::env::var("PI_NATIVE_THOUGHT_SESSION").unwrap());
        fn until(state: &mut AppState, check: impl Fn(&AppState) -> bool) {
            let end = std::time::Instant::now() + std::time::Duration::from_secs(15);
            loop {
                state.drain();
                if check(state) {
                    return;
                }
                assert!(
                    std::time::Instant::now() < end,
                    "thinking timeout: {}",
                    state.notice
                );
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
        }
        until(&mut state, |s| s.phase == Phase::Idle);
        assert_eq!(state.messages.len(), 2);
        assert_eq!(state.entry_ids.len(), 2);
        assert_eq!(state.messages[1]["content"][0]["deferred"], true);
        assert!(
            !state.messages[1]["content"][0]["thinking"]
                .as_str()
                .unwrap()
                .contains("完整思考结束")
        );
        assert!(state.thoughts.content.is_empty());
        let key = Thoughts::key(&state, 1, 0);
        state.toggle_thought(key.clone());
        state.ensure_thought(key.clone());
        until(&mut state, |s| s.thoughts.pending.is_empty());
        assert!(
            state.thoughts.content[&key]
                .as_ref()
                .unwrap()
                .ends_with("完整思考结束")
        );
        state.toggle_thought(key.clone());
        state.toggle_thought(key.clone());
        assert!(state.thoughts.content[&key].is_ok());
        state.new_session();
        assert!(state.thoughts.content.is_empty() && state.entry_ids.is_empty());
        client.shutdown();
    }
    #[test]
    fn deferred_cache_is_bounded() {
        let mut thoughts = Thoughts::default();
        for block in 0..150 {
            thoughts.insert(
                BlockKey {
                    entry: "same".into(),
                    block,
                },
                Ok("content".into()),
            );
        }
        assert_eq!(thoughts.content.len(), 128);
        assert_eq!(thoughts.order.len(), 128);
    }
}
