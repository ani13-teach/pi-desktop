use crate::{
    attachments::Attachment,
    bridge::encode_path,
    i18n::t as tr,
    state::{AppState, Event, Phase},
};
use rune::{El, TextEdit, Tx, col, row, text};
use rune_kit::Kit;
use serde_json::{Value, json};
use std::{
    ops::Range,
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Actions {
    pub busy: Option<(usize, &'static str)>,
    pub copied: Option<(String, Instant)>,
    pub pending: Option<(String, String, Vec<Attachment>)>,
    focus: bool,
    request: u64,
    pub skills_open: std::collections::HashSet<String>,
    pub times: std::collections::HashMap<i64, String>,
    times_pending: bool,
    times_retry: Option<Instant>,
    times_expires: Option<Instant>,
}
pub struct Done {
    pub revision: u64,
    pub request: u64,
    pub operation: &'static str,
    pub text: String,
    pub images: Vec<Attachment>,
    pub result: Result<Value, String>,
}
pub fn skill_command(value: &str) -> Option<String> {
    let rest = value.strip_prefix("<skill name=\"")?;
    let (name, rest) = rest.split_once('"')?;
    if name.is_empty() || name.contains('\n') {
        return None;
    }
    let rest = rest.strip_prefix(" location=\"")?;
    let (location, rest) = rest.split_once('"')?;
    if location.is_empty() || location.contains('\n') {
        return None;
    }
    let rest = rest.strip_prefix(">\nReferences are relative to ")?;
    let (reference, rest) = rest.split_once(".\n\n")?;
    if reference.is_empty() || reference.contains('\n') {
        return None;
    }
    let (_, suffix) = rest.rsplit_once("\n</skill>")?;
    if suffix.is_empty() {
        Some(format!("/skill:{name}"))
    } else {
        let args = suffix.strip_prefix("\n\n")?;
        if args.is_empty() {
            None
        } else {
            Some(format!("/skill:{name} {args}"))
        }
    }
}
pub fn content(message: &Value, range: Option<&Range<usize>>) -> String {
    let value = if let Some(value) = message["content"].as_str() {
        value.to_owned()
    } else {
        message["content"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
            .filter(|(i, block)| {
                block["type"] == "text" && range.is_none_or(|range| range.contains(i))
            })
            .filter_map(|(_, block)| block["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n")
    };
    if message["role"] == "user" {
        skill_command(&value).unwrap_or(value)
    } else {
        value
    }
}
pub fn skill_body(
    s: &AppState,
    index: usize,
    raw: &str,
    style: rune_kit::MarkdownStyle,
    k: &Kit,
) -> Option<El> {
    let command = skill_command(raw)?;
    let key = s
        .entry_ids
        .get(index)
        .cloned()
        .filter(|id| !id.is_empty())
        .unwrap_or_else(|| index.to_string());
    let open = s.actions.skills_open.contains(&key);
    let (name, args) = command
        .find(char::is_whitespace)
        .map(|at| (&command[..at], &command[at + 1..]))
        .unwrap_or((&command, ""));
    let header = row()
        .w_full()
        .gap(8.0)
        .flex_wrap()
        .child(
            row()
                .gap(6.0)
                .center_y()
                .role("button")
                .label(name)
                .expanded(open)
                .help(tr(if open { "i18n.collapse" } else { "i18n.expand" }))
                .focusable(true)
                .focus_ring(2.0, 2.0, k.c.text_accent)
                .hit()
                .on_press(move |s: &mut AppState| {
                    if open {
                        s.actions.skills_open.remove(&key);
                    } else {
                        s.actions.skills_open.insert(key.clone());
                    }
                })
                .child(text(name).font(k.ty.mono).color(k.c.text_accent))
                .child(
                    text(if open { "⌃" } else { "⌄" })
                        .font(rune::TextStyle::new(11.0, 400.0))
                        .color(k.c.text_accent),
                )
                .key(format!("message-skill-{index}")),
        )
        .child(if args.is_empty() {
            col()
        } else {
            text(args)
                .font(k.ty.body)
                .color(k.c.text_base)
                .wrap()
                .grow(1.0)
                .min_w(0.0)
        });
    let mut body = col().w_full().gap(6.0).child(header);
    if open {
        body = body.child(
            crate::chat_links::markdown(s,index,usize::MAX-1,raw,k)
                .style(style)
                .selectable(true)
                .build(k)
                .selection_group(false)
                .key(format!("message-text-{index}"))
                .w_full(),
        );
    }
    Some(body)
}
impl AppState {
    pub fn message_action(&mut self, index: usize, operation: &'static str) {
        if self.actions.busy.is_some()
            || self.quote.busy
            || self.settings.busy
            || self.phase != Phase::Idle
            || self.client.is_none()
            || self.selected.is_empty()
        {
            return;
        }
        let Some(message) = self
            .messages
            .get(index)
            .filter(|message| message["role"] == "user")
        else {
            return;
        };
        let Some(entry) = self
            .entry_ids
            .get(index)
            .filter(|id| !id.is_empty())
            .cloned()
        else {
            return;
        };
        if !["fork", "navigate_tree"].contains(&operation) {
            return;
        }
        let text = content(message, None);
        let images = crate::attachments::image_ids(message)
            .into_iter()
            .filter_map(|id| self.images.sent.get(id).cloned())
            .collect();
        self.actions.request += 1;
        let request = self.actions.request;
        self.actions.busy = Some((index, operation));
        self.notice.clear();
        let revision = self.revision;
        let session = self.selected.clone();
        self.worker(move |client, emitter| {
            let mut command = json!({"type":operation});
            command[if operation == "fork" {
                "entryId"
            } else {
                "targetId"
            }] = entry.into();
            let result = client
                .http(
                    &format!("/api/agent/{}", encode_path(&session)),
                    Some(command),
                )
                .and_then(|value| {
                    if value["success"] != true {
                        return Err("Invalid message action response".into());
                    }
                    if value["data"]["cancelled"] == true {
                        return Ok(Value::Null);
                    }
                    if operation == "fork"
                        && value["data"]["newSessionId"]
                            .as_str()
                            .is_none_or(str::is_empty)
                    {
                        return Err("Invalid fork response".into());
                    }
                    Ok(value["data"].clone())
                });
            emitter.send(Event::MessageAction(Done {
                revision,
                request,
                operation,
                text,
                images,
                result,
            }));
        });
    }
    pub fn message_action_done(&mut self, event: Done) {
        if event.revision != self.revision || event.request != self.actions.request {
            return;
        }
        self.actions.busy = None;
        match event.result {
            Err(error) => self.notice = error,
            Ok(data) => {
                if data.is_null() {
                    return;
                }
                if event.operation == "fork" {
                    if let Some(session) = data["newSessionId"].as_str() {
                        self.select(session.into());
                    }
                } else {
                    let session = self.selected.clone();
                    self.select(session.clone());
                    self.actions.pending = Some((session, event.text, event.images));
                }
            }
        }
    }
    pub fn restore_message_edit(&mut self) {
        let Some((session, text, images)) = self.actions.pending.take() else {
            return;
        };
        if session != self.selected {
            return;
        }
        self.draft = TextEdit::new(text);
        self.images.clear();
        self.images.items = images;
        self.actions.focus = true;
    }
    pub fn message_times_done(&mut self, revision: u64, result: Result<Value, String>) {
        if revision != self.revision {
            return;
        }
        self.actions.times_pending = false;
        match result {
            Ok(value) => {
                let present: std::collections::HashSet<i64> = self
                    .messages
                    .iter()
                    .filter_map(|m| m["timestamp"].as_i64())
                    .collect();
                self.actions
                    .times
                    .retain(|stamp, _| present.contains(stamp));
                self.actions.times_expires = Some(Instant::now() + Duration::from_secs(60));
                if let Some(values) = value.as_array() {
                    for item in values {
                        if let (Some(timestamp), Some(label)) =
                            (item["timestamp"].as_i64(), item["label"].as_str())
                        {
                            self.actions.times.insert(timestamp, label.to_owned());
                        }
                    }
                }
            }
            Err(error) => {
                eprintln!("[message-times] {error}");
                self.actions.times_retry = Some(Instant::now() + Duration::from_secs(5));
            }
        }
    }
    pub fn message_actions_tick(&mut self, tx: &mut Tx) -> bool {
        let mut changed = false;
        if let Some(expiry) = self.actions.times_expires {
            if let Some(delay) = expiry.checked_duration_since(Instant::now()) {
                tx.wake_after(delay);
            } else {
                self.actions.times.clear();
                self.actions.times_expires = None;
                changed = true;
            }
        }
        if !self.actions.times_pending && self.client.is_some() {
            if let Some(delay) = self
                .actions
                .times_retry
                .and_then(|time| time.checked_duration_since(Instant::now()))
            {
                tx.wake_after(delay);
            } else {
                let mut missing: Vec<i64> = self
                    .messages
                    .iter()
                    .filter_map(|m| m["timestamp"].as_i64())
                    .filter(|value| *value != 0 && !self.actions.times.contains_key(value))
                    .collect();
                missing.sort_unstable();
                missing.dedup();
                missing.truncate(1000);
                if !missing.is_empty() {
                    self.actions.times_pending = true;
                    self.actions.times_retry = None;
                    let revision = self.revision;
                    self.worker(move |client, emitter| {
                        emitter.send(Event::MessageTimes(
                            revision,
                            client.call(
                                "native.message-times",
                                json!({"timestamps":missing,"locale":crate::platform::ui_locale()}),
                            ),
                        ))
                    });
                }
            }
        }
        if self.actions.focus {
            self.actions.focus = false;
            tx.focus("composer", false);
            changed = true;
        }
        if let Some((_, deadline)) = &self.actions.copied {
            if let Some(delay) = deadline.checked_duration_since(Instant::now()) {
                tx.wake_after(delay)
            } else {
                self.actions.copied = None;
                changed = true;
            }
        }
        changed
    }
}
fn button(label: &str, glyph: &'static rune::Icon, k: &Kit) -> El {
    row()
        .h(22.0)
        .px(8.0)
        .gap(4.0)
        .center_y()
        .radius(5.0)
        .hover_fill(k.c.hover)
        .role("button")
        .label(tr(label))
        .focusable(true)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .hit()
        .child(rune::icon(glyph, 11.0).color(k.c.text_muted))
        .child(
            text(tr(label))
                .font(rune::TextStyle::new(11.0, 400.0))
                .color(k.c.text_muted),
        )
}
pub fn footer(
    s: &AppState,
    message: &Value,
    index: usize,
    range: Option<&Range<usize>>,
    show_usage: bool,
    k: &Kit,
) -> El {
    let user = message["role"] == "user";
    let assistant = message["role"] == "assistant";
    if !user && !assistant {
        return col();
    }
    let live = assistant && crate::message_metadata::live(s,index);
    if live {
        return col();
    }
    let mut footer = row().w_full().min_h(22.0).gap(8.0).center_y().flex_wrap();
    if user {
        footer = footer.child(row().grow(1.0));
    } else if show_usage {
        if let Some(meta)=s.message_metadata(index){let usage=meta["usage"].as_str().unwrap_or("");let average=meta["average"].as_str();let mut metrics=row().gap(4.0).center_y().flex_wrap();if !usage.is_empty(){metrics=metrics.child(text(usage).font(rune::TextStyle::new(11.0,400.0)).color(k.c.text_faint));}if let Some(average)=average{if !usage.is_empty(){metrics=metrics.child(text("·").font(rune::TextStyle::new(11.0,400.0)).color(k.c.text_faint));}metrics=metrics.child(text(average).key(format!("message-average-{index}")).help(tr(if meta["averageEstimated"]==true{"i18n.estimatedAverageTokenRate"}else{"i18n.averageTokenRate"})).font(rune::TextStyle::new(11.0,400.0)).color(k.c.text_faint));}footer=footer.child(metrics);}
    }
    let value = content(message, range);
    let key = format!(
        "message-copy-{index}-{}",
        range.map(|r| r.start).unwrap_or(0)
    );
    let copied = s.actions.copied.as_ref().is_some_and(|(id, _)| id == &key);
    let active = s.actions.busy.is_some_and(|(message, _)| message == index);
    let mut actions = row()
        .gap(3.0)
        .group_opacity(if active { 1.0 } else { 0.0 }, 1.0);
    if !value.is_empty() {
        let revision = s.revision;
        let token = key.clone();
        actions = actions.child(
            button(
                if copied { "i18n.copied" } else { "i18n.copy" },
                if copied {
                    &crate::icons::CHECK
                } else {
                    &crate::icons::COPY
                },
                k,
            )
            .help(tr("i18n.copyMessage"))
            .on_press_tx(move |_: &mut AppState, tx| {
                let token = token.clone();
                tx.copy_then(value.clone(), move |s: &mut AppState, result, tx| {
                    if s.revision != revision {
                        return;
                    }
                    match result {
                        Ok(()) => {
                            s.actions.copied =
                                Some((token, Instant::now() + Duration::from_millis(1500)));
                            tx.wake_after(Duration::from_millis(1500));
                        }
                        Err(error) => s.notice = error.to_string(),
                    }
                });
            })
            .key(key),
        );
    }
    if user && s.entry_ids.get(index).is_some_and(|id| !id.is_empty()) && !s.selected.is_empty() {
        let busy = s.actions.busy.is_some();
        let available = s.phase == Phase::Idle && !s.quote.busy;
        actions = actions
            .child(
                button("i18n.editFromHere", &crate::icons::EDIT_FROM, k)
                    .help(tr("i18n.editFromHereTitle"))
                    .disabled(busy || !available)
                    .on_press(move |s: &mut AppState| s.message_action(index, "navigate_tree"))
                    .key(format!("message-edit-{index}")),
            )
            .child(
                button("i18n.newSession", &crate::icons::FORK, k)
                    .help(tr("i18n.newSessionTitle"))
                    .disabled(busy || !available)
                    .on_press(move |s: &mut AppState| s.message_action(index, "fork"))
                    .key(format!("message-fork-{index}")),
            );
    }
    footer = footer.child(actions);
    let show_time = user
        || (show_usage
            && !s
                .messages
                .iter()
                .skip(index + 1)
                .take_while(|m| m["role"] != "user")
                .any(|m| m["role"] == "assistant"));
    if show_time
        && let Some(label) = message["timestamp"]
            .as_i64()
            .and_then(|value| s.actions.times.get(&value))
    {
        if !user {
            footer = footer.child(row().grow(1.0));
        }
        footer = footer.child(
            text(label)
                .font(rune::TextStyle::new(10.0, 400.0))
                .color(k.c.text_muted)
                .key(format!("message-time-{index}")),
        );
    }
    footer
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn copy_uses_displayed_text_and_restores_only_exact_skill_envelopes() {
        let message = json!({"role":"assistant","content":[{"type":"thinking","thinking":"private"},{"type":"text","text":"first"},{"type":"text","text":"中文🙂"}]});
        assert_eq!(content(&message, None), "first\n中文🙂");
        assert_eq!(content(&message, Some(&(2..3))), "中文🙂");
        let skill = "<skill name=\"sample\" location=\"C:/skill\">\nReferences are relative to C:/skill.\n\nExample\n</skill>\n\nquestion";
        assert_eq!(
            skill_command(skill).as_deref(),
            Some("/skill:sample question")
        );
        assert!(skill_command("<skill name=\"ordinary\">body</skill>").is_none());
    }
    #[test]
    fn skill_bubbles_keep_command_collapsed_and_expanded_height_bounded() {
        for width in [900.0, 1100.0] {
            let raw = format!(
                "<skill name=\"sample\" location=\"C:/skills\">\nReferences are relative to C:/skills.\n\n{}\n</skill>\n\n请解释中文🙂",
                "完整技能正文。\n\n".repeat(80)
            );
            let mut state = AppState::new();
            state.phase = Phase::Idle;
            state.selected = "fixture".into();
            state.messages = vec![
                json!({"role":"user","content":[{"type":"text","text":raw}],"timestamp":1767225600000i64}),
            ];
            state.entry_ids = vec!["entry".into()];
            state
                .actions
                .times
                .insert(1767225600000, "1月1日 08:00".into());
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
            assert!(runtime.find("message-skill-0").is_some());
            assert!(runtime.find("message-text-0").is_none());
            assert!(runtime.find("message-time-0").is_some());
            let (collapsed, _) = runtime.presented("user-bubble-0").unwrap();
            assert!(collapsed[3] < 100.0, "collapsed {collapsed:?}");
            runtime.update(|s, _| {
                s.actions.skills_open.insert("entry".into());
            });
            for _ in 0..4 {
                runtime.frame(1.0 / 60.0);
            }
            assert!(runtime.find("message-text-0").is_some());
            let (expanded, _) = runtime.presented("user-bubble-0").unwrap();
            assert!(
                expanded[3] <= 300.1 && expanded[3] > collapsed[3],
                "expanded {expanded:?}"
            );
            runtime.update(|s, _| {
                s.actions.skills_open.clear();
            });
            for _ in 0..4 {
                runtime.frame(1.0 / 60.0);
            }
            let (restored, _) = runtime.presented("user-bubble-0").unwrap();
            assert!((restored[3] - collapsed[3]).abs() < 0.1);
        }
    }
    #[test]
    fn stale_timestamp_reply_and_removed_message_cache_are_isolated() {
        let mut state = AppState::new();
        state.revision = 3;
        state.messages = vec![json!({"timestamp":12})];
        state.actions.times_pending = true;
        state.actions.times.insert(11, "old".into());
        state.message_times_done(2, Ok(json!([{ "timestamp":12,"label":"stale"}])));
        assert!(state.actions.times_pending);
        assert!(!state.actions.times.contains_key(&12));
        state.message_times_done(3, Ok(json!([{ "timestamp":12,"label":"now"}])));
        assert!(!state.actions.times_pending);
        assert!(!state.actions.times.contains_key(&11));
        assert_eq!(
            state.actions.times.get(&12).map(String::as_str),
            Some("now")
        );
    }
    #[test]
    fn short_user_bubble_is_not_stretched_by_timestamp_and_hidden_actions() {
        let mut state = AppState::new();
        state.phase = Phase::Idle;
        state.selected = "fixture".into();
        state.messages = vec![json!({"role":"user","content":"Hi","timestamp":12})];
        state.entry_ids = vec!["user".into()];
        state.actions.times.insert(12, "1月1日 08:00".into());
        let mut runtime = rune::Runtime::new(
            state,
            crate::view::view,
            (900.0, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..4 {
            runtime.frame(1.0 / 60.0);
        }
        let (bubble, _) = runtime.presented("user-bubble-0").unwrap();
        assert!(bubble[2] < 150.0, "short bubble {bubble:?}");
        assert!(bubble[3] < 80.0, "short bubble {bubble:?}");
    }
    #[test]
    fn long_user_bubbles_wrap_inside_actual_chat_width_at_both_window_sizes() {
        for width in [900.0,1100.0] {
            let mut state=AppState::new();state.phase=Phase::Idle;state.selected="fixture".into();state.messages=vec![json!({"role":"user","content":"Long user message 中文🙂 repeated text ".repeat(30),"timestamp":12})];state.entry_ids=vec!["user".into()];
            let mut rt=rune::Runtime::new(state,crate::view::view,(width,650.0),rune::Env{system_dark:false,scale:1.0});for _ in 0..12{rt.frame(1.0/60.0);}
            let bubble=rt.presented("user-bubble-0").unwrap().0;let viewport=rt.presented("chat-scroll").unwrap().0;
            assert!(bubble[0]>=viewport[0],"{bubble:?} {viewport:?}");assert!(bubble[0]+bubble[2]<=viewport[0]+viewport[2]-15.9,"{bubble:?} {viewport:?}");assert!(bubble[2]<=(viewport[2]-32.0)*0.85+0.1,"{bubble:?} {viewport:?}");assert!(bubble[3]<=300.1);
        }
    }
    #[test]
    fn stale_or_cancelled_navigation_preserves_current_draft() {
        let mut s = AppState::new();
        s.revision = 8;
        s.actions.request = 3;
        s.actions.busy = Some((0, "fork"));
        s.draft = TextEdit::new("unsent");
        s.message_action_done(Done {
            revision: 7,
            request: 3,
            operation: "fork",
            text: "".into(),
            images: vec![],
            result: Ok(json!({"newSessionId":"stale"})),
        });
        assert!(s.actions.busy.is_some());
        assert_eq!(s.draft.text, "unsent");
        s.message_action_done(Done {
            revision: 8,
            request: 3,
            operation: "navigate_tree",
            text: "old".into(),
            images: vec![],
            result: Ok(Value::Null),
        });
        assert!(s.actions.busy.is_none());
        assert_eq!(s.draft.text, "unsent");
    }
}
