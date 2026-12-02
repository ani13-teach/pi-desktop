use crate::{
    bridge::encode_path,
    i18n::{self, t as tr},
    state::{AppState, Event, Phase},
};
use rune::{Cx, El, Key, TextEdit, Tx, col, row, text};
use rune_kit::{Kit, TextArea};
use serde_json::json;

#[derive(Clone)]
pub struct Selection {
    pub text: String,
    pub source: Option<String>,
}
#[derive(Default)]
pub struct Quote {
    pub selection: Option<Selection>,
    pub input: bool,
    pub prompt: TextEdit,
    pub busy: bool,
    pub error: String,
    pub anchor: [f32; 2],
    pub height: f32,
    pub pending: Option<(String, String)>,
    request: u64,
}
pub struct Forked {
    pub revision: u64,
    pub request: u64,
    pub prompt: String,
    pub result: Result<String, String>,
}
fn prompt(locale: &str, value: &str) -> String {
    let quoted = value
        .trim()
        .lines()
        .map(|line| format!("> {line}"))
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        "{}\n\n{quoted}\n\n{}",
        i18n::translate(locale, "chat.quoteIntro"),
        i18n::translate(locale, "chat.quoteQuestion")
    )
}
impl AppState {
    pub fn capture_quote(&mut self, index: usize, change: &rune::SelectionChange, tx: &mut Tx) {
        if !self.preferences.quote_selection || self.quote.input || self.quote.busy {
            return;
        }
        if change.dragging() {
            self.quote.selection = None;
            return;
        }
        let Some(selection) = change.selection() else {
            if tx.text_selection().is_none() {
                self.quote.selection = None;
            }
            return;
        };
        let value = selection.text().trim();
        if value.is_empty() {
            self.quote.selection = None;
            return;
        }
        let source = (self
            .messages
            .get(index)
            .is_some_and(|message| message["role"] == "assistant"))
        .then(|| self.entry_ids.get(index).cloned())
        .flatten();
        if let Some(existing) = &mut self.quote.selection {
            if existing.text == value {
                if existing.source.is_none() {
                    existing.source = source;
                }
                return;
            }
        }
        self.quote.height = 0.0;
        self.quote.selection = Some(Selection {
            text: value.into(),
            source,
        });
        self.quote.error.clear();
    }
    pub fn close_quote(&mut self, tx: &mut Tx) {
        if self.quote.busy {
            return;
        }
        self.quote.selection = None;
        self.quote.input = false;
        self.quote.height = 0.0;
        self.quote.error.clear();
        tx.clear_text_selection();
    }
    pub fn quote_here(&mut self, tx: &mut Tx) {
        let Some(selection) = &self.quote.selection else {
            return;
        };
        self.draft
            .insert(&prompt(&self.preferences.locale, &selection.text));
        self.close_quote(tx);
        tx.focus("composer", false);
    }
    pub fn open_quote_input(&mut self, tx: &mut Tx) {
        let Some(selection) = &self.quote.selection else {
            return;
        };
        if selection.source.is_none() || self.phase != Phase::Idle || self.selected.is_empty() {
            return;
        }
        self.quote.prompt = TextEdit::new(prompt(&self.preferences.locale, &selection.text));
        self.quote.input = true;
        self.quote.height = 0.0;
        self.quote.error.clear();
        tx.clear_text_selection();
        tx.focus("quote-composer", false);
    }
    pub fn fork_quote(&mut self) {
        if self.quote.busy
            || self.actions.busy.is_some()
            || self.phase != Phase::Idle
            || self.selected.is_empty()
            || self.client.is_none()
            || self.quote.prompt.text.trim().is_empty()
        {
            return;
        }
        let Some(entry) = self
            .quote
            .selection
            .as_ref()
            .and_then(|selection| selection.source.clone())
        else {
            return;
        };
        let source = self.selected.clone();
        let revision = self.revision;
        let prompt = self.quote.prompt.text.clone();
        self.quote.busy = true;
        self.quote.error.clear();
        self.quote.request += 1;
        let request = self.quote.request;
        self.worker(move |client, emitter| {
            let result = client
                .http(
                    &format!("/api/agent/{}", encode_path(&source)),
                    Some(json!({"type":"fork_branch","entryId":entry})),
                )
                .and_then(|value| {
                    value["data"]["newSessionId"]
                        .as_str()
                        .filter(|id| !id.is_empty())
                        .map(str::to_owned)
                        .ok_or_else(|| "引用分支创建失败".into())
                });
            emitter.send(Event::QuoteForked(Forked {
                revision,
                request,
                prompt,
                result,
            }));
        });
    }
    pub fn quote_forked(&mut self, event: Forked) {
        if event.revision != self.revision || event.request != self.quote.request {
            return;
        }
        self.quote.busy = false;
        match event.result {
            Ok(session) => {
                self.quote.selection = None;
                self.quote.input = false;
                self.select(session.clone());
                self.quote.pending = Some((session, event.prompt));
            }
            Err(error) => self.quote.error = error,
        }
    }
    pub fn send_pending_quote(&mut self) {
        let Some((session, _)) = &self.quote.pending else {
            return;
        };
        if session != &self.selected || self.phase != Phase::Idle {
            return;
        }
        let (_, prompt) = self.quote.pending.take().unwrap();
        self.draft = TextEdit::new(prompt);
        self.send();
    }
}
fn action(label: &str, key: &str, k: &Kit) -> El {
    row()
        .min_h(35.0)
        .px(10.0)
        .gap(5.0)
        .center_y()
        .radius(4.0)
        .hover_fill(k.c.hover)
        .role("button")
        .label(tr(label))
        .focusable(true)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .focus_ring_radius(4.0)
        .hit()
        .keeps_text_selection()
        .child(
            text(tr(label))
                .font(rune::TextStyle::new(12.0, 500.0).lh(18.0))
                .color(k.c.text_base),
        )
        .key(key)
}
pub fn view(s: &AppState, cx: &mut Cx<AppState>, k: &Kit, layers: &mut Vec<El>) {
    if !s.preferences.quote_selection || s.settings_open {
        return;
    }
    let Some(selection) = &s.quote.selection else {
        return;
    };
    let mut input_kit = k.clone();
    let mut metrics = k
        .metrics
        .text_area
        .unwrap_or_else(|| rune_kit::TextAreaMetrics::kit(k));
    metrics.style =
        rune::TextStyle::new(s.preferences.font_size, 400.0).lh(s.preferences.font_size * 1.5);
    input_kit.metrics.text_area = Some(metrics);
    let rects = cx.selection_rects();
    let width = s.workspace.viewport[0].max(900.0);
    let height = s.workspace.viewport[1].max(650.0);
    let point = if !rects.is_empty() {
        let left = rects
            .iter()
            .map(|rect| rect[0])
            .fold(f32::INFINITY, f32::min);
        let right = rects
            .iter()
            .map(|rect| rect[0] + rect[2])
            .fold(f32::NEG_INFINITY, f32::max);
        let bottom = rects
            .iter()
            .map(|rect| rect[1] + rect[3])
            .fold(f32::NEG_INFINITY, f32::max);
        [(left + right) / 2.0, bottom + 8.0]
    } else {
        s.quote.anchor
    };
    let popup_width = if s.quote.input {
        420.0
    } else if selection.source.is_some() && s.phase == Phase::Idle {
        280.0
    } else {
        150.0
    };
    let x = (point[0] - popup_width / 2.0).clamp(8.0, width - popup_width - 8.0);
    let y = point[1].clamp(
        8.0,
        height - s.quote.height.max(if s.quote.input { 260.0 } else { 44.0 }) - 8.0,
    );
    let mut popup = col()
        .w(popup_width)
        .max_h(height - 16.0)
        .padding(if s.quote.input { 12.0 } else { 3.0 })
        .gap(10.0)
        .radius(6.0)
        .shadow(2.0, 10.0, rune::Color::BLACK.alpha(0.12))
        .fill(k.c.bg_base)
        .border(1.0, k.c.border_weak)
        .keeps_text_selection()
        .modal_tx(true, |s: &mut AppState, tx| s.close_quote(tx))
        .on_layout(move |s: &mut AppState, rect| {
            s.quote.anchor = point;
            s.quote.height = rect[3];
        })
        .key("quote-popup");
    if s.quote.input {
        popup = popup
            .role("dialog")
            .label(tr("chat.newQuoteChat"))
            .child(
                row()
                    .w_full()
                    .center_y()
                    .child(
                        text(tr("chat.askInNewChat"))
                            .font(rune::TextStyle::new(12.0, 600.0).lh(18.0))
                            .color(k.c.text_base)
                            .grow(1.0),
                    )
                    .child(
                        row()
                            .size(24.0, 24.0)
                            .center()
                            .radius(4.0)
                            .hover_fill(k.c.hover)
                            .role("button")
                            .label(tr("i18n.close"))
                            .focusable(true)
                            .hit()
                            .disabled(s.quote.busy)
                            .on_press_tx(AppState::close_quote)
                            .child(rune::icon(&crate::icons::CLOSE, 14.0).color(k.c.text_muted))
                            .key("quote-close"),
                    ),
            )
            .child(
                TextArea::new(&s.quote.prompt)
                    .label(tr("chat.newQuoteChat"))
                    .width(None)
                    .auto_grow(3, 8)
                    .max_height((height - 130.0).min(250.0))
                    .plain()
                    .state(if s.quote.busy {
                        rune_kit::State::Disabled
                    } else {
                        rune_kit::State::Rest
                    })
                    .on_edit(|s: &mut AppState| &mut s.quote.prompt)
                    .on_key(|s: &mut AppState, key, _| {
                        if key.key == Key::Enter && !key.mods.shift {
                            s.fork_quote();
                            true
                        } else {
                            false
                        }
                    })
                    .build(&input_kit)
                    .w_full()
                    .key("quote-composer"),
            )
            .child(
                row().w_full().child(row().grow(1.0)).child(
                    row()
                        .h(34.0)
                        .px(12.0)
                        .gap(6.0)
                        .center_y()
                        .radius(9.0)
                        .fill(k.c.text_accent)
                        .hover_fill(k.c.text_accent.alpha(0.9))
                        .role("button")
                        .label(tr("chat.send"))
                        .focusable(true)
                        .hit()
                        .disabled(s.quote.busy || s.quote.prompt.text.trim().is_empty())
                        .on_press(AppState::fork_quote)
                        .child(rune::icon(&crate::icons::SEND, 14.0).color(k.c.text_contrast))
                        .child(
                            text(tr("chat.send"))
                                .font(k.ty.ui_medium)
                                .color(k.c.text_contrast),
                        )
                        .key("quote-send"),
                ),
            );
        if !s.quote.error.is_empty() {
            popup = popup.child(
                text(tr(&s.quote.error))
                    .font(k.ty.small)
                    .color(k.c.danger.fg)
                    .wrap()
                    .w_full()
                    .role("alert"),
            );
        }
    } else {
        popup = popup.role("toolbar").label(tr("chat.askSelection")).child({
            let mut buttons = row().gap(3.0).child(
                action("chat.askInCurrent", "quote-here", k).on_press_tx(AppState::quote_here),
            );
            if selection.source.is_some() && s.phase == Phase::Idle && !s.selected.is_empty() {
                buttons = buttons.child(
                    action("chat.askInNewChat", "quote-new", k)
                        .on_press_tx(AppState::open_quote_input),
                );
            }
            buttons
        });
    }
    layers.push(popup.absolute(x, y));
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn quote_format_matches_original_and_preserves_unicode() {
        assert_eq!(
            prompt("zh-CN", " \n第一行🙂\n\n第二行 \n"),
            "关于这段内容：\n\n> 第一行🙂\n> \n> 第二行\n\n我的问题是："
        );
        assert!(prompt("en", "quote").starts_with("About this passage:"));
    }
    #[test]
    fn selected_message_opens_toolbar_and_inserts_without_losing_draft() {
        for width in [900.0, 1100.0] {
            let mut state = AppState::new();
            state.phase = Phase::Idle;
            state.selected = "fixture".into();
            state.preferences.quote_selection = true;
            state.draft = TextEdit::new("existing ");
            let value = "选区内容与中文🙂保留";
            state.messages =
                vec![json!({"role":"assistant","content":[{"type":"text","text":value}]})];
            state.entry_ids = vec!["assistant".into()];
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
            let path = runtime
                .elements()
                .into_iter()
                .find(|element| element.text.as_deref() == Some(value))
                .expect("selectable message")
                .path;
            runtime.update(move |_, tx| tx.select_text(path, 0..value.len()));
            for _ in 0..5 {
                runtime.frame(1.0 / 60.0);
            }
            assert!(runtime.find("quote-popup").is_some());
            assert_eq!(
                runtime
                    .state
                    .quote
                    .selection
                    .as_ref()
                    .unwrap()
                    .source
                    .as_deref(),
                Some("assistant")
            );
            let (rect, _) = runtime.presented("quote-popup").unwrap();
            assert!(rect[0] >= 0.0 && rect[0] + rect[2] <= width && rect[1] + rect[3] <= 650.0);
            runtime.update(AppState::quote_here);
            for _ in 0..4 {
                runtime.frame(1.0 / 60.0);
            }
            assert!(runtime.state.draft.text.contains("existing "));
            assert!(runtime.state.draft.text.contains("> 选区内容与中文🙂保留"));
            assert!(runtime.find("quote-popup").is_none());
        }
    }
    #[test]
    fn switching_back_restores_source_composer_after_fork() {
        let mut state = AppState::new();
        state.phase = Phase::Idle;
        state.selected = "source".into();
        state.draft = TextEdit::new("source unsent 中文");
        state.select("branch".into());
        assert!(state.draft.text.is_empty());
        state.draft = TextEdit::new("branch draft");
        state.select("source".into());
        assert_eq!(state.draft.text, "source unsent 中文");
        state.new_session();
        assert!(state.draft.text.is_empty());
        state.select("branch".into());
        assert_eq!(state.draft.text, "branch draft");
    }
    #[test]
    fn stale_fork_keeps_current_session_and_failed_fork_preserves_prompt() {
        let mut s = AppState::new();
        s.revision = 3;
        s.selected = "keep".into();
        s.quote.busy = true;
        s.quote.request = 2;
        s.quote.prompt = TextEdit::new("retain");
        s.quote_forked(Forked {
            revision: 2,
            request: 2,
            prompt: "old".into(),
            result: Ok("other".into()),
        });
        assert!(s.quote.busy);
        assert_eq!(s.selected, "keep");
        s.quote_forked(Forked {
            revision: 3,
            request: 2,
            prompt: "retain".into(),
            result: Err("retry".into()),
        });
        assert!(!s.quote.busy);
        assert_eq!(s.quote.prompt.text, "retain");
        assert_eq!(s.quote.error, "retry");
    }
}
