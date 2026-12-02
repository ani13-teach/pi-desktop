use crate::{
    attachments::Attachment,
    bridge::{Client, decode},
};
use crate::{
    i18n::t as tr,
    state::{AppState, Event, Phase},
};
use rune::{El, TextEdit, TextStyle, Tx, col, icon, row, text};
use rune_kit::Kit;
use serde_json::{Value, json};
use std::{
    sync::mpsc,
    time::{Duration, Instant},
};
#[derive(Default)]
pub struct Queue {
    context: (u64, String),
    ticket: u64,
    pending: bool,
    due: Option<Instant>,
    pub steering: Vec<String>,
    pub follow_up: Vec<String>,
    pub recalling: bool,
    focus: bool,
    sender: Option<mpsc::Sender<Work>>,
}
pub struct Done {
    context: (u64, String),
    ticket: u64,
    recall: bool,
    result: Result<Value, String>,
}
#[derive(Debug, Clone)]
struct DispatchError {
    message: String,
    rejected: bool,
}
#[derive(Clone)]
pub struct Submitted {
    revision: u64,
    generation: u64,
    session: String,
    message: String,
    images: Vec<Attachment>,
    behavior: &'static str,
    result: Result<(), DispatchError>,
}
type Preparation = Box<dyn FnOnce(std::sync::Arc<Client>, crate::state::Emitter) + Send>;
enum Work {
    Prepare(Preparation),
    Submit(Submitted),
    Recall {
        context: (u64, String),
        ticket: u64,
        id: String,
    },
}
fn dispatch_error(status: u64, value: &Value) -> Result<(), DispatchError> {
    if status < 400 {
        return Ok(());
    }
    Err(DispatchError {
        message: value["error"]
            .as_str()
            .unwrap_or("message.operationFailed")
            .into(),
        rejected: value["code"] == "prompt_rejected" && value["accepted"] == false,
    })
}
fn dispatch(client: &Client, job: &Submitted) -> Result<(), DispatchError> {
    let mut command = json!({"type":"prompt","message":job.message});
    if job.behavior != "initial" {
        command["streamingBehavior"] = job.behavior.into();
    }
    let ambiguous = |message| DispatchError {
        message,
        rejected: false,
    };
    if job.images.is_empty() {
        let (status, value) = client
            .http_prompt_response(&format!("/api/agent/{}", job.session), command)
            .map_err(ambiguous)?;
        dispatch_error(status.into(), &value)
    } else {
        let response=client.call_interactive("native.prompt",json!({"sessionId":job.session,"command":command,"images":job.images.iter().map(|image|json!({"path":image.file.path,"mimeType":image.mime})).collect::<Vec<_>>()})).map_err(ambiguous)?;
        let bytes = decode(&response["bodyBase64"]).map_err(ambiguous)?;
        let value = serde_json::from_slice::<Value>(&bytes)
            .map_err(|error| ambiguous(error.to_string()))?;
        dispatch_error(response["status"].as_u64().unwrap_or(500), &value)
    }
}
fn strings(value: &Value) -> Vec<String> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect()
}
fn restored_text(steering: &[String], follow_up: &[String], current: &str) -> Option<String> {
    let text = steering
        .iter()
        .chain(follow_up)
        .map(String::as_str)
        .collect::<Vec<_>>()
        .join("\n\n");
    if crate::composer::js_trim(&text).is_empty() {
        return None;
    }
    Some(if crate::composer::js_trim(current).is_empty() {
        text
    } else {
        format!("{text}\n\n{current}")
    })
}
impl Submitted {
    pub fn set_session(&mut self, id: String) {
        self.session = id;
    }
    pub fn reject(&mut self, message: String) {
        self.result = Err(DispatchError {
            message,
            rejected: true,
        });
    }
    pub fn dispatch(&mut self, client: &Client) {
        self.result = dispatch(client, self);
    }
}
impl Queue {
    fn empty(&self) -> bool {
        self.steering.is_empty() && self.follow_up.is_empty()
    }
}
impl AppState {
    fn align_queue(&mut self) {
        let context = (self.revision, self.selected.clone());
        if self.queue.context != context {
            let sender = if self.queue.context.0 == context.0 {
                self.queue.sender.take()
            } else {
                None
            };
            self.queue = Queue {
                context,
                sender,
                ticket: self.queue.ticket + 1,
                ..Default::default()
            };
        }
    }
    fn queue_work(&mut self, work: Work) -> Result<(), Work> {
        if self.queue.sender.is_none() {
            let (sender, receiver) = mpsc::channel();
            self.queue.sender = Some(sender);
            self.worker(move |client, emitter| {
                for work in receiver {
                    match work {
                        Work::Prepare(start) => start(client.clone(), emitter.clone()),
                        Work::Submit(mut job) => {
                            job.result = dispatch(&client, &job);
                            emitter.send(Event::QueueSubmitted(job));
                        }
                        Work::Recall {
                            context,
                            ticket,
                            id,
                        } => {
                            let result = client
                                .http(
                                    &format!("/api/agent/{id}"),
                                    Some(json!({"type":"clear_queue"})),
                                )
                                .map(|value| value["data"].clone());
                            emitter.send(Event::Queue(Done {
                                context,
                                ticket,
                                recall: true,
                                result,
                            }));
                        }
                    }
                }
            });
        }
        self.queue
            .sender
            .as_ref()
            .unwrap()
            .send(work)
            .map_err(|error| error.0)
    }
    pub fn reserve_initial(
        &mut self,
        start: impl FnOnce(std::sync::Arc<Client>, crate::state::Emitter) + Send + 'static,
    ) -> bool {
        self.align_queue();
        self.queue_work(Work::Prepare(Box::new(start))).is_ok()
    }
    pub fn begin_initial_submission(
        &mut self,
        message: String,
        images: Vec<Attachment>,
    ) -> Submitted {
        let job = Submitted {
            revision: self.revision,
            generation: self.stream.generation,
            session: self.selected.clone(),
            message,
            images,
            behavior: "initial",
            result: Ok(()),
        };
        let ids = job
            .images
            .iter()
            .map(|image| image.id.clone())
            .collect::<Vec<_>>();
        self.messages.push(json!({"role":"user","content":job.message,"timestamp":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as u64,"nativeImages":ids,"nativePendingEcho":true,"nativeInitial":job.generation}));
        self.images.accepted(&ids);
        self.draft = TextEdit::new("");
        self.draft.focused = true;
        self.composer.dismiss();
        self.stream.submissions += 1;
        job
    }
    pub fn can_queue(&self) -> bool {
        self.phase == Phase::Running
            && !self.commands.busy
            && !crate::chat_shell::running(self)
            && self.client.is_some()
            && self.images.pending == 0
            && (!crate::composer::js_trim(&self.draft.text).is_empty()
                || !self.images.items.is_empty())
    }
    pub fn queue_submit(&mut self, behavior: &'static str) {
        self.align_queue();
        if !matches!(behavior, "steer" | "followUp") || !self.can_queue() {
            return;
        }
        if self.run_builtin() {
            return;
        }
        if self.selected.is_empty() {
            self.notice = "No active session for the queued message".into();
            return;
        }
        let job = Submitted {
            revision: self.revision,
            generation: self.stream.generation,
            session: self.selected.clone(),
            message: crate::composer::js_trim(&self.draft.text).into(),
            images: std::mem::take(&mut self.images.items),
            behavior,
            result: Ok(()),
        };
        self.draft = TextEdit::new("");
        self.draft.focused = true;
        self.composer.dismiss();
        self.stream_activity();
        self.stream.submissions += 1;
        if let Err(Work::Submit(mut job)) = self.queue_work(Work::Submit(job)) {
            job.result = Err(DispatchError {
                message: "message.operationFailed".into(),
                rejected: true,
            });
            self.queue_submitted(job);
        }
    }
    fn return_queue_draft(
        &mut self,
        id: &str,
        steering: &[String],
        follow_up: &[String],
        images: Vec<Attachment>,
    ) {
        self.return_draft_at(id, steering, follow_up, images, id == self.selected);
    }
    fn return_draft_at(
        &mut self,
        id: &str,
        steering: &[String],
        follow_up: &[String],
        mut images: Vec<Attachment>,
        visible: bool,
    ) {
        let draft = if visible {
            &mut self.draft
        } else {
            self.drafts.entry(id.to_owned()).or_default()
        };
        if let Some(text) = restored_text(steering, follow_up, &draft.text) {
            *draft = TextEdit::new(&text);
        }
        let current = if visible {
            &mut self.images.items
        } else {
            self.image_drafts.entry(id.to_owned()).or_default()
        };
        images.append(current);
        *current = images;
    }
    pub fn queue_submitted(&mut self, job: Submitted) {
        if job.behavior == "initial" {
            let current = job.revision == self.revision
                && job.generation == self.stream.generation
                && (job.session == self.selected || self.selected.is_empty());
            if current {
                self.stream.submissions = self.stream.submissions.saturating_sub(1);
            }
            match job.result {
                Ok(()) => {
                    if current {
                        self.startup.promoted = true;
                    }
                    self.refresh();
                }
                Err(error) => {
                    if error.rejected {
                        self.messages.retain(|message| {
                            !(message["nativeInitial"].as_u64() == Some(job.generation)
                                && message["nativePendingEcho"] == true)
                        });
                        let visible = job.session == self.selected
                            && (!job.session.is_empty() || job.revision == self.revision);
                        self.return_draft_at(
                            &job.session,
                            &[job.message],
                            &[],
                            job.images,
                            visible,
                        );
                        self.images.retain_messages(&self.messages);
                        if current {
                            self.notice = error.message;
                            self.phase = Phase::Idle;
                            self.draft.focused = true;
                            self.queue.focus = true;
                        }
                    }
                }
            }
            if current {
                self.stream_settled();
            }
            return;
        }
        if job.revision != self.revision
            || job.generation != self.stream.generation
            || job.session != self.selected
        {
            if job.result.as_ref().is_err_and(|error| error.rejected) {
                self.return_queue_draft(&job.session, &[job.message], &[], job.images);
            }
            return;
        }
        self.stream.submissions = self.stream.submissions.saturating_sub(1);
        if let Err(error) = job.result {
            if error.rejected {
                if let Some(text) = restored_text(&[job.message], &[], &self.draft.text) {
                    self.draft = TextEdit::new(&text);
                    self.draft.focused = true;
                }
                let mut images = job.images;
                images.append(&mut self.images.items);
                self.images.items = images;
                self.queue.focus = true;
            }
            self.notice = error.message;
        }
        self.stream_settled();
    }
    pub fn queue_event(&mut self, value: &Value) {
        let context = (self.revision, self.selected.clone());
        if self.queue.context != context {
            let sender = if self.queue.context.0 == context.0 {
                self.queue.sender.take()
            } else {
                None
            };
            self.queue = Queue {
                context,
                sender,
                ticket: self.queue.ticket + 1,
                ..Default::default()
            };
        }
        // A push supersedes a status read, while a pending recall still owns its returned text.
        if !self.queue.recalling {
            self.queue.ticket += 1;
            self.queue.pending = false;
        }
        self.queue.steering = strings(&value["steering"]);
        self.queue.follow_up = strings(&value["followUp"]);
        self.queue.due = Some(Instant::now() + Duration::from_secs(1));
    }
    pub fn recall_queue(&mut self) {
        self.align_queue();
        if self.queue.recalling
            || self.queue.empty()
            || self.selected.is_empty()
            || self.client.is_none()
        {
            return;
        }
        self.queue.ticket += 1;
        self.queue.recalling = true;
        self.queue.pending = false;
        let ticket = self.queue.ticket;
        let context = (self.revision, self.selected.clone());
        let id = self.selected.clone();
        if self
            .queue_work(Work::Recall {
                context,
                ticket,
                id,
            })
            .is_err()
        {
            self.queue.recalling = false;
            self.notice = "message.recallFailed".into();
        }
    }
    pub fn queue_done(&mut self, done: Done) {
        if done.recall && done.context != (self.revision, self.selected.clone()) {
            if let Ok(value) = done.result {
                self.return_queue_draft(
                    &done.context.1,
                    &strings(&value["steering"]),
                    &strings(&value["followUp"]),
                    Vec::new(),
                );
            }
            return;
        }
        if done.context != (self.revision, self.selected.clone())
            || done.context != self.queue.context
            || done.ticket != self.queue.ticket
        {
            return;
        }
        if done.recall {
            self.queue.recalling = false;
            match done.result {
                Ok(value) => {
                    let steering = strings(&value["steering"]);
                    let follow_up = strings(&value["followUp"]);
                    if let Some(text) = restored_text(&steering, &follow_up, &self.draft.text) {
                        self.draft = TextEdit::new(&text);
                        self.draft.focused = true;
                        self.draft.set_selection(text.len(), text.len());
                        self.queue.focus = true;
                        self.composer.dismiss();
                    }
                    self.queue.steering.clear();
                    self.queue.follow_up.clear();
                }
                Err(_) => self.notice = "message.recallFailed".into(),
            }
        } else {
            self.queue.pending = false;
            if let Ok(value) = done.result {
                self.queue.steering = strings(&value["queuedMessages"]["steering"]);
                self.queue.follow_up = strings(&value["queuedMessages"]["followUp"]);
            }
        }
        self.queue.due = Some(Instant::now() + Duration::from_secs(1));
    }
    pub fn queue_tick(&mut self, tx: &mut Tx) -> bool {
        let context = (self.revision, self.selected.clone());
        if self.queue.context != context {
            let sender = if self.queue.context.0 == context.0 {
                self.queue.sender.take()
            } else {
                None
            };
            self.queue = Queue {
                context,
                sender,
                ticket: self.queue.ticket + 1,
                ..Default::default()
            };
        }
        if self.queue.focus {
            self.queue.focus = false;
            tx.focus("composer", false);
        }
        if self.client.is_none()
            || self.selected.is_empty()
            || self.queue.pending
            || self.queue.recalling
            || (self.phase != Phase::Running && self.queue.empty())
        {
            return false;
        }
        if let Some(due) = self.queue.due {
            if due > Instant::now() {
                tx.wake_after(due.saturating_duration_since(Instant::now()));
                return false;
            }
        }
        self.queue.ticket += 1;
        self.queue.pending = true;
        let ticket = self.queue.ticket;
        let context = self.queue.context.clone();
        let id = self.selected.clone();
        self.worker(move |client, emitter| {
            let result = client
                .http_method_response(
                    "POST",
                    &format!("/api/agent/{id}"),
                    Some(json!({"type":"get_state"})),
                )
                .and_then(|(status, response)| {
                    if status == 409 && response["code"] == "session_dormant" {
                        Ok(json!({"queuedMessages":{"steering":[],"followUp":[]}}))
                    } else if status >= 400 {
                        Err(response["error"]
                            .as_str()
                            .unwrap_or("Queue status unavailable")
                            .to_owned())
                    } else {
                        Ok(response["data"].clone())
                    }
                });
            emitter.send(Event::Queue(Done {
                context,
                ticket,
                recall: false,
                result,
            }));
        });
        false
    }
}
pub fn actions(s: &AppState, k: &Kit) -> El {
    let mut actions = row().gap(6.0).center_y();
    let enabled = s.can_queue();
    for (behavior, label, color, border, glyph, key) in [
        (
            "steer",
            "chat.steer",
            "#b48200",
            "#eab308",
            &crate::icons::STEER,
            "queue-steer",
        ),
        (
            "followUp",
            "chat.followUp",
            "#6366f1",
            "#818cf8",
            &crate::icons::FOLLOW_UP,
            "queue-follow-up",
        ),
    ] {
        let tint = rune::color::hex(border).unwrap();
        let ink = if enabled {
            rune::color::hex(color).unwrap()
        } else {
            k.c.text_faint
        };
        actions = actions.child(
            row()
                .role("button")
                .label(tr(label))
                .focusable(true)
                .center_y()
                .gap(5.0)
                .px(12.0)
                .py(7.0)
                .radius(8.0)
                .border(1.0, tint.alpha(0.35))
                .fill(tint.alpha(if enabled { 0.12 } else { 0.0 }))
                .hover_fill(tint.alpha(if enabled { 0.2 } else { 0.0 }))
                .disabled(!enabled)
                .hit()
                .on_press(move |s: &mut AppState| s.queue_submit(behavior))
                .child(icon(glyph, 12.0).color(ink))
                .child(
                    text(tr(label))
                        .font(TextStyle::new(13.0, 600.0).lh(19.5))
                        .color(ink),
                )
                .key(key),
        );
    }
    actions
}
pub fn stop(_k: &Kit) -> El {
    let tint = rune::color::hex("#ef4444").unwrap();
    row()
        .role("button")
        .label(tr("chat.stopAgent"))
        .focusable(true)
        .px(14.0)
        .py(6.0)
        .gap(5.0)
        .center_y()
        .radius(9.0)
        .border(1.0, tint.alpha(0.35))
        .fill(tint.alpha(0.08))
        .hover_fill(tint.alpha(0.16))
        .hit()
        .on_press(|s: &mut AppState| s.abort())
        .child(icon(&crate::icons::STOP, 10.0).color(tint))
        .child(
            text(tr("chat.stop"))
                .font(TextStyle::new(12.0, 600.0).lh(18.0))
                .color(tint),
        )
        .key("stop")
}
pub fn view(s: &AppState, k: &Kit) -> Option<El> {
    if s.queue.empty() {
        return None;
    }
    let count = s.queue.steering.len() + s.queue.follow_up.len();
    let mut panel = col()
        .w_full()
        .py(5.0)
        .border(1.0, k.c.border_weak)
        .radius(6.0)
        .fill(k.c.layer_01)
        .child(
            row()
                .w_full()
                .pl(10.0)
                .pr(8.0)
                .pt(2.0)
                .pb(4.0)
                .gap(8.0)
                .center_y()
                .child(
                    text(tr("chat.queued").replace("{count}", &count.to_string()))
                        .font(TextStyle::new(10.0, 400.0).mono().lh(15.0))
                        .color(k.c.text_faint),
                )
                .child(
                    row().grow(1.0).justify_end().child(
                        row()
                            .px(12.0)
                            .py(4.0)
                            .gap(6.0)
                            .center_y()
                            .border(1.0, k.c.border_weak)
                            .radius(7.0)
                            .hover_fill(k.c.hover)
                            .role("button")
                            .label(tr("chat.recallTitle"))
                            .disabled(s.queue.recalling)
                            .hit()
                            .on_press(|s: &mut AppState| s.recall_queue())
                            .child(icon(&crate::icons::RECALL, 13.0).color(k.c.text_base))
                            .child(
                                text(tr("chat.recall"))
                                    .font(TextStyle::new(12.0, 400.0).lh(18.0))
                                    .color(k.c.text_base),
                            )
                            .key("queue-recall"),
                    ),
                ),
        );
    for (kind, messages) in [
        ("steer", &s.queue.steering),
        ("follow-up", &s.queue.follow_up),
    ] {
        for message in messages {
            let color = if kind == "steer" {
                k.c.text_accent
            } else {
                k.c.text_faint
            };
            let single_line = message
                .split([' ', '\n', '\r', '\t', '\u{c}'])
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join(" ");
            panel = panel.child(
                row()
                    .w_full()
                    .px(10.0)
                    .py(3.0)
                    .gap(8.0)
                    .center_y()
                    .child(
                        text(kind)
                            .font(TextStyle::new(10.0, 400.0).mono().lh(15.0))
                            .px(7.0)
                            .py(1.0)
                            .border(
                                1.0,
                                if kind == "steer" {
                                    k.c.text_accent.alpha(0.45)
                                } else {
                                    k.c.border_weak
                                },
                            )
                            .radius(999.0)
                            .color(color),
                    )
                    .child(
                        text(single_line)
                            .font(TextStyle::new(12.0, 400.0).lh(18.0))
                            .color(k.c.text_muted)
                            .nowrap()
                            .max_lines(1)
                            .truncate()
                            .min_w(0.0)
                            .grow(1.0),
                    ),
            );
        }
    }
    Some(panel.key("queue-panel"))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn initial_submission_is_visible_and_success_keeps_even_identical_new_draft() {
        let mut s = AppState::new();
        s.phase = Phase::Running;
        s.draft = TextEdit::new("initial");
        let job = s.begin_initial_submission("initial".into(), vec![]);
        assert!(s.draft.text.is_empty());
        assert_eq!(s.messages.len(), 1);
        s.draft = TextEdit::new("initial");
        s.queue_submitted(job);
        assert_eq!(s.draft.text, "initial");
        assert_eq!(s.messages.len(), 1);
        assert_eq!(s.stream.submissions, 0);
    }
    #[test]
    fn initial_rejection_removes_only_placeholder_and_restores_beside_new_draft() {
        let mut s = AppState::new();
        s.phase = Phase::Running;
        s.selected = "owner".into();
        let mut job = s.begin_initial_submission("initial".into(), vec![]);
        s.draft = TextEdit::new("new");
        job.reject("rejected".into());
        s.queue_submitted(job);
        assert!(s.messages.is_empty());
        assert_eq!(s.draft.text, "initial\n\nnew");
        assert!(s.phase == Phase::Idle);
        assert_eq!(s.audio.notifications, 0);
    }
    #[test]
    fn initial_ambiguous_delivery_keeps_message_and_never_restores_or_resends() {
        let mut s = AppState::new();
        s.phase = Phase::Running;
        let mut job = s.begin_initial_submission("initial".into(), vec![]);
        s.draft = TextEdit::new("new");
        job.result = Err(DispatchError {
            message: "unknown".into(),
            rejected: false,
        });
        s.queue_submitted(job);
        assert_eq!(s.messages.len(), 1);
        assert_eq!(s.draft.text, "new");
        assert!(s.phase == Phase::Running);
        assert!(!s.startup.promoted);
        s.agent(json!({"type":"message_end","message":{"role":"user","content":"initial"}}));
        assert!(s.startup.promoted);
        assert_eq!(s.messages.len(), 1);
        assert_eq!(s.draft.text, "new");
    }
    #[test]
    fn initial_late_rejection_returns_to_owner_and_sender_only_survives_same_view_rekey() {
        let mut s = AppState::new();
        s.selected = "owner".into();
        let mut job = s.begin_initial_submission("initial".into(), vec![]);
        s.revision += 1;
        s.stream.generation += 1;
        s.selected = "other".into();
        s.draft = TextEdit::new("other draft");
        s.messages.clear();
        job.reject("rejected".into());
        s.queue_submitted(job);
        assert_eq!(s.draft.text, "other draft");
        assert_eq!(s.drafts["owner"].text, "initial");
        s.align_queue();
        let (tx, _rx) = mpsc::channel();
        s.queue.sender = Some(tx);
        s.selected = "rekey".into();
        s.align_queue();
        assert!(s.queue.sender.is_some());
        s.revision += 1;
        s.align_queue();
        assert!(s.queue.sender.is_none());
    }
    #[test]
    fn preflight_reconnect_keeps_placeholder_until_sdk_user_is_in_snapshot() {
        let mut s = AppState::new();
        let _job = s.begin_initial_submission("initial".into(), vec![]);
        let at = s.messages[0]["timestamp"].as_u64().unwrap();
        s.set_context_messages(
            &json!({"messages":[{"role":"assistant","content":"old"}],"entryIds":["old"]}),
        );
        assert_eq!(s.messages.len(), 2);
        assert_eq!(s.entry_ids, vec!["old", ""]);
        assert!(!s.startup.promoted);
        s.set_context_messages(&json!({"messages":[{"role":"user","content":"SDK expanded initial","timestamp":at}],"entryIds":["actual"]}));
        assert_eq!(s.messages.len(), 1);
        assert_eq!(s.messages[0]["content"], "SDK expanded initial");
        assert!(s.startup.promoted);
    }

    #[test]
    fn delayed_background_rejections_and_recalls_return_to_their_own_drafts() {
        let mut state = AppState::new();
        state.selected = "current".into();
        state.revision = 2;
        state.draft = TextEdit::new("visible");
        state
            .drafts
            .insert("background".into(), TextEdit::new("stored"));
        state.queue_submitted(Submitted {
            revision: 1,
            generation: 0,
            session: "background".into(),
            message: "rejected".into(),
            images: vec![],
            behavior: "steer",
            result: Err(DispatchError {
                message: "busy".into(),
                rejected: true,
            }),
        });
        assert_eq!(state.drafts["background"].text, "rejected\n\nstored");
        assert_eq!(state.draft.text, "visible");
        state.queue_done(Done {
            context: (1, "background".into()),
            ticket: 1,
            recall: true,
            result: Ok(json!({"steering":["steer"],"followUp":["later"]})),
        });
        assert_eq!(
            state.drafts["background"].text,
            "steer\n\nlater\n\nrejected\n\nstored"
        );
        assert_eq!(state.draft.text, "visible");
        state.queue_done(Done {
            context: (1, "current".into()),
            ticket: 1,
            recall: true,
            result: Ok(json!({"steering":["returned"],"followUp":[]})),
        });
        assert_eq!(state.draft.text, "returned\n\nvisible");
    }
    #[test]
    fn queued_rejection_restores_new_draft_but_ambiguous_dispatch_does_not_duplicate() {
        let mut state = AppState::new();
        state.selected = "session".into();
        state.draft = TextEdit::new("new");
        state.stream.submissions = 1;
        state.queue_submitted(Submitted {
            revision: state.revision,
            generation: state.stream.generation,
            session: "session".into(),
            message: "submitted".into(),
            images: vec![],
            behavior: "steer",
            result: Err(DispatchError {
                message: "rejected".into(),
                rejected: true,
            }),
        });
        assert_eq!(state.draft.text, "submitted\n\nnew");
        assert_eq!(state.stream.submissions, 0);
        state.draft = TextEdit::new("keep");
        state.stream.submissions = 1;
        state.queue_submitted(Submitted {
            revision: state.revision,
            generation: state.stream.generation,
            session: "session".into(),
            message: "unknown".into(),
            images: vec![],
            behavior: "followUp",
            result: Err(DispatchError {
                message: "lost".into(),
                rejected: false,
            }),
        });
        assert_eq!(state.draft.text, "keep");
        assert_eq!(state.stream.submissions, 0);
        assert!(
            dispatch_error(
                409,
                &json!({"code":"prompt_rejected","accepted":false,"error":"busy"})
            )
            .unwrap_err()
            .rejected
        );
        assert!(
            !dispatch_error(500, &json!({"error":"unknown"}))
                .unwrap_err()
                .rejected
        );
    }
    #[test]
    fn recall_matches_original_order_and_keeps_new_draft() {
        assert_eq!(
            restored_text(&["steer".into()], &["later".into()], "new"),
            Some("steer\n\nlater\n\nnew".into())
        );
        assert_eq!(
            restored_text(&[], &["queued".into()], " \n"),
            Some("queued".into())
        );
        assert_eq!(restored_text(&[], &[" ".into()], "keep"), None);
        assert_eq!(restored_text(&[], &["\u{feff}".into()], "keep"), None);
        assert_eq!(
            restored_text(&[], &["\u{85}".into()], ""),
            Some("\u{85}".into())
        );
    }
    #[test]
    fn push_supersedes_status_but_does_not_discard_recalled_text() {
        let mut state = AppState::new();
        state.queue.pending = true;
        state.queue.ticket = 3;
        state.queue_event(&json!({"steering":["new"],"followUp":[]}));
        let context = (state.revision, state.selected.clone());
        state.queue_done(Done {
            context: context.clone(),
            ticket: 3,
            recall: false,
            result: Ok(json!({"queuedMessages":{"steering":["old"]}})),
        });
        assert_eq!(state.queue.steering, vec!["new"]);
        state.queue.recalling = true;
        state.queue.ticket = 8;
        state.draft = TextEdit::new("draft");
        state.queue_event(&json!({"steering":[],"followUp":[]}));
        state.queue_done(Done {
            context,
            ticket: 8,
            recall: true,
            result: Ok(json!({"steering":["recalled"],"followUp":[]})),
        });
        assert_eq!(state.draft.text, "recalled\n\ndraft");
        assert!(!state.queue.recalling);
    }
    #[test]
    fn stale_recall_does_not_clear_queue_or_change_input() {
        let mut state = AppState::new();
        state.draft = TextEdit::new("keep");
        state.queue.steering = vec!["queued".into()];
        state.queue.recalling = true;
        state.queue.ticket = 8;
        state.queue_done(Done {
            context: (state.revision, "old".into()),
            ticket: 7,
            recall: true,
            result: Ok(json!({"steering":["old"]})),
        });
        assert_eq!(state.draft.text, "keep");
        assert!(state.queue.recalling);
        assert_eq!(state.queue.steering, vec!["queued"]);
    }
}
