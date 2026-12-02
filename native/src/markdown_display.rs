use crate::state::{AppState, Event, message_text};
use rune::Tx;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Documents {
    scope: (u64, String, String),
    next: u64,
    working: Option<u64>,
    due: Option<Instant>,
    dirty: bool,
    cache: HashMap<String, Value>,
    copied: Option<(String, Instant)>,
    revealed: HashSet<String>,
}
pub struct Done {
    scope: (u64, String, String),
    request: u64,
    result: Result<Value, String>,
}
fn requires_preparation(source: &str) -> bool {
    source.starts_with("---")
        || source.contains("```")
        || source.contains("~~~")
        || source
            .bytes()
            .any(|byte| matches!(byte, b'$' | b'\\' | b'['))
}
fn sources(state: &AppState) -> HashSet<String> {
    let mut values = HashSet::new();
    for message in &state.messages {
        if matches!(
            message["role"].as_str(),
            Some("toolResult" | "bashExecution")
        ) {
            continue;
        }
        if message["role"] == "assistant" {
            for block in message["content"].as_array().into_iter().flatten() {
                if block["type"] == "text" {
                    if let Some(value) = block["text"].as_str() {
                        if requires_preparation(value) && value.encode_utf16().count() <= 100000 {
                            values.insert(value.to_owned());
                        }
                    }
                }
            }
        } else {
            let value = message_text(message);
            if requires_preparation(&value) && value.encode_utf16().count() <= 100000 {
                values.insert(value);
            }
        }
    }
    values
}
impl AppState {
    pub fn markdown_image_sources(&self, raw: &str) -> HashSet<String> {
        self.documents
            .cache
            .get(raw)
            .and_then(|item| item["images"].as_array())
            .into_iter()
            .flatten()
            .filter(|image| image["path"].is_string())
            .filter_map(|image| image["src"].as_str().map(str::to_owned))
            .collect()
    }
    pub fn prepared_markdown<'a>(&'a self, source: &'a str) -> &'a str {
        self.documents
            .cache
            .get(source)
            .and_then(|value| value["markdown"].as_str())
            .unwrap_or(source)
    }
    pub fn markdown_tick(&mut self, changed: bool, tx: &mut Tx) -> bool {
        if let Some((_, due)) = &self.documents.copied {
            if *due <= Instant::now() {
                self.documents.copied = None;
                self.documents.dirty = true;
                tx.wake_after(Duration::from_millis(1));
                return true;
            }
            tx.wake_after(due.saturating_duration_since(Instant::now()));
        }
        let cwd = self
            .loaded_session_cwd()
            .unwrap_or(&self.cwd.text)
            .to_owned();
        let scope = (self.revision, self.selected.clone(), cwd);
        if self.documents.scope != scope {
            self.documents.scope = scope.clone();
            self.documents.working = None;
            self.documents.cache.clear();
            self.documents.revealed.clear();
            self.documents.dirty = true;
            self.documents.due = None;
        }
        if changed {
            self.documents.dirty = true;
        }
        if !self.documents.dirty || self.client.is_none() || self.documents.working.is_some() {
            return false;
        }
        let now = Instant::now();
        let due = *self
            .documents
            .due
            .get_or_insert(now + Duration::from_millis(40));
        if due > now {
            tx.wake_after(due.saturating_duration_since(now));
            return false;
        }
        self.documents.due = None;
        self.documents.dirty = false;
        let wanted = sources(self);
        self.documents
            .cache
            .retain(|source, _| wanted.contains(source));
        let images: HashSet<String> = self
            .documents
            .cache
            .values()
            .filter_map(|item| item["images"].as_array())
            .flatten()
            .filter(|image| image["path"].is_string())
            .filter_map(|image| image["src"].as_str().map(str::to_owned))
            .collect();
        self.markdown_pictures.retain(&images);
        let mut size = 0;
        let mut missing = Vec::new();
        for source in wanted {
            if self.documents.cache.contains_key(&source) {
                continue;
            }
            let len = source.encode_utf16().count();
            if missing.len() >= 128 || size + len > 1048576 {
                continue;
            }
            size += len;
            missing.push(source);
        }
        if missing.is_empty() {
            return false;
        }
        self.documents.next += 1;
        let request = self.documents.next;
        self.documents.working = Some(request);
        self.worker(move |client, emitter| {
            let result = client.call("native.markdown-ui", json!({"items":missing,"cwd":scope.2}));
            emitter.send(Event::Markdown(Done {
                scope,
                request,
                result,
            }));
        });
        false
    }
    pub fn markdown_done(&mut self, done: Done) {
        if done.scope != self.documents.scope || self.documents.working != Some(done.request) {
            return;
        }
        self.documents.working = None;
        self.documents.dirty = true;
        match done.result {
            Ok(value) => {
                for item in value["items"].as_array().into_iter().flatten() {
                    if let Some(source) = item["source"].as_str() {
                        self.documents.cache.insert(source.to_owned(), item.clone());
                    }
                }
            }
            Err(_) => self.documents.due = Some(Instant::now() + Duration::from_secs(5)),
        }
    }
}

pub fn oversized(source: &str) -> bool {
    source.encode_utf16().count() > 100000
}
fn displayed_size(source: &str) -> String {
    let n = source.encode_utf16().count();
    if n >= 1000000 {
        format!("{:.1} MB", n as f64 / 1000000.0)
    } else if n >= 1000 {
        format!("{} KB", (n + 500) / 1000)
    } else {
        format!("{n} B")
    }
}
pub fn raw_guard(
    s: &AppState,
    index: usize,
    block: usize,
    source: &str,
    k: &rune_kit::Kit,
) -> Option<rune::El> {
    use rune::{ScrollSpec, TextStyle, col, row, text};
    if !oversized(source) {
        return None;
    }
    let key = format!(
        "{}:{}:raw:{block}",
        s.selected,
        crate::message_groups::key(s, index)
    );
    if !s.documents.revealed.contains(&key) {
        let token = key.clone();
        let label = format!(
            "⚠ {}",
            crate::i18n::format(
                "i18n.largeMessageReveal",
                &[("size", &displayed_size(source))]
            )
        );
        return Some(
            row()
                .w_full()
                .px(10.0)
                .py(7.0)
                .my(4.0)
                .radius(6.0)
                .fill(k.c.bg_deep)
                .border(1.0, k.c.border_weak)
                .role("button")
                .label(label.clone())
                .focusable(true)
                .press_on_return()
                .hit()
                .on_press(move |s: &mut AppState| {
                    s.documents.revealed.insert(token.clone());
                })
                .child(
                    text(label)
                        .font(TextStyle {
                            size: 12.0,
                            ..k.ty.body
                        })
                        .color(k.c.text_muted)
                        .wrap(),
                )
                .key(key),
        );
    }
    Some(
        col()
            .w_full()
            .max_h(420.0)
            .role("region")
            .label("Message content")
            .scroll(ScrollSpec::default())
            .child(
                text(source)
                    .by_line()
                    .font(TextStyle {
                        size: k.ty.body.size - 2.0,
                        line_height: (k.ty.body.size - 2.0) * 1.5,
                        ..k.ty.mono
                    })
                    .color(k.c.text_muted)
                    .selectable(true)
                    .wrap()
                    .w_full()
                    .px(10.0)
                    .py(8.0),
            )
            .key(key),
    )
}

pub fn decorate(
    s: &AppState,
    k: &rune_kit::Kit,
    source: &str,
    markdown: rune_kit::Markdown,
    streaming: bool,
) -> rune_kit::Markdown {
    use rune::{col, row, text};
    let k = k.clone();
    let source = source.to_owned();
    let copied = s.documents.copied.as_ref().map(|(key, _)| key.clone());
    let revision = s.revision;
    let copy = crate::i18n::t("i18n.copy");
    let copied_label = crate::i18n::t("i18n.copied");
    markdown.code_frame(move |_, frame| {
        let key = format!("code:{source}:{}", frame.index);
        let token = key.clone();
        let code = frame.source.to_owned();
        let payload = code.clone();
        let is_copied = copied.as_ref() == Some(&key);
        let copy_button = row()
            .px(7.0)
            .py(2.0)
            .radius(5.0)
            .fill(k.c.bg_base)
            .border(1.0, k.c.border_weak)
            .role("button")
            .label(if is_copied {
                copied_label.clone()
            } else {
                copy.clone()
            })
            .focusable(true)
            .press_on_return()
            .hit()
            .on_press_tx(move |_: &mut AppState, tx| {
                let token = token.clone();
                tx.copy_then(payload.clone(), move |s: &mut AppState, result, tx| {
                    if s.revision != revision {
                        return;
                    }
                    match result {
                        Ok(()) => {
                            s.documents.copied =
                                Some((token, Instant::now() + Duration::from_millis(1500)));
                            tx.wake_after(Duration::from_millis(1500));
                        }
                        Err(error) => s.notice = error.to_string(),
                    }
                });
            })
            .child(
                text(if is_copied { &copied_label } else { &copy })
                    .font(rune::TextStyle::new(11.0, 400.0).lh(13.75))
                    .color(k.c.text_muted),
            )
            .key(format!("{key}:copy"));
        let language = frame
            .language
            .unwrap_or("text")
            .strip_prefix("pi-literal-")
            .unwrap_or(frame.language.unwrap_or("text"));
        let header = row()
            .w_full()
            .px(10.0)
            .py(5.0)
            .gap(8.0)
            .center_y()
            .fill(k.c.bg_deep)
            .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
            .child(
                text(language)
                    .font(rune::TextStyle {
                        size: 11.0,
                        weight: 650.0,
                        ..k.ty.mono
                    })
                    .color(k.c.text_muted)
                    .grow(1.0),
            )
            .child(copy_button);
        let font = rune::TextStyle {
            size: k.ty.body.size - 1.5,
            line_height: (k.ty.body.size - 1.5) * 1.62,
            ..k.ty.mono
        };
        let count = code.split('\n').count();
        let numbers = (1..=count)
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join("\n");
        let spans = if streaming || frame.open {
            vec![]
        } else {
            let highlights = rune_kit::syntax::highlight(Some(language), &code);
            rune_kit::syntax::SyntaxTheme::from_kit(&k).spans(&highlights, 0)
        };
        let mut body = row().w_full().px(13.0).py(11.0).fill(k.c.bg_base);
        if !frame.open && !streaming {
            body = body.child(
                text(numbers)
                    .font(font)
                    .color(k.c.text_faint)
                    .pr(font.size)
                    .a11y_hidden(),
            );
        }
        body = body.child(
            text(code)
                .font(font)
                .color(k.c.text_base)
                .spans(spans)
                .selectable(true),
        );
        col()
            .w_full()
            .min_w(0.0)
            .radius(7.0)
            .fill(k.c.bg_base)
            .px(1.0)
            .py(1.0)
            .clip_rounded(7.0)
            .border(1.0, k.c.border_weak)
            .child(header)
            .child(body.scroll_x())
            .key(key)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn raw_message_has_420_point_viewport_and_preserves_scrollable_tail() {
        fn view(s: &AppState, _: &mut rune::Cx<AppState>) -> rune::El {
            rune::col().w_full().h_full().child(
                raw_guard(
                    s,
                    0,
                    0,
                    s.messages[0]["content"][0]["text"].as_str().unwrap(),
                    &rune_kit::Kit::neutral(false),
                )
                .unwrap()
                .key("raw"),
            )
        }
        let mut s = AppState::new();
        s.selected = "s".into();
        s.entry_ids = vec!["e".into()];
        let source = format!("LARGE_BEGIN\n{}LARGE_END", "line 中文🙂\n".repeat(20000));
        s.messages = vec![json!({"role":"assistant","content":[{"type":"text","text":source}]})];
        s.documents.revealed.insert("s:e:raw:0".into());
        let mut rt = rune::Runtime::new(s, view, (600.0, 650.0), rune::Env::new(false, 1.0));
        rt.frame(0.0);
        assert_eq!(rt.presented("raw").unwrap().0[3], 420.0);
        let raw = rt
            .elements()
            .into_iter()
            .find(|e| {
                e.text
                    .as_ref()
                    .is_some_and(|text| text.starts_with("LARGE_BEGIN"))
            })
            .unwrap();
        assert!(
            raw.rect[3] > 420.0,
            "text shrank inside viewport: {:?}",
            raw.rect
        );
        rt.wheel(200.0, 200.0, -1e9);
        for _ in 0..60 {
            rt.frame(1.0 / 60.0);
        }
        let moved = rt
            .elements()
            .into_iter()
            .find(|e| {
                e.text
                    .as_ref()
                    .is_some_and(|text| text.starts_with("LARGE_BEGIN"))
            })
            .unwrap();
        assert!(
            moved.rect[1] < -1000.0,
            "wheel did not reach text tail: {:?}",
            moved.rect
        );
        rt.update(|_, tx| tx.scroll_to_instant("raw", 0.0, 1e9));
        rt.frame(0.0);
        let raw = rt
            .elements()
            .into_iter()
            .find(|e| {
                e.text
                    .as_ref()
                    .is_some_and(|text| text.starts_with("LARGE_BEGIN"))
            })
            .unwrap();
        assert!(raw.rect[1] < -1000.0);
        assert!(raw.text.unwrap().ends_with("LARGE_END"));
        assert!((raw.rect[1] + raw.rect[3] - 420.0).abs() < 2.0);
    }
    #[test]
    fn large_message_guard_counts_utf16_and_preserves_full_raw_text() {
        let small = "🙂".repeat(50000);
        assert!(!oversized(&small));
        let large = format!("{small}END");
        assert!(oversized(&large));
        assert_eq!(displayed_size(&large), "100 KB");
        assert_eq!(displayed_size(&"x".repeat(1500000)), "1.5 MB");
        let mut s = AppState::new();
        s.selected = "session".into();
        s.messages = vec![json!({"role":"assistant","content":[{"type":"text","text":large}]})];
        s.entry_ids = vec!["entry".into()];
        s.documents.revealed.insert("session:entry:raw:0".into());
        let k = rune_kit::Kit::neutral(false);
        assert!(raw_guard(&s, 0, 0, &large, &k).is_some());
        assert_eq!(s.messages[0]["content"][0]["text"].as_str().unwrap(), large);
        assert!(raw_guard(&s, 0, 0, &small, &k).is_none());
    }
    #[test]
    fn only_display_sources_are_prepared_and_oversized_raw_messages_are_skipped() {
        let mut s = AppState::new();
        s.messages = vec![
            json!({"role":"user","content":"---\ntitle: hidden\n---\nhello"}),
            json!({"role":"assistant","content":[{"type":"text","text":"$x^2$"},{"type":"thinking","thinking":"$private$"},{"type":"toolCall","name":"bash","arguments":{"command":"$var"}}]}),
            json!({"role":"toolResult","content":"$tool$"}),
            json!({"role":"assistant","content":[{"type":"text","text":"🙂".repeat(50001)}]}),
            json!({"role":"user","content":"plain"}),
        ];
        assert_eq!(
            sources(&s),
            HashSet::from(["---\ntitle: hidden\n---\nhello".into(), "$x^2$".into()])
        );
    }
    #[test]
    fn prepared_sources_do_not_mutate_original_or_accept_other_scope() {
        let mut s = AppState::new();
        let raw = "---\ntitle: hidden\n---\n$x$";
        s.documents.scope = (2, "session".into(), "C:/project".into());
        s.documents.working = Some(8);
        s.markdown_done(Done {
            scope: (1, "session".into(), "C:/project".into()),
            request: 8,
            result: Ok(json!({"items":[{"source":raw,"markdown":"wrong"}]})),
        });
        assert_eq!(s.prepared_markdown(raw), raw);
        assert_eq!(s.documents.working, Some(8));
        s.markdown_done(Done {
            scope: s.documents.scope.clone(),
            request: 8,
            result: Ok(json!({"items":[{"source":raw,"markdown":"$x$"}]})),
        });
        assert_eq!(s.prepared_markdown(raw), "$x$");
        assert_eq!(s.prepared_markdown("other"), "other");
        assert!(s.documents.dirty);
    }
    #[test]
    fn native_formula_sandbox_returns_valid_wire_and_rejects_excessive_input() {
        let wire = rune_kit::math::eval_wire_for_proof(r"\frac{1}{2} + x^2")
            .expect("formula was not rendered");
        assert_eq!(&wire[..4], b"RM01");
        assert!(rune_kit::math::eval_wire_for_proof(&"x".repeat(17000)).is_none());
    }
}
