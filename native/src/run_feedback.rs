use crate::{
    i18n::t,
    state::{AppState, Event, Phase},
};
use rune::{El, TextStyle, Tx, col, icon, row, text};
use rune_kit::Kit;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[derive(Default)]
pub struct Feedback {
    context: (u64, String),
    pub compacting: bool,
    pub retry: Value,
    pub result: Value,
    pub error: String,
    reason: String,
    until: Option<Instant>,
    request: u64,
    manual: Option<u64>,
    aborting: bool,
    display_request: u64,
    source: Value,
    retry_due: Option<Instant>,
    pub display: Value,
}
pub enum Done {
    Manual {
        revision: u64,
        session: String,
        request: u64,
        result: Result<Value, String>,
    },
    Abort {
        revision: u64,
        session: String,
        request: u64,
        result: Result<Value, String>,
    },
    Display {
        revision: u64,
        session: String,
        request: u64,
        source: Value,
        result: Result<Value, String>,
    },
}
impl Feedback {
    pub fn start(&mut self) {
        self.compacting = true;
        self.result = Value::Null;
        self.error.clear();
        self.display = Value::Null;
        self.source = Value::Null;
        self.retry_due = None;
        self.until = None;
    }
    pub fn finish(&mut self, result: Value, error: Option<&str>, aborted: bool, reason: &str) {
        self.compacting = false;
        self.aborting = false;
        self.display = Value::Null;
        self.source = Value::Null;
        self.retry_due = None;
        self.until = None;
        self.result = Value::Null;
        if let Some(error) = error {
            self.error = error.into();
        } else if !aborted
            && result["tokensBefore"].is_number()
            && result["estimatedTokensAfter"].is_number()
        {
            self.error.clear();
            self.result = result;
            self.reason = reason.into();
            self.until = Some(Instant::now() + Duration::from_secs(6));
        }
    }
}
impl AppState {
    fn feedback_sync(&mut self) -> bool {
        let context = (self.revision, self.selected.clone());
        if self.feedback.context == context {
            return false;
        }
        let request = self.feedback.request + 1;
        let display_request = self.feedback.display_request + 1;
        self.feedback = Feedback {
            context,
            request,
            display_request,
            ..Default::default()
        };
        true
    }
    pub fn feedback_runtime(&mut self, value: &Value) {
        self.feedback_sync();
        if let Some(compacting) = value["isCompacting"].as_bool() {
            self.feedback.compacting = compacting;
        }
    }
    pub fn feedback_event(&mut self, event: &Value) {
        self.feedback_sync();
        match event["type"].as_str().unwrap_or("") {
            "auto_retry_start" => {
                self.feedback.display = Value::Null;
                self.feedback.source = Value::Null;
                self.feedback.retry_due = None;
                self.feedback.retry = json!({"attempt":event["attempt"],"maxAttempts":event["maxAttempts"],"errorMessage":event["errorMessage"].as_str().unwrap_or("")});
            }
            "auto_retry_end" => self.feedback.retry = Value::Null,
            "auto_compaction_start" | "compaction_start" => self.feedback.start(),
            "auto_compaction_end" | "compaction_end" => self.feedback.finish(
                event["result"].clone(),
                event["errorMessage"].as_str(),
                event["aborted"] == true,
                event["reason"].as_str().unwrap_or("auto"),
            ),
            _ => {}
        }
    }
    pub fn compact_manual(&mut self) {
        self.feedback_sync();
        if self.selected.is_empty()
            || self.phase != Phase::Idle
            || self.commands.busy
            || self.feedback.compacting
            || self.client.is_none()
        {
            return;
        }
        self.feedback.start();
        self.feedback.request += 1;
        let request = self.feedback.request;
        self.feedback.manual = Some(request);
        let session = self.selected.clone();
        let revision = self.revision;
        self.worker(move |client, emitter| {
            let result = client
                .http(
                    &format!("/api/agent/{}", crate::bridge::encode_path(&session)),
                    Some(json!({"type":"compact"})),
                )
                .map(|value| value["data"].clone());
            emitter.send(Event::RunFeedback(Done::Manual {
                revision,
                session,
                request,
                result,
            }));
        });
    }
    pub fn compact_abort(&mut self) {
        if !self.feedback.compacting || self.feedback.aborting || self.selected.is_empty() {
            return;
        }
        self.feedback.aborting = true;
        let request = self.feedback.request;
        let session = self.selected.clone();
        let revision = self.revision;
        self.worker(move |client, emitter| {
            let result = client.http(
                &format!("/api/agent/{}", crate::bridge::encode_path(&session)),
                Some(json!({"type":"abort_compaction"})),
            );
            emitter.send(Event::RunFeedback(Done::Abort {
                revision,
                session,
                request,
                result,
            }));
        });
    }
    pub fn feedback_done(&mut self, done: Done) {
        match done {
            Done::Manual {
                revision,
                session,
                request,
                result,
            } if revision == self.revision
                && session == self.selected
                && self.feedback.manual == Some(request) =>
            {
                self.feedback.manual = None;
                match result {
                    Ok(result) => {
                        let aborted = result["aborted"] == true;
                        self.feedback.finish(result, None, aborted, "manual");
                        if !aborted {
                            self.load_idle_history();
                            self.refresh();
                        }
                    }
                    Err(error) => self
                        .feedback
                        .finish(Value::Null, Some(&error), false, "manual"),
                }
            }
            Done::Abort {
                revision,
                session,
                request,
                result,
            } if revision == self.revision
                && session == self.selected
                && request == self.feedback.request =>
            {
                self.feedback.aborting = false;
                if let Err(error) = result {
                    self.feedback.error = error;
                }
            }
            Done::Display {
                revision,
                session,
                request,
                source,
                result,
            } if revision == self.revision
                && session == self.selected
                && request == self.feedback.display_request
                && source == self.feedback.source =>
            {
                match result {
                    Ok(value) => {
                        self.feedback.retry_due = None;
                        self.feedback.display = value;
                    }
                    Err(_) => {
                        self.feedback.retry_due = Some(Instant::now() + Duration::from_secs(5));
                        self.feedback.source = Value::Null;
                    }
                }
            }
            _ => {}
        }
    }
    pub fn feedback_tick(&mut self, tx: &mut Tx) -> bool {
        let mut changed = self.feedback_sync();
        if let Some(until) = self.feedback.until {
            if until <= Instant::now() {
                self.feedback.result = Value::Null;
                self.feedback.until = None;
                changed = true;
            } else {
                tx.wake_after(until.saturating_duration_since(Instant::now()));
            }
        }
        if let Some(due) = self.feedback.retry_due {
            if due > Instant::now() {
                tx.wake_after(due.saturating_duration_since(Instant::now()));
                return changed;
            }
            self.feedback.retry_due = None;
        }
        let source = json!({"operation":"run-feedback","locale":self.preferences.locale,"result":self.feedback.result,"reason":self.feedback.reason,"retry":self.feedback.retry});
        if source != self.feedback.source && self.client.is_some() {
            self.feedback.source = source.clone();
            self.feedback.display_request += 1;
            let request = self.feedback.display_request;
            let revision = self.revision;
            let session = self.selected.clone();
            self.worker(move |client, emitter| {
                let result = client.call("native.composer-ui", source.clone());
                emitter.send(Event::RunFeedback(Done::Display {
                    revision,
                    session,
                    request,
                    source,
                    result,
                }));
            });
        }
        changed
    }
}
static COMPACT: rune::Icon = rune::Icon {
    name: "CONTEXT_COMPACT",
    view: 24.0,
    body: r#"<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="10" y1="14" x2="3" y2="21"/><line x1="21" y1="3" x2="14" y2="10"/></g>"#,
};
static STOP: rune::Icon = rune::Icon {
    name: "COMPACT_STOP",
    view: 10.0,
    body: r#"<rect x="2" y="2" width="6" height="6" rx="1" fill="currentColor"/>"#,
};
pub fn button(s: &AppState, k: &Kit) -> El {
    let active = s.feedback.compacting;
    let red = rune::color::hex("#ef4444").unwrap();
    row()
        .key("compact-context")
        .h(32.0)
        .px(12.0)
        .gap(5.0)
        .center_y()
        .radius(9.0)
        .fill(if active {
            red.alpha(0.08)
        } else {
            k.c.bg_base.alpha(0.0)
        })
        .hover_fill(if active { red.alpha(0.16) } else { k.c.hover })
        .role("button")
        .label(t(if active {
            "chat.stopCompaction"
        } else {
            "chat.compactContext"
        }))
        .help(t(if active {
            "chat.stopCompaction"
        } else {
            "chat.compactContext"
        }))
        .focusable(true)
        .disabled(s.feedback.aborting || (!active && s.commands.busy))
        .hit()
        .on_press(|s: &mut AppState| {
            if s.feedback.compacting {
                s.compact_abort()
            } else {
                s.compact_manual()
            }
        })
        .child(
            icon(
                if active { &STOP } else { &COMPACT },
                if active { 10.0 } else { 11.0 },
            )
            .color(if active { red } else { k.c.text_muted }),
        )
        .child(
            text(t(if active {
                "chat.compacting"
            } else {
                "chat.compact"
            }))
            .font(TextStyle::new(12.0, 400.0))
            .color(if active { red } else { k.c.text_muted }),
        )
}
static RETRY: rune::Icon = rune::Icon {
    name: "RETRY_FEEDBACK",
    view: 24.0,
    body: r#"<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></g>"#,
};
pub fn banners(s: &AppState, _k: &Kit) -> Option<El> {
    let present = (!s.feedback.retry.is_null() && s.feedback.display["retry"].is_string())
        || (!s.feedback.result.is_null() && s.feedback.display["compactResult"].is_string())
        || !s.feedback.error.is_empty();
    if !present {
        return None;
    }
    let mut rows = col().w_full().gap(8.0);
    let block = |value: String,
                 color: rune::Color,
                 background: rune::Color,
                 border: rune::Color,
                 mono: bool,
                 glyph: Option<&'static rune::Icon>| {
        let spans = if glyph.is_some_and(|v| v.name == RETRY.name) {
            value
                .find(" — ")
                .map(|start| rune::Span::new(start, value.len()).color(color.alpha(0.7)))
                .into_iter()
                .collect::<Vec<_>>()
        } else {
            vec![]
        };
        row()
            .gap(6.0)
            .center_y()
            .w_full()
            .px(10.0)
            .py(if mono { 7.0 } else { 5.0 })
            .radius(6.0)
            .fill(background)
            .border(1.0, border)
            .children(glyph.map(|glyph| icon(glyph, 11.0).color(color)))
            .child(
                text(value)
                    .spans(spans)
                    .font(if mono {
                        TextStyle::new(12.0, 400.0).mono().lh(18.0)
                    } else {
                        TextStyle::new(12.0, 400.0).lh(18.0)
                    })
                    .color(color)
                    .grow(1.0)
                    .min_w(0.0)
                    .wrap(),
            )
    };
    if !s.feedback.retry.is_null() {
        if let Some(value) = s.feedback.display["retry"].as_str() {
            let error = s.feedback.display["retryError"].as_str().unwrap_or("");
            let value = if error.is_empty() {
                value.into()
            } else {
                format!("{value} — {error}")
            };
            let yellow = rune::color::hex("#eab308").unwrap();
            rows = rows.child(
                block(
                    value,
                    rune::color::hex("#b48200").unwrap().alpha(0.9),
                    yellow.alpha(0.08),
                    yellow.alpha(0.25),
                    false,
                    Some(&RETRY),
                )
                .key("retry-banner"),
            );
        }
    }
    if !s.feedback.result.is_null() {
        if let Some(value) = s.feedback.display["compactResult"].as_str() {
            let green = rune::color::hex("#10b981").unwrap();
            rows = rows.child(
                block(
                    value.into(),
                    rune::color::hex("#059669").unwrap().alpha(0.95),
                    green.alpha(0.08),
                    green.alpha(0.24),
                    false,
                    Some(&crate::icons::CHECK),
                )
                .key("compaction-result"),
            );
        }
    }
    if !s.feedback.error.is_empty() {
        let red = rune::color::hex("#ef4444").unwrap();
        rows = rows.child(
            block(
                s.feedback.error.clone(),
                red,
                red.alpha(0.07),
                red.alpha(0.3),
                true,
                None,
            )
            .role("alert")
            .key("compaction-error"),
        );
    }
    Some(rows)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancellation_never_creates_success_and_start_clears_old_feedback() {
        let mut value = Feedback::default();
        value.error = "old".into();
        value.start();
        assert!(value.compacting && value.error.is_empty());
        value.finish(
            json!({"tokensBefore":100,"estimatedTokensAfter":10}),
            None,
            true,
            "manual",
        );
        assert!(value.result.is_null());
        assert!(!value.compacting);
    }
    #[test]
    fn retry_events_clear_and_session_switch_resets_all_feedback() {
        let mut s = AppState::new();
        s.selected = "one".into();
        s.feedback_event(
            &json!({"type":"auto_retry_start","attempt":2,"maxAttempts":3,"errorMessage":"503"}),
        );
        assert_eq!(s.feedback.retry["attempt"], 2);
        s.feedback_event(&json!({"type":"auto_retry_end"}));
        assert!(s.feedback.retry.is_null());
        s.feedback.start();
        s.selected = "two".into();
        assert!(s.feedback_sync());
        assert!(!s.feedback.compacting);
    }
    #[test]
    fn automatic_result_expires_and_restored_busy_resets_on_switch() {
        let mut s = AppState::new();
        s.selected = "one".into();
        s.draft = rune::TextEdit::new("keep 中文");
        s.feedback_runtime(&json!({"isCompacting":true}));
        assert!(s.feedback.compacting);
        s.feedback_event(&json!({"type":"compaction_end","reason":"threshold","result":{"tokensBefore":20000,"estimatedTokensAfter":1000}}));
        assert!(!s.feedback.compacting);
        assert_eq!(s.feedback.reason, "threshold");
        assert!(s.feedback.until.is_some());
        s.feedback.until = Some(Instant::now() - Duration::from_millis(1));
        assert!(s.feedback_tick(&mut Tx::default()));
        assert!(s.feedback.result.is_null());
        s.feedback_event(&json!({"type":"compaction_start","reason":"overflow"}));
        s.selected = "two".into();
        s.feedback_runtime(&json!({"isCompacting":false}));
        assert!(!s.feedback.compacting);
        assert!(s.feedback.result.is_null());
        assert_eq!(s.draft.text, "keep 中文");
    }
    #[test]
    fn failed_display_defers_retry_and_old_display_does_not_restore_cleared_success() {
        let mut s = AppState::new();
        s.selected = "one".into();
        s.feedback_sync();
        let source = json!({"result":"old"});
        s.feedback.source = source.clone();
        s.feedback.display_request = 7;
        s.feedback_done(Done::Display {
            revision: s.revision,
            session: s.selected.clone(),
            request: 7,
            source: source.clone(),
            result: Err("offline".into()),
        });
        assert!(s.feedback.retry_due.is_some_and(|due| due > Instant::now()));
        assert!(s.feedback.source.is_null());
        s.feedback.start();
        assert!(s.feedback.retry_due.is_none());
        s.feedback_done(Done::Display {
            revision: s.revision,
            session: s.selected.clone(),
            request: 7,
            source,
            result: Ok(json!({"compactResult":"old success"})),
        });
        assert!(s.feedback.display.is_null());
        assert!(banners(&s, &crate::theme::build("light", false).kit).is_none());
    }
    #[test]
    fn stale_manual_result_never_reloads_other_session_or_clears_draft() {
        let mut s = AppState::new();
        s.selected = "new".into();
        s.draft = rune::TextEdit::new("keep");
        s.feedback.manual = Some(3);
        s.feedback_done(Done::Manual {
            revision: s.revision,
            session: "old".into(),
            request: 3,
            result: Ok(json!({"tokensBefore":100,"estimatedTokensAfter":10})),
        });
        assert_eq!(s.feedback.manual, Some(3));
        assert_eq!(s.draft.text, "keep");
        assert!(s.feedback.result.is_null());
    }
}
