use crate::{grill_draft::Fault, i18n::t, state::AppState};
use rune::{El, Key, KeyEvent, TextStyle, Tx, col, row, text};
use rune_kit::{Kit, TextArea};
use serde_json::Value;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
#[cfg(test)]
#[path = "grill_view_tests.rs"]
mod tests;

fn prose(value: impl Into<String>, size: f32, weight: f32, k: &Kit) -> El {
    text(value)
        .font(TextStyle::new(size, weight).lh(size * 1.7))
        .color(k.c.text_base)
        .wrap_anywhere()
        .min_w(0.0)
}
fn button(
    label: String,
    key: &str,
    disabled: bool,
    primary: bool,
    k: &Kit,
    action: impl Fn(&mut AppState) + 'static,
) -> El {
    row()
        .key(key)
        .min_w(0.0)
        .px(12.0)
        .py(8.0)
        .radius(7.0)
        .border(1.0, k.c.border_weak)
        .fill(if primary {
            k.c.text_accent
        } else {
            k.c.layer_01
        })
        .hover_fill(if primary {
            k.c.text_accent.alpha(0.9)
        } else {
            k.c.hover
        })
        .role("button")
        .label(label.clone())
        .focusable(true)
        .disabled(disabled)
        .opacity(if disabled { 0.45 } else { 1.0 })
        .hit()
        .on_press(action)
        .child(prose(label, 14.0, 400.0, k).color(if primary {
            k.c.text_contrast
        } else {
            k.c.text_base
        }))
}
fn expires(s: &AppState) -> bool {
    s.dialog
        .as_ref()
        .and_then(|request| request["expiresAt"].as_u64())
        .is_some_and(|deadline| {
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis()
                >= deadline as u128
        })
}
fn countdown(s: &AppState, k: &Kit) -> Option<El> {
    let deadline = s.dialog.as_ref()?["expiresAt"].as_u64()?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    Some(
        prose(
            crate::i18n::format(
                "chat.extensionExpiresIn",
                &[(
                    "seconds",
                    &deadline.saturating_sub(now).div_ceil(1000).to_string(),
                )],
            ),
            11.0,
            400.0,
            k,
        )
        .color(k.c.text_faint),
    )
}
fn heading(s: &AppState, meta: &Value) -> String {
    if s.grill.inline() && meta["screen"] != "question" {
        t(if meta["screen"] == "final-review" {
            "grill.confirmPlan"
        } else {
            "grill.stageReview"
        })
    } else {
        meta["heading"]
            .as_str()
            .or_else(|| {
                s.dialog
                    .as_ref()
                    .and_then(|request| request["title"].as_str())
            })
            .unwrap_or("")
            .into()
    }
}
fn options(meta: &Value) -> &[Value] {
    meta["actions"].as_array().map(Vec::as_slice).unwrap_or(&[])
}
struct Action {
    key: String,
    label: String,
    disabled: bool,
    primary: bool,
    intent: String,
    option: Option<String>,
}
fn actions(s: &AppState, meta: &Value) -> Vec<Action> {
    let inline = s.grill.inline();
    let question = meta["screen"] == "question";
    let blocked = s.grill_blocked();
    let exit_blocked = s.grill.busy || expires(s);
    let mut result = Vec::new();
    if s.grill.ending {
        result.push(Action {
            key: "grill-confirm-end".into(),
            label: t("grill.endTask"),
            disabled: exit_blocked,
            primary: false,
            intent: "cancel".into(),
            option: None,
        });
        result.push(Action {
            key: "grill-keep".into(),
            label: t("grill.keepTask"),
            disabled: blocked,
            primary: false,
            intent: "keep".into(),
            option: None,
        });
        return result;
    }
    for (index, action) in options(meta).iter().enumerate() {
        let kind = action["kind"].as_str().unwrap_or("");
        if matches!(kind, "answer" | "edit")
            || inline && kind == "custom"
            || inline && !question && s.grill.has_text() && matches!(kind, "confirm" | "next")
        {
            continue;
        }
        let primary = matches!(kind, "confirm" | "next");
        let label = if inline && kind == "confirm" {
            t(if meta["screen"] == "final-review" {
                "grill.confirmContinue"
            } else {
                "grill.confirmStage"
            })
        } else {
            action["label"]
                .as_str()
                .or(action["option"].as_str())
                .unwrap_or("")
                .into()
        };
        result.push(Action {
            key: format!("grill-action-{index}"),
            label,
            disabled: if kind == "pause" {
                exit_blocked
            } else {
                blocked || inline && s.grill.has_text()
            },
            primary,
            intent: if kind == "pause" { "pause" } else { "option" }.into(),
            option: action["option"].as_str().map(str::to_owned),
        });
    }
    result.push(Action {
        key: "grill-end".into(),
        label: t(if inline {
            "grill.endTask"
        } else {
            "chat.cancel"
        }),
        disabled: exit_blocked,
        primary: false,
        intent: if inline { "end" } else { "cancel" }.into(),
        option: None,
    });
    if question
        && (inline
            || options(meta)
                .iter()
                .any(|action| action["kind"] == "answer"))
    {
        result.push(Action {
            key: "grill-next".into(),
            label: t("grill.next"),
            disabled: blocked
                || s.grill.selected().is_none() && !(inline && s.grill.has_text())
                || inline && s.grill.length() > 4000,
            primary: true,
            intent: "answer".into(),
            option: None,
        });
    }
    if inline && !question && s.grill.has_text() {
        result.push(Action {
            key: "grill-feedback".into(),
            label: t("grill.submitAdjustment"),
            disabled: blocked || s.grill.length() > 4000,
            primary: true,
            intent: "feedback".into(),
            option: None,
        });
    }
    result.sort_by_key(|action| action.primary);
    result
}
fn focus_keys(s: &AppState, meta: &Value) -> Vec<String> {
    let mut keys = vec!["grill-collapse".into(), "grill-scroll".into()];
    let blocked = s.grill_blocked();
    if !blocked {
        for (index, action) in options(meta).iter().enumerate() {
            if action["kind"] == "answer" {
                keys.push(format!("grill-option-{index}"));
            }
        }
    }
    if s.grill.inline() && !blocked {
        if meta["screen"] == "question" && s.grill.selected().is_some() {
            keys.push("grill-clear-selection".into());
        }
        keys.push("grill-editor".into());
    }
    if !blocked && !(s.grill.inline() && s.grill.has_text()) {
        for (index, action) in options(meta).iter().enumerate() {
            if action["kind"] == "edit" {
                keys.push(format!("grill-edit-{index}"));
            }
        }
    }
    if s.grill.save_fault().is_some()
        && !s.grill.busy
        && s.grill.draft.as_ref().is_some_and(|draft| !draft.loading())
    {
        keys.push("grill-retry".into());
    }
    keys.extend(
        actions(s, meta)
            .into_iter()
            .filter(|action| !action.disabled)
            .map(|action| action.key),
    );
    keys
}
impl AppState {
    fn grill_keyboard(&mut self, event: &KeyEvent, tx: &mut Tx) -> bool {
        let composing = self.grill.editor.preedit().is_some()
            || self
                .grill
                .composing
                .is_some_and(|when| when.elapsed() < Duration::from_millis(100));
        if composing && matches!(event.key, Key::Enter | Key::Escape) {
            return true;
        }
        if composing && event.key == Key::Text(" ".into()) {
            return true;
        }
        if event.key == Key::Enter {
            if tx.focus_within("grill-editor") && !self.grill_blocked() {
                self.grill.editor.insert("\n");
                self.grill_edit();
            }
            return true;
        }
        if event.key == Key::Escape {
            if self.grill.inline() {
                self.grill.collapsed = true;
                self.grill.focus = true;
            } else {
                self.grill_submit("cancel", None);
            }
            return true;
        }
        let Some(meta) = self.grill.meta.as_ref() else {
            return false;
        };
        if event.key == Key::Tab {
            let keys = focus_keys(self, meta);
            if keys.is_empty() {
                return true;
            }
            let index = keys.iter().position(|key| tx.focus_within(key));
            let next = match index {
                Some(index) => {
                    if event.mods.shift {
                        (index + keys.len() - 1) % keys.len()
                    } else {
                        (index + 1) % keys.len()
                    }
                }
                None => {
                    if event.mods.shift {
                        keys.len() - 1
                    } else {
                        0
                    }
                }
            };
            tx.focus(&keys[next], true);
            return true;
        }
        if self.grill_blocked() {
            return false;
        }
        let answers: Vec<(usize, String)> = options(meta)
            .iter()
            .enumerate()
            .filter(|(_, action)| action["kind"] == "answer")
            .filter_map(|(index, action)| Some((index, action["option"].as_str()?.into())))
            .collect();
        let Some(index) = answers
            .iter()
            .position(|(index, _)| tx.focus_within(&format!("grill-option-{index}")))
        else {
            return false;
        };
        let next = match event.key {
            Key::Down | Key::Right => (index + 1) % answers.len(),
            Key::Up | Key::Left => (index + answers.len() - 1) % answers.len(),
            Key::Home => 0,
            Key::End => answers.len() - 1,
            _ => return false,
        };
        let (index, option) = answers[next].clone();
        self.grill_choose(Some(option));
        let key = format!("grill-option-{index}");
        tx.focus(&key, true);
        tx.scroll_into_view(key);
        true
    }
}
static RESIZE: rune::Icon = rune::Icon {
    name: "GRILL_RESIZE",
    view: 12.0,
    body: r#"<path d="M3 10L10 3M6 10L10 6M9 10L10 9" fill="none" stroke="currentColor"/>"#,
};
/// Returns true when the request belongs to the dedicated card, including validation in flight.
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) -> bool {
    let Some(request) = s.dialog.as_ref() else {
        return false;
    };
    if request["method"] != "select" || request["grill"]["kind"] != "pi-grill-me" {
        return false;
    }
    if s.grill.checked && s.grill.meta.is_none() {
        return false;
    }
    if s.settings_open || s.images.viewer.is_some() {
        return true;
    }
    let [x, y, w, h] = s.extension_dialog.bounds;
    if w < 40.0 || h < 40.0 {
        return true;
    }
    let pad = (s.workspace.viewport[0] * 0.02).clamp(8.0, 20.0);
    let width = (w - pad * 2.0).min(760.0);
    let height = (h - pad * 2.0).max(1.0);
    let mut outer = col()
        .absolute(x + pad, y + pad)
        .w(w - pad * 2.0)
        .h(height)
        .min_h(0.0)
        .items_center();
    let Some(meta) = &s.grill.meta else {
        layers.push(
            outer.child(
                col()
                    .w(width)
                    .px(14.0)
                    .py(12.0)
                    .radius(10.0)
                    .fill(k.c.bg_base)
                    .border(1.0, k.c.border_weak)
                    .child(prose(t("正在读取会话…"), 14.0, 400.0, k)),
            ),
        );
        return true;
    };
    let title = heading(s, meta);
    if s.grill.collapsed {
        let mut expand = button(
            format!("Grill Me · {title} · {}", t("chat.extensionExpand")),
            "grill-expand",
            false,
            false,
            k,
            |s| {
                s.grill.collapsed = false;
                s.grill.focus = true;
            },
        )
        .w(width)
        .expanded(false);
        if let Some(countdown) = countdown(s, k) {
            expand = expand.child(countdown);
        }
        layers.push(outer.child(expand));
        return true;
    }
    outer = outer.justify_center();
    let blocked = s.grill_blocked();
    let inline = s.grill.inline();
    let question = meta["screen"] == "question";
    let screen = t(if question {
        "grill.question"
    } else if meta["screen"] == "stage-review" {
        "grill.stageReview"
    } else {
        "grill.finalReview"
    });
    let mut header = row()
        .w_full()
        .min_h(46.0)
        .gap(8.0)
        .px(14.0)
        .py(10.0)
        .center_y()
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(prose("Grill Me", 12.0, 600.0, k).color(k.c.text_accent))
        .child(
            prose(screen, 12.0, 400.0, k)
                .color(k.c.text_faint)
                .grow(1.0),
        );
    if let Some(countdown) = countdown(s, k) {
        header = header.child(countdown);
    }
    header = header.child(
        button("−".into(), "grill-collapse", false, false, k, |s| {
            s.grill.collapsed = true;
            s.grill.focus = true;
        })
        .label(t("chat.extensionCollapse"))
        .expanded(true)
        .px(10.0)
        .py(4.0),
    );
    let body_pad = (s.workspace.viewport[0] * 0.03).clamp(12.0, 22.0);
    let mut body = col()
        .key("grill-scroll")
        .w_full()
        .min_w(0.0)
        .min_h(0.0)
        .shrink()
        .scroll(rune::ScrollSpec::default())
        .focusable(true)
        .role("region")
        .label(title.clone())
        .px(body_pad)
        .py(16.0)
        .gap(12.0);
    if let Some(stages) = meta["stages"].as_array() {
        if stages.len() == 1 {
            let stage = &stages[0];
            body = body.child(
                prose(
                    format!(
                        "{} · {}",
                        stage["title"].as_str().unwrap_or(""),
                        t(format!(
                            "grill.{}",
                            stage["status"].as_str().unwrap_or("pending")
                        ))
                    ),
                    12.0,
                    400.0,
                    k,
                )
                .color(k.c.text_faint),
            );
        } else if !stages.is_empty() {
            let mut list = row().w_full().min_w(0.0).gap(18.0).pb(4.0).scroll_x();
            for (index, stage) in stages.iter().enumerate() {
                let color = if stage["status"] == "active" {
                    k.c.text_accent
                } else {
                    k.c.text_faint
                };
                list = list.child(
                    col()
                        .gap(2.0)
                        .child(
                            prose(
                                format!("{}. {}", index + 1, stage["title"].as_str().unwrap_or("")),
                                12.0,
                                400.0,
                                k,
                            )
                            .color(color),
                        )
                        .child(
                            prose(
                                t(format!(
                                    "grill.{}",
                                    stage["status"].as_str().unwrap_or("pending")
                                )),
                                11.0,
                                400.0,
                                k,
                            )
                            .color(color),
                        ),
                );
            }
            body = body.child(list);
        }
    }
    if let Some(task) = meta["taskTitle"].as_str() {
        body = body.child(
            text(task.to_owned())
                .w_full()
                .truncate()
                .font(TextStyle::new(12.0, 400.0))
                .color(k.c.text_faint),
        );
    }
    body =
        body.child(prose(title.clone(), 20.0, 600.0, k).font(TextStyle::new(20.0, 600.0).lh(28.0)));
    let mut explanation = col().w_full().gap(16.0).min_w(0.0);
    if let Some(sections) = meta["sections"]
        .as_array()
        .filter(|sections| !sections.is_empty())
    {
        for section in sections {
            explanation = explanation.child(
                col()
                    .w_full()
                    .gap(4.0)
                    .child(prose(
                        section["title"].as_str().unwrap_or(""),
                        14.0,
                        600.0,
                        k,
                    ))
                    .child(prose(
                        section["body"].as_str().unwrap_or(""),
                        14.0,
                        400.0,
                        k,
                    )),
            );
        }
    } else if inline && !question {
        for paragraph in meta["body"].as_str().unwrap_or("").split("\n\n") {
            let mut section = col().w_full().gap(4.0);
            if let Some((title, body)) = paragraph.split_once("\n").filter(|(title, _)| {
                matches!(
                    *title,
                    "当前需求：" | "累计问答：" | "范围变更：" | "待核对反馈：" | "完整边界："
                )
            }) {
                section = section
                    .child(prose(title, 14.0, 600.0, k))
                    .child(prose(body, 14.0, 400.0, k));
            } else {
                section = section.child(prose(paragraph, 14.0, 400.0, k));
            }
            explanation = explanation.child(section);
        }
    } else {
        explanation = explanation.child(prose(meta["body"].as_str().unwrap_or(""), 14.0, 400.0, k));
    }
    body = body.child(explanation);
    let mut radios = col()
        .w_full()
        .gap(8.0)
        .role("radiogroup")
        .label(title.clone());
    let mut has_answers = false;
    for (index, action) in options(meta).iter().enumerate() {
        if action["kind"] != "answer" {
            continue;
        }
        has_answers = true;
        let Some(option) = action["option"].as_str() else {
            continue;
        };
        let option = option.to_owned();
        let selected = s.grill.selected() == Some(&option);
        let label = action["label"].as_str().unwrap_or(&option).to_owned();
        radios = radios.child(
            button(
                format!("{} {label}", if selected { "◉" } else { "○" }),
                &format!("grill-option-{index}"),
                blocked,
                false,
                k,
                move |s| s.grill_choose(Some(option.clone())),
            )
            .role("radio")
            .checked(selected)
            .w_full()
            .px(12.0)
            .py(11.0)
            .fill(k.c.bg_base)
            .border(
                if selected { 2.0 } else { 1.0 },
                if selected {
                    k.c.text_accent
                } else {
                    k.c.border_weak
                },
            ),
        );
    }
    if has_answers {
        body = body.child(radios);
    }
    if inline {
        let mut label = row().w_full().min_w(0.0).gap(6.0).center_y().child(
            prose(
                t(if question {
                    "grill.yourThoughts"
                } else {
                    "grill.adjustments"
                }),
                14.0,
                400.0,
                k,
            )
            .grow(1.0),
        );
        if question && s.grill.selected().is_some() {
            label = label.child(
                button(
                    t("grill.clearSelection"),
                    "grill-clear-selection",
                    blocked,
                    false,
                    k,
                    |s| s.grill_choose(None),
                )
                .px(6.0)
                .py(3.0),
            );
        }
        let mut form = k.clone();
        form.ty.body = TextStyle::new(14.0, 400.0).lh(23.8);
        let editor = TextArea::new(&s.grill.editor)
            .label(t(if question {
                "grill.yourThoughts"
            } else {
                "grill.adjustments"
            }))
            .plain()
            .rows(3)
            .width(None)
            .on_edit(|s: &mut AppState| &mut s.grill.editor)
            .on_change(|s: &mut AppState, _| s.grill_edit())
            .build(&form)
            .key("grill-editor")
            .disabled(blocked);
        let editor_height = s
            .grill
            .editor_height
            .max(78.0)
            .min(s.workspace.viewport[1] * 0.35);
        let editor = col()
            .w_full()
            .h(editor_height)
            .padding(8.0)
            .radius(7.0)
            .border(1.0, k.c.border_weak)
            .fill(k.c.layer_01)
            .child(editor.h_full())
            .child(
                row()
                    .size(12.0, 12.0)
                    .pin(None, None, Some(1.0), Some(1.0))
                    .key("grill-editor-resize")
                    .cursor(rune::Cursor::ResizeNs)
                    .hit()
                    .on_drag(
                        |s: &mut AppState, drag: &mut rune::Drag, _| match drag.phase {
                            rune::Phase::Down => {
                                s.grill.editor_drag = s.grill.editor_height.max(78.0)
                            }
                            rune::Phase::Move => {
                                s.grill.editor_height = (s.grill.editor_drag + drag.dy)
                                    .clamp(78.0, (s.workspace.viewport[1] * 0.35).max(78.0))
                            }
                            rune::Phase::Up => {
                                if drag.cancelled() {
                                    s.grill.editor_height = s.grill.editor_drag;
                                }
                            }
                        },
                    )
                    .child(rune::icon(&RESIZE, 12.0).color(k.c.text_faint)),
            );
        body = body.child(
            col().w_full().gap(6.0).child(label).child(editor).child(
                prose(
                    if s.grill.length() > 4000 {
                        t("grill.tooLong")
                    } else {
                        format!("{} / 4000", s.grill.length())
                    },
                    11.0,
                    400.0,
                    k,
                )
                .color(if s.grill.length() > 4000 {
                    k.c.danger.fg
                } else {
                    k.c.text_faint
                })
                .w_full()
                .align(rune::Align::End),
            ),
        );
    }
    for (index, action) in options(meta).iter().enumerate() {
        if action["kind"] != "edit" {
            continue;
        }
        let option = action["option"].as_str().unwrap_or("").to_owned();
        body = body.child(
            button(
                action["label"].as_str().unwrap_or(&option).into(),
                &format!("grill-edit-{index}"),
                blocked || inline && s.grill.has_text(),
                false,
                k,
                move |s| s.grill_submit("option", Some(option.clone())),
            )
            .w_full(),
        );
    }
    let mut footer = row()
        .key("grill-footer")
        .w_full()
        .min_w(0.0)
        .min_h(52.0)
        .max_h((s.workspace.viewport[1] * 0.45).min(height))
        .flex_wrap()
        .scroll(rune::ScrollSpec::default())
        .gap(8.0)
        .px(14.0)
        .py(10.0)
        .fill(k.c.layer_01)
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak);
    if let Some(fault) = s.grill.save_fault() {
        let conflict = *fault == Fault::Conflict;
        footer = footer.child(
            col()
                .w_full()
                .gap(6.0)
                .child(
                    prose(
                        t(if conflict {
                            "grill.draftConflict"
                        } else {
                            "grill.draftFailed"
                        }),
                        14.0,
                        400.0,
                        k,
                    )
                    .color(k.c.danger.fg),
                )
                .child(button(
                    t(if conflict {
                        "grill.loadRemoteDraft"
                    } else {
                        "grill.retryDraft"
                    }),
                    "grill-retry",
                    s.grill.busy || s.grill.draft.as_ref().is_some_and(|draft| draft.loading()),
                    false,
                    k,
                    AppState::grill_retry_draft,
                )),
        );
    }
    if s.grill.response_error {
        footer = footer.child(
            prose(t("grill.sendFailed"), 14.0, 400.0, k)
                .color(k.c.danger.fg)
                .w_full()
                .role("alert"),
        );
    }
    if s.grill.ending {
        footer = footer.child(prose(t("grill.endConfirm"), 14.0, 400.0, k).w_full());
    }
    let mut inserted_spacer = false;
    for action in actions(s, meta) {
        if action.primary && !inserted_spacer {
            footer = footer.child(row().grow(1.0));
            inserted_spacer = true;
        }
        let intent = action.intent;
        let option = action.option;
        footer = footer.child(button(
            action.label,
            &action.key,
            action.disabled,
            action.primary,
            k,
            move |s| match intent.as_str() {
                "end" => s.grill.ending = true,
                "keep" => s.grill.ending = false,
                _ => s.grill_submit(&intent, option.clone()),
            },
        ));
    }
    let card = col()
        .key("grill-card")
        .w(width)
        .max_h(height)
        .min_h(0.0)
        .min_w(0.0)
        .radius(12.0)
        .clip_rounded(12.0)
        .fill(k.c.bg_base)
        .border(1.0, k.c.border_weak)
        .role("dialog")
        .label(title)
        .focusable(true)
        .tab_index(-1)
        .no_focus_ring()
        .on_key_preview(AppState::grill_keyboard)
        .child(header)
        .child(body)
        .child(footer);
    layers.push(
        outer.child(
            col()
                .w(width)
                .max_h(height)
                .min_h(0.0)
                .radius(12.0)
                .fill(k.c.bg_base)
                .shadow(20.0, 60.0, rune::Color::BLACK.alpha(0.28))
                .child(card),
        ),
    );
    true
}
pub fn task(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    let task = &s.extension_status.display["grillTask"];
    if task["status"] != "paused"
        || s.dialog.is_some()
        || s.settings_open
        || s.images.viewer.is_some()
    {
        return;
    }
    let [x, y, w, h] = s.extension_dialog.bounds;
    if w < 40.0 || h < 40.0 {
        return;
    }
    let pad = (s.workspace.viewport[0] * 0.02).clamp(8.0, 20.0);
    let matches = s.grill.task_matches(task);
    let disabled = s.phase != crate::state::Phase::Idle || matches && s.grill.task_busy;
    let mut card = col()
        .w((w - pad * 2.0).min(760.0))
        .gap(6.0)
        .px(14.0)
        .py(12.0)
        .radius(10.0)
        .fill(k.c.bg_base)
        .border(1.0, k.c.border_weak)
        .role("region")
        .label(t("grill.paused"))
        .child(prose("Grill Me", 12.0, 600.0, k).color(k.c.text_accent))
        .child(
            text(task["title"].as_str().unwrap_or("").to_owned())
                .w_full()
                .truncate()
                .font(TextStyle::new(14.0, 600.0))
                .color(k.c.text_base),
        )
        .child(prose(t("grill.paused"), 14.0, 400.0, k).color(k.c.text_faint))
        .child(
            row()
                .w_full()
                .gap(8.0)
                .flex_wrap()
                .child(button(
                    t("grill.resumeTask"),
                    "grill-resume",
                    disabled,
                    true,
                    k,
                    |s| s.grill_task_action("resume"),
                ))
                .child(button(
                    t("grill.endTask"),
                    "grill-task-cancel",
                    disabled,
                    false,
                    k,
                    |s| s.grill_task_action("cancel"),
                )),
        );
    if matches && s.grill.task_error {
        card = card.child(
            prose(t("grill.taskActionFailed"), 14.0, 400.0, k)
                .color(k.c.danger.fg)
                .role("alert"),
        );
    }
    layers.push(
        col()
            .absolute(x + pad, y + pad)
            .w(w - pad * 2.0)
            .items_center()
            .child(card),
    );
}
