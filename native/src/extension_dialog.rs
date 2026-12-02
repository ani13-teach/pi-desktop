use crate::{i18n::t as tr, state::AppState};
use rune::{El, Key, KeyEvent, ScrollSpec, TextEdit, TextStyle, Tx, col, row, text};
use rune_kit::{Kit, Markdown, MarkdownStyle, TextArea, TextInput};
use serde_json::{Value, json};
use std::{
    rc::Rc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
#[derive(Default)]
pub struct DialogState {
    pub bounds: [f32; 4],
    pub collapsed: bool,
    focused: String,
    remaining: Option<u64>,
    composing: Option<Instant>,
    editor_height: f32,
    editor_drag: f32,
}
static RESIZE: rune::Icon = rune::Icon {
    name: "editor-resize",
    view: 12.0,
    body: r#"<g fill="none" stroke="currentColor" stroke-width="1"><path d="M3 10 10 3M6 10 10 6M9 10 10 9"/></g>"#,
};
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn remaining(request: &Value) -> Option<u64> {
    request["expiresAt"]
        .as_u64()
        .map(|end| end.saturating_sub(now()).div_ceil(1000))
}
fn single_line(value: &str) -> String {
    value
        .split(|character| matches!(character, ' ' | '\t' | '\n' | '\r' | '\x0c'))
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}
fn label(value: impl Into<String>, size: f32, weight: f32) -> El {
    text(value)
        .font(TextStyle::new(size, weight).lh(size * 1.45))
        .wrap()
}
fn action(
    value: String,
    primary: bool,
    key: &str,
    k: &Kit,
    apply: impl Fn(&mut AppState) + 'static,
) -> El {
    let apply = Rc::new(apply);
    let keys = apply.clone();
    row()
        .center()
        .px(10.0)
        .py(6.0)
        .radius(6.0)
        .border(
            1.0,
            if primary {
                k.c.text_accent
            } else {
                k.c.border_weak
            },
        )
        .fill(if primary {
            k.c.text_accent
        } else {
            k.c.bg_base
        })
        .hover_fill(if primary {
            k.c.text_accent.alpha(0.9)
        } else {
            k.c.hover
        })
        .role("button")
        .label(value.clone())
        .focusable(true)
        .hit()
        .on_press(move |s: &mut AppState| apply(s))
        .on_key(move |s: &mut AppState, event: &KeyEvent, _| {
            if event.key == Key::Enter || event.key == Key::Text(" ".into()) {
                keys(s);
                true
            } else {
                false
            }
        })
        .child(label(value, 14.0, 400.0).color(if primary {
            k.c.text_contrast
        } else {
            k.c.text_muted
        }))
        .key(key)
}
fn summary(request: &Value) -> Option<&str> {
    match request["method"].as_str() {
        Some("select") => request["options"]
            .as_array()
            .and_then(|options| options.first())
            .and_then(Value::as_str),
        Some("confirm") => request["message"]
            .as_str()
            .and_then(|text| text.split('\n').find(|line| !crate::composer::js_trim(line).is_empty()))
            .map(crate::composer::js_trim),
        _ => None,
    }
}
impl AppState {
    fn extension_toggle_key(&mut self, key: &KeyEvent, _: &mut Tx) -> bool {
        if key.key == Key::Enter || key.key == Key::Text(" ".into()) {
            self.extension_dialog.collapsed = !self.extension_dialog.collapsed;
            self.extension_dialog.focused.clear();
            true
        } else {
            false
        }
    }
    pub fn receive_extension_dialog(&mut self, event: Value) {
        if self
            .dialog
            .as_ref()
            .is_none_or(|old| old["id"] != event["id"])
        {
            let bounds = self.extension_dialog.bounds;
            self.extension_dialog = DialogState {
                bounds,
                ..Default::default()
            };
            self.answer = TextEdit::new(if event["method"] == "editor" {
                event["prefill"].as_str().unwrap_or("")
            } else {
                ""
            });
            if event["method"] == "editor" {
                self.answer.set_selection(0, 0);
            }
        }
        if let Some(id) = event["id"].as_str() {
            self.notify_dialog_sound(id);
        }
        self.dialog = Some(event);
    }
    pub fn extension_dialog_tick(&mut self, tx: &mut Tx) -> bool {
        if self.answer.preedit().is_some() {
            self.extension_dialog.composing = Some(Instant::now());
        }
        let next = self.dialog.as_ref().and_then(remaining);
        if next.is_some() {
            tx.wake_after(Duration::from_millis(250));
        }
        let changed = next != self.extension_dialog.remaining;
        self.extension_dialog.remaining = next;
        changed
    }
    fn extension_edit_key(&mut self, event: &KeyEvent, _: &mut Tx) -> bool {
        if self.answer.preedit().is_some() {
            self.extension_dialog.composing = Some(Instant::now());
            return false;
        }
        if event.key == Key::Escape {
            self.respond(json!({"cancelled":true}));
            return true;
        }
        if event.key != Key::Enter {
            return false;
        }
        if self
            .extension_dialog
            .composing
            .is_some_and(|time| time.elapsed() < Duration::from_millis(100))
        {
            return true;
        }
        if self
            .dialog
            .as_ref()
            .is_some_and(|dialog| dialog["method"] == "input")
            || event.mods.ctrl
            || event.mods.cmd
        {
            self.respond(json!({"value":self.answer.text}));
            return true;
        }
        false
    }
}
fn countdown(request: &Value, k: &Kit) -> El {
    let Some(seconds) = remaining(request) else {
        return row();
    };
    label(
        tr("chat.extensionExpiresIn").replace("{seconds}", &seconds.to_string()),
        11.0,
        400.0,
    )
    .color(k.c.text_faint)
    .key("extension-countdown")
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn replay_keeps_answer_and_collapse_and_new_request_resets_them() {
        let mut s = AppState::new();
        let request = json!({"type":"extension_ui_request","id":"edit","method":"editor","title":"Title","prefill":"original"});
        s.agent(request.clone());
        s.answer = TextEdit::new("草稿");
        s.extension_dialog.collapsed = true;
        s.agent(request);
        assert_eq!(s.answer.text, "草稿");
        assert!(s.extension_dialog.collapsed);
        s.agent(json!({"type":"extension_ui_request","id":"input","method":"input","prefill":"ignored"}));
        assert!(s.answer.text.is_empty());
        assert!(!s.extension_dialog.collapsed);
        s.agent(json!({"type":"extension_ui_closed","id":"edit"}));
        assert!(s.dialog.is_some());
        s.agent(json!({"type":"extension_ui_closed","id":"input"}));
        assert!(s.dialog.is_none());
    }
    #[test]
    fn reply_failures_stay_open_and_old_ids_do_not_close_new_requests() {
        let mut s = AppState::new();
        s.selected = "active".into();
        s.notice = "kept".into();
        s.setup(std::sync::Arc::new(|| {}));
        s.receive_extension_dialog(json!({"id":"request","method":"input"}));
        let emit = s.emitter.clone().unwrap();
        emit.send(crate::state::Event::Answered(
            "active".into(),
            "request".into(),
            Err("failed".into()),
        ));
        s.drain();
        assert_eq!(s.notice, "kept");
        assert!(s.dialog.is_some());
        emit.send(crate::state::Event::Answered(
            "active".into(),
            "previous".into(),
            Ok(json!({"data":{"accepted":true}})),
        ));
        s.drain();
        assert!(s.dialog.is_some());
        emit.send(crate::state::Event::Answered(
            "active".into(),
            "request".into(),
            Ok(json!({"data":{"accepted":false}})),
        ));
        s.drain();
        assert!(s.dialog.is_some());
    }
    #[test]
    fn editor_resize_preserves_minimum_height_and_keeps_footer_visible() {
        let mut s = AppState::new();
        s.phase = crate::state::Phase::Idle;
        s.startup.promoted = true;
        s.receive_extension_dialog(
            json!({"id":"editor","method":"editor","prefill":"中文第一行\n第二行"}),
        );
        assert_eq!((s.answer.anchor, s.answer.focus), (0, 0));
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (900.0, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..10 {
            rt.frame(1.0 / 60.0);
        }
        let (rect, _) = rt.presented("extension-editor-resize").unwrap();
        let (x, y) = (rect[0] + rect[2] / 2.0, rect[1] + rect[3] / 2.0);
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.frame(1.0 / 60.0);
        rt.pointer_move(x, y + 50.0);
        rt.frame(1.0 / 60.0);
        rt.pointer_up(x, y + 50.0);
        for _ in 0..4 {
            rt.frame(1.0 / 60.0);
        }
        assert!(rt.state.extension_dialog.editor_height >= 270.0);
        let (footer, _) = rt.presented("extension-submit").unwrap();
        let (card, _) = rt.presented("extension-card-editor").unwrap();
        assert!(footer[1] + footer[3] <= card[1] + card[3] + 0.1);
    }
    #[test]
    fn confirm_does_not_take_focus_away_from_composer() {
        let mut s = AppState::new();
        s.phase = crate::state::Phase::Idle;
        s.startup.promoted = true;
        s.draft.focused = true;
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (900.0, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..8 {
            rt.frame(1.0 / 60.0);
        }
        assert!(rt.state.draft.focused);
        rt.update(|s, _| {
            s.receive_extension_dialog(
                json!({"id":"confirm","method":"confirm","title":"Confirm","message":"Continue?"}),
            )
        });
        for _ in 0..8 {
            rt.frame(1.0 / 60.0);
        }
        assert!(rt.state.draft.focused);
    }
    #[test]
    fn confirm_summary_uses_javascript_trim_for_bom_and_nel() {
        assert_eq!(summary(&json!({"method":"confirm","message":"\u{feff}\n\t answer \r\nnext"})), Some("answer"));
        assert_eq!(summary(&json!({"method":"confirm","message":"\u{85}\nanswer"})), Some("\u{85}"));
    }
    #[test]
    fn collapsed_text_matches_css_whitespace_without_losing_nonbreaking_space() {
        assert_eq!(single_line(" a\n b\t c\u{a0}d "), "a b c\u{a0}d");
    }
    #[test]
    fn long_title_and_options_scroll_without_covering_footer_and_collapse_to_one_row() {
        let mut s = AppState::new();
        s.phase = crate::state::Phase::Idle;
        s.startup.promoted = true;
        s.receive_extension_dialog(json!({"id":"long","method":"select","title":"中文标题\n".repeat(40),"options":["Long option text ".repeat(100),"Second option"]}));
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (900.0, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..10 {
            rt.frame(1.0 / 60.0);
        }
        let (card, _) = rt.presented("extension-card-long").unwrap();
        let (footer, _) = rt.presented("deny").unwrap();
        assert!(card[2] <= 560.1);
        assert!(footer[1] + footer[3] <= card[1] + card[3] + 0.1);
        rt.update(|state, _| state.extension_dialog.collapsed = true);
        for _ in 0..5 {
            rt.frame(1.0 / 60.0);
        }
        let (summary, _) = rt.presented("extension-expand").unwrap();
        assert!(summary[3] < 60.0, "collapsed height {}", summary[3]);
    }
    #[test]
    fn server_expiration_is_displayed_but_only_server_close_removes_request() {
        let mut s = AppState::new();
        s.receive_extension_dialog(json!({"id":"expired","method":"confirm","expiresAt":1}));
        assert_eq!(remaining(s.dialog.as_ref().unwrap()), Some(0));
        assert!(s.dialog.is_some());
        assert_eq!(remaining(&json!({})), None);
    }
    #[test]
    fn confirm_card_and_collapse_stay_in_chat_without_global_backdrop() {
        for width in [900.0, 1100.0] {
            let mut s = AppState::new();
            s.phase = crate::state::Phase::Idle;
            s.startup.promoted = true;
            s.messages
                .push(json!({"role":"assistant","content":"Conversation"}));
            s.agent(json!({"type":"extension_ui_request","id":"ask","method":"confirm","title":"Sound permission fixture","message":"Continue the local fixture response?"}));
            let mut rt = rune::Runtime::new(
                s,
                crate::view::view,
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..12 {
                rt.frame(1.0 / 60.0);
            }
            let (card, _) = rt.presented("extension-card-ask").expect("extension card");
            assert!(
                card[0] >= 260.0 && card[2] <= 560.1 && card[3] < 260.0,
                "{card:?}"
            );
            let bounds = rt.state.extension_dialog.bounds;
            assert!(
                card[1] >= bounds[1] && card[1] + card[3] <= bounds[1] + bounds[3] + 0.1,
                "{card:?} {bounds:?}"
            );
            assert!(rt.presented("composer").is_some());
            let (rect, _) = rt.presented("extension-collapse").unwrap();
            let (x, y) = (rect[0] + rect[2] / 2.0, rect[1] + rect[3] / 2.0);
            rt.pointer_move(x, y);
            rt.pointer_down(x, y);
            rt.frame(1.0 / 60.0);
            rt.pointer_up(x, y);
            for _ in 0..4 {
                rt.frame(1.0 / 60.0);
            }
            assert!(rt.state.extension_dialog.collapsed);
            assert!(rt.presented("extension-expand").is_some());
            assert!(
                rt.elements()
                    .iter()
                    .all(|element| element.key.as_deref() != Some("allow") || element.exiting)
            );
            assert!(rt.presented("composer").is_some());
        }
    }
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    crate::grill_view::task(s,k,layers);
    if crate::grill_view::view(s,k,layers){return;}
    let Some(request) = &s.dialog else { return };
    if s.settings_open || s.images.viewer.is_some() {
        return;
    }
    let [x, y, w, h] = s.extension_dialog.bounds;
    if w <= 40.0 || h <= 40.0 {
        return;
    }
    let width = (w - 40.0).min(560.0);
    let available = (h - 40.0).min(760.0);
    let id = request["id"].as_str().unwrap_or("").to_owned();
    let method = request["method"].as_str().unwrap_or("");
    let title = request["title"].as_str().unwrap_or("").to_owned();
    let mut outer = col()
        .absolute(x + 20.0, y + 20.0)
        .w(w - 40.0)
        .h(h - 40.0)
        .min_h(0.0)
        .items_center();
    if s.extension_dialog.collapsed {
        let mut pill = row()
            .w(width)
            .gap(10.0)
            .px(12.0)
            .py(10.0)
            .center_y()
            .radius(8.0)
            .border(1.0, k.c.border_weak)
            .fill(k.c.bg_base)
            .shadow(12.0, 32.0, rune::Color::BLACK.alpha(0.18))
            .role("button")
            .label(title.clone())
            .focusable(true)
            .hit()
            .on_press(|s: &mut AppState| {
                s.extension_dialog.collapsed = false;
                s.extension_dialog.focused.clear();
            })
            .on_key(AppState::extension_toggle_key)
            .child(label(tr("chat.extensionPending"), 11.0, 650.0).color(k.c.text_accent))
            .child(
                label(single_line(&title), 13.0, 600.0)
                    .color(k.c.text_base)
                    .key("extension-collapsed-title")
                    .truncate()
                    .grow(1.0)
                    .min_w(0.0)
                    .clip_rounded(0.0),
            );
        if let Some(summary) = summary(request) {
            pill = pill.child(
                label(single_line(&summary), 12.0, 400.0)
                    .truncate()
                    .max_w(width * 0.34)
                    .color(k.c.text_faint)
                    .clip_rounded(0.0),
            );
        }
        pill = pill
            .child(countdown(request, k))
            .child(label(tr("chat.extensionExpand"), 12.0, 400.0).color(k.c.text_muted))
            .key("extension-expand");
        layers.push(outer.child(pill));
        return;
    }
    outer = outer.center();
    let header = row()
        .w_full()
        .gap(8.0)
        .px(14.0)
        .py(12.0)
        .items_start()
        .child(
            col()
                .grow(1.0)
                .min_w(0.0)
                .gap(3.0)
                .child(label(title, 14.0, 650.0).color(k.c.text_base))
                .child(
                    row()
                        .gap(8.0)
                        .center_y()
                        .child(
                            label(tr("chat.extensionRequest"), 11.0, 400.0)
                                .font(TextStyle {
                                    size: 11.0,
                                    weight: 400.0,
                                    line_height: 16.0,
                                    ..k.ty.mono
                                })
                                .color(k.c.text_faint),
                        )
                        .child(countdown(request, k)),
                ),
        )
        .child(
            row()
                .size(28.0, 28.0)
                .center()
                .radius(6.0)
                .border(1.0, k.c.border_weak)
                .fill(k.c.layer_01)
                .hover_fill(k.c.hover)
                .role("button")
                .label(tr("chat.extensionCollapse"))
                .focusable(true)
                .hit()
                .on_press(|s: &mut AppState| s.extension_dialog.collapsed = true)
                .on_key(AppState::extension_toggle_key)
                .child(label("⌄", 14.0, 600.0).color(k.c.text_muted))
                .key("extension-collapse"),
        );
    let mut content = col().w_full().padding(14.0);
    match method {
        "confirm" => {
            content = content.child(
                Markdown::new(request["message"].as_str().unwrap_or(""))
                    .style(
                        MarkdownStyle::from_kit(k).body_font(
                            TextStyle::new(s.preferences.font_size, 400.0)
                                .lh(s.preferences.font_size * 1.7),
                        ),
                    )
                    .build(k),
            );
        }
        "select" => {
            let options = request["options"].as_array().cloned().unwrap_or_default();
            let count = options.len();
            let mut items = col().w_full().gap(8.0);
            for (index, option) in options.into_iter().enumerate() {
                let value = option.as_str().unwrap_or("").to_owned();
                let answer = value.clone();
                let keys = value.clone();
                items = items.child(
                    col()
                        .w_full()
                        .px(10.0)
                        .py(9.0)
                        .radius(7.0)
                        .border(1.0, k.c.border_weak)
                        .fill(k.c.layer_01)
                        .hover_fill(k.c.hover)
                        .role("button")
                        .label(value.clone())
                        .focusable(true)
                        .focus_ring(2.0, 0.0, rune::color::hex("#e59700").unwrap())
                        .focus_ring_radius(7.0)
                        .hit()
                        .on_press(move |s: &mut AppState| s.respond(json!({"value":answer})))
                        .on_key(move |s: &mut AppState, key: &KeyEvent, tx: &mut Tx| {
                            let next = match key.key {
                                Key::Down | Key::Right => Some((index + 1) % count),
                                Key::Up | Key::Left => Some((index + count - 1) % count),
                                Key::Home => Some(0),
                                Key::End => Some(count - 1),
                                Key::Enter => {
                                    s.respond(json!({"value":keys}));
                                    return true;
                                }
                                Key::Text(ref value) if value == " " => {
                                    s.respond(json!({"value":keys}));
                                    return true;
                                }
                                _ => None,
                            };
                            if let Some(next) = next {
                                tx.focus(format!("answer-{next}"), true);
                                true
                            } else {
                                false
                            }
                        })
                        .child(
                            Markdown::new(value)
                                .style(
                                    MarkdownStyle::from_kit(k).body_font(
                                        TextStyle::new(s.preferences.font_size, 400.0)
                                            .lh(s.preferences.font_size * 1.7),
                                    ),
                                )
                                .build(k),
                        )
                        .key(format!("answer-{index}")),
                );
            }
            content = content.child(items);
        }
        "input" | "editor" => {
            let mut form = k.clone();
            form.ty.ui = TextStyle::new(13.0, 400.0).lh(20.15);
            let mut metrics = form
                .metrics
                .text_area
                .unwrap_or_else(|| rune_kit::TextAreaMetrics::kit(&form));
            metrics.style = if method == "editor" {
                TextStyle {
                    size: 13.0,
                    weight: 400.0,
                    line_height: 20.15,
                    ..k.ty.mono
                }
            } else {
                TextStyle::new(13.0, 400.0).lh(20.15)
            };
            metrics.padding = 0.0;
            form.metrics.text_area = Some(metrics);
            let edit = if method == "editor" {
                TextArea::new(&s.answer)
                    .label(tr("chat.extensionInput"))
                    .width(None)
                    .rows(10)
                    .plain()
                    .on_edit(|s: &mut AppState| &mut s.answer)
                    .on_key(AppState::extension_edit_key)
                    .build(&form)
                    .h_full()
                    .key("extension-editor")
            } else {
                TextInput::new(&s.answer)
                    .label(tr("chat.extensionInput"))
                    .placeholder(request["placeholder"].as_str().unwrap_or(""))
                    .width(None)
                    .plain()
                    .on_edit(|s: &mut AppState| &mut s.answer)
                    .on_key(AppState::extension_edit_key)
                    .build(&form)
                    .key("extension-input")
            };
            let field = col()
                .w_full()
                .padding(if method == "editor" { 10.0 } else { 9.0 })
                .radius(7.0)
                .border(1.0, k.c.border_weak)
                .fill(k.c.layer_01)
                .child(edit);
            content = content.child(if method == "editor" {
                col()
                    .w_full()
                    .h(s.extension_dialog.editor_height.max(220.0))
                    .child(field.h_full())
                    .child(
                        row()
                            .size(12.0, 12.0)
                            .pin(None, None, Some(2.0), Some(2.0))
                            .cursor(rune::Cursor::ResizeNs)
                            .role("separator")
                            .label(tr("chat.extensionInput"))
                            .hit()
                            .on_drag(|s: &mut AppState, drag: &mut rune::Drag, _| {
                                match drag.phase {
                                    rune::Phase::Down => {
                                        s.extension_dialog.editor_drag =
                                            s.extension_dialog.editor_height.max(220.0)
                                    }
                                    rune::Phase::Move => {
                                        s.extension_dialog.editor_height =
                                            (s.extension_dialog.editor_drag + drag.dy).max(220.0)
                                    }
                                    rune::Phase::Up => {
                                        if drag.cancelled() {
                                            s.extension_dialog.editor_height =
                                                s.extension_dialog.editor_drag;
                                        }
                                    }
                                }
                            })
                            .child(rune::icon(&RESIZE, 12.0).color(k.c.text_faint))
                            .key("extension-editor-resize"),
                    )
            } else {
                field
            });
        }
        _ => {}
    }
    let mut footer = row()
        .w_full()
        .justify_end()
        .gap(8.0)
        .px(14.0)
        .py(10.0)
        .fill(k.c.layer_01)
        .child(action(tr("chat.cancel"), false, "deny", k, |s| {
            s.respond(json!({"cancelled":true}))
        }));
    if method == "confirm" {
        footer = footer.child(action(tr("chat.confirm"), true, "allow", k, |s| {
            s.respond(json!({"confirmed":true}))
        }));
    } else if method != "select" {
        footer = footer.child(action(
            tr("chat.submit"),
            true,
            "extension-submit",
            k,
            |s| s.respond(json!({"value":s.answer.text})),
        ));
    }
    let focus = match method {
        "select"
            if request["options"]
                .as_array()
                .is_some_and(|options| !options.is_empty()) =>
        {
            "answer-0"
        }
        "input" => "extension-input",
        "editor" => "extension-editor",
        _ => "",
    }
    .to_owned();
    let select_focus = method == "select";
    let card = col()
        .w(width)
        .max_h(available)
        .min_h(0.0)
        .fill(k.c.bg_base)
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .shadow(20.0, 60.0, rune::Color::BLACK.alpha(0.28))
        .role("dialog")
        .label(request["title"].as_str().unwrap_or(""))
        .hit()
        .on_key(|s: &mut AppState, key: &KeyEvent, _| {
            if key.key == Key::Escape && s.answer.preedit().is_none() {
                s.respond(json!({"cancelled":true}));
                true
            } else {
                false
            }
        })
        .child(
            col()
                .w_full()
                .min_h(0.0)
                .max_h((available - 2.0).max(0.0))
                .clip_rounded(7.0)
                .child(
                    col()
                        .w_full()
                        .min_h(0.0)
                        .max_h((available - 57.0).max(0.0))
                        .scroll(ScrollSpec::default())
                        .child(header)
                        .child(col().w_full().h(1.0).fill(k.c.border_weak))
                        .child(content),
                )
                .child(col().w_full().h(1.0).fill(k.c.border_weak))
                .child(footer),
        )
        .key(format!("extension-card-{id}"))
        .on_layout_tx(move |s: &mut AppState, _, tx| {
            if s.extension_dialog.focused != id {
                s.extension_dialog.focused = id.clone();
                if !focus.is_empty() {
                    tx.focus(focus.clone(), select_focus);
                }
            }
        });
    layers.push(outer.child(card));
}
