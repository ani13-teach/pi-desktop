use crate::{
    bridge::Client,
    state::{AppState, Event, Phase},
};
use rune::Tx;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[derive(Default)]
pub struct Stream {
    pub generation: u64,
    pub activity: u64,
    pub submissions: usize,
    pub assistant_live:bool,
    working: bool,
    due: Option<Instant>,
}
pub struct Checked {
    generation: u64,
    activity: u64,
    result: Result<Value, String>,
}
pub fn scope(event: Event, generation: u64, activity: u64, idle: bool) -> Option<Event> {
    match event {
        Event::Stream(owner, event) if owner == generation => {
            scope(*event, generation, activity, idle)
        }
        Event::IdleHistory(owner, event) if owner == activity && idle => {
            scope(*event, generation, activity, idle)
        }
        Event::Stream(..) | Event::IdleHistory(..) => None,
        event => Some(event),
    }
}
fn state(client: &Client, id: &str) -> Result<Value, String> {
    let (status, value) = client.http_method_response(
        "POST",
        &format!("/api/agent/{id}"),
        Some(json!({"type":"get_state"})),
    )?;
    if status == 409 && value["code"] == "session_dormant" {
        return Ok(json!({"isPromptRunning":false,"dormant":true}));
    }
    if status >= 400 {
        return Err(value["error"]
            .as_str()
            .unwrap_or("Agent state unavailable")
            .into());
    }
    Ok(value["data"].clone())
}
impl AppState {
    pub fn set_context_messages(&mut self, context: &Value) {
        let pending = self
            .messages
            .iter()
            .filter(|message| {
                message["nativePendingEcho"] == true && message["nativeInitial"].is_u64()
            })
            .cloned()
            .collect::<Vec<_>>();
        self.messages.clear();
        self.entry_ids.clear();
        if let Some(messages) = context["messages"].as_array() {
            for (index, message) in messages.iter().enumerate() {
                if matches!(message["role"].as_str(), Some("system" | "developer")) {
                    continue;
                }
                if message["role"] == "user" || message["role"] == "bashExecution" {
                    self.startup.promoted = true;
                }
                self.messages.push(message.clone());
                if context["entryIds"].is_array() {
                    self.entry_ids
                        .push(context["entryIds"][index].as_str().unwrap_or("").to_owned());
                }
            }
        }
        for message in pending {
            let submitted = message["timestamp"].as_u64().unwrap_or(0);
            let echoed = submitted != 0
                && self.messages.iter().any(|item| {
                    item["role"] == "user"
                        && item["timestamp"].as_u64().is_some_and(|at| at >= submitted)
                });
            if !echoed {
                self.messages.push(message);
                if context["entryIds"].is_array() {
                    self.entry_ids.push(String::new());
                }
            }
        }
    }
    pub fn stream_activity(&mut self) {
        self.stream.activity += 1;
        self.stream.working = false;
        self.stream.due = None;
    }
    pub fn stream_settled(&mut self) {
        self.stream.due = Some(Instant::now() + Duration::from_millis(80));
    }
    pub fn stream_checked(&mut self, checked: Checked) {
        if checked.generation != self.stream.generation || checked.activity != self.stream.activity
        {
            return;
        }
        self.stream.working = false;
        match checked.result {
            Ok(value) => {
                let was_shell=crate::chat_shell::running(self);
                self.feedback_runtime(&value);
                self.shell_runtime(&value);
                let running = value["isPromptRunning"] == true
                    || value["isStreaming"] == true
                    || value["isBashRunning"] == true
                    || value["isCompacting"] == true;
                if running || self.stream.submissions > 0 {
                    self.phase = Phase::Running;
                    self.stream.due = Some(Instant::now() + Duration::from_millis(300));
                    return;
                }
                let was_running = self.phase == Phase::Running;
                for message in &mut self.messages {
                    if message["nativeInitial"].as_u64() == Some(self.stream.generation) {
                        if let Some(object) = message.as_object_mut() {
                            object.remove("nativeInitial");
                        }
                    }
                }
                self.phase = Phase::Idle;
                if was_running && !was_shell {
                    self.notify_sound(self.foreground_sound_allowed());
                }
                self.dialog = None;
                if self.notice.starts_with("正在") {
                    self.notice.clear();
                }
                self.refresh_browser();
                self.refresh();
                if value["sessionFile"].as_str().is_some() || value["dormant"] == true {
                    self.load_idle_history();
                } else {
                    self.messages
                        .retain(|message| message["nativePendingEcho"] != true);
                }
            }
            Err(_) => {
                if self.client.as_ref().is_none_or(|client| !client.is_alive()) {
                    self.phase = Phase::Idle;
                    self.stream.due = None;
                    self.dialog = None;
                } else {
                    self.stream.due = Some(Instant::now() + Duration::from_secs(1));
                }
            }
        }
    }
    pub fn stream_tick(&mut self, tx: &mut Tx) -> bool {
        if self.stream.working || self.selected.is_empty() || self.client.is_none() {
            return false;
        }
        let Some(due) = self.stream.due else {
            return false;
        };
        if due > Instant::now() {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return false;
        }
        self.stream.due = None;
        self.stream.working = true;
        let generation = self.stream.generation;
        let activity = self.stream.activity;
        let id = self.selected.clone();
        self.worker(move |client, emitter| {
            emitter.send(Event::StreamChecked(Checked {
                generation,
                activity,
                result: state(&client, &id),
            }))
        });
        false
    }
}
pub fn watch_initial(
    client: &std::sync::Arc<Client>,
    emitter: &crate::state::Emitter,
    session: &str,
    revision: u64,
    generation: u64,
    stop: &std::sync::Arc<std::sync::atomic::AtomicBool>,
    tail: usize,
    ready: std::sync::mpsc::Sender<Result<(), String>>,
) -> Result<(), String> {
    let failure = ready.clone();
    let result = watch_stream(
        client,
        emitter,
        session,
        revision,
        generation,
        stop,
        tail,
        Some(ready),
        false,
    );
    if let Err(error) = &result {
        let _ = failure.send(Err(error.clone()));
    }
    result
}
pub fn watch_session(
    client: &std::sync::Arc<Client>,
    emitter: &crate::state::Emitter,
    session: &str,
    revision: u64,
    generation: u64,
    stop: &std::sync::Arc<std::sync::atomic::AtomicBool>,
    tail: usize,
) -> Result<(), String> {
    watch_stream(
        client, emitter, session, revision, generation, stop, tail, None, true,
    )
}
fn watch_stream(
    client: &std::sync::Arc<Client>,
    emitter: &crate::state::Emitter,
    session: &str,
    revision: u64,
    generation: u64,
    stop: &std::sync::Arc<std::sync::atomic::AtomicBool>,
    tail: usize,
    mut ready: Option<std::sync::mpsc::Sender<Result<(), String>>>,
    subscribe_only: bool,
) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    let mut prompted = subscribe_only;
    let mut attempt = 0u64;
    loop {
        if stop.load(Ordering::Relaxed) {
            return Ok(());
        }
        let stream = format!("native-{revision}-{generation}-{attempt}-{}", client.pid());
        let result = (|| -> Result<bool, String> {
            let url = if prompted {
                format!("/api/agent/{session}/events?nativeContext=1&nativeTail={tail}")
            } else {
                format!("/api/agent/{session}/events")
            };
            let response = client.call(
                "http.request",
                json!({"method":"GET","url":url,"streamId":stream}),
            )?;
            if response["status"] != 200 {
                return Err("事件连接失败".into());
            }
            let mut decoder = crate::events::EventDecoder::agent();
            loop {
                if stop.load(Ordering::Relaxed) {
                    return Ok(true);
                }
                let chunk = client.call("http.pull", json!({"streamId":stream}))?;
                if stop.load(Ordering::Relaxed) {
                    return Ok(true);
                }
                if chunk["done"] == true {
                    return decoder.finish().map(|_| false);
                }
                let bytes = crate::bridge::decode(&chunk["chunkBase64"])?;
                for mut event in decoder.push(&bytes)? {
                    if event["type"] == "connected" && !prompted {
                        prompted = true;
                        if let Some(ready) = ready.take() {
                            let _ = ready.send(Ok(()));
                        }
                    }
                    let terminal = event["type"] == "dormant" || event["type"] == "startup_error";
                    let mut staged = Vec::new();
                    if event["type"] == "native_context" {
                        if let Some(messages) = event["messages"].as_array_mut() {
                            for message in messages {
                                crate::attachments::prepare_message_images(message, &mut staged);
                            }
                        }
                    } else if event["type"] == "message_end" || event["message"]["role"] != "user" {
                        if let Some(message) = event.get_mut("message") {
                            crate::attachments::prepare_message_images(message, &mut staged);
                        }
                    }
                    if !staged.is_empty() {
                        emitter.send(Event::Attachment(
                            crate::attachments::AttachmentEvent::History(revision, staged),
                        ));
                    }
                    emitter.send(Event::Agent(revision, event));
                    if terminal {
                        return Ok(true);
                    }
                }
            }
        })();
        client.cancel_stream(&stream);
        if stop.load(Ordering::Relaxed) {
            return Ok(());
        }
        match result {
            Ok(true) => return Ok(()),
            Err(error) if !prompted || !client.is_alive() => return Err(error),
            _ => {}
        }
        emitter.send(Event::Agent(
            revision,
            json!({"type":"native_connection_lost"}),
        ));
        attempt += 1;
        let delay = Duration::from_millis((200 * attempt.min(10)).min(2000));
        let deadline = Instant::now() + delay;
        while Instant::now() < deadline {
            if stop.load(Ordering::Relaxed) {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn foreground_audio_follows_real_idle_transition_and_ignores_replayed_settlement() {
        let mut s = AppState::new();
        s.selected = "active".into();
        s.phase = Phase::Running;
        s.stream_checked(Checked {
            generation: s.stream.generation,
            activity: s.stream.activity,
            result: Ok(json!({"isCompacting":true})),
        });
        assert_eq!(s.audio.notifications, 0);
        s.stream_checked(Checked {
            generation: s.stream.generation,
            activity: s.stream.activity,
            result: Ok(json!({})),
        });
        assert_eq!(s.audio.notifications, 1);
        s.stream_checked(Checked {
            generation: s.stream.generation,
            activity: s.stream.activity,
            result: Ok(json!({})),
        });
        assert_eq!(s.audio.notifications, 1);
        s.sessions = vec![json!({"id":"active","relation":{"kind":"subagent"}})];
        s.phase = Phase::Running;
        s.stream_checked(Checked {
            generation: s.stream.generation,
            activity: s.stream.activity,
            result: Ok(json!({})),
        });
        assert_eq!(s.audio.notifications, 1);
    }

    #[test]
    fn late_same_session_stream_and_history_events_are_discarded() {
        assert!(scope(Event::Stream(1, Box::new(Event::Finished(7))), 2, 4, true).is_none());
        assert!(
            scope(
                Event::Stream(
                    2,
                    Box::new(Event::IdleHistory(3, Box::new(Event::Finished(7))))
                ),
                2,
                4,
                true
            )
            .is_none()
        );
        assert!(
            scope(
                Event::IdleHistory(4, Box::new(Event::Finished(7))),
                2,
                4,
                false
            )
            .is_none()
        );
        assert!(matches!(
            scope(
                Event::Stream(
                    2,
                    Box::new(Event::IdleHistory(4, Box::new(Event::Finished(7))))
                ),
                2,
                4,
                true
            ),
            Some(Event::Finished(7))
        ));
    }
    #[test]
    fn internal_context_messages_keep_user_history_ids_aligned() {
        let mut state = AppState::new();
        state.set_context_messages(&json!({"messages":[{"role":"system","content":"internal"},{"role":"user","content":"hello"},{"role":"developer","content":"internal"},{"role":"assistant","content":[]}],"entryIds":["system","user","developer","assistant"]}));
        assert_eq!(state.messages.len(), 2);
        assert_eq!(state.entry_ids, vec!["user", "assistant"]);
    }
    #[test]
    fn unavailable_backend_does_not_leave_a_false_running_indicator() {
        let mut state = AppState::new();
        state.phase = Phase::Running;
        state.stream_checked(Checked {
            generation: 0,
            activity: 0,
            result: Err("backend closed".into()),
        });
        assert!(state.phase == Phase::Idle);
        assert!(state.stream.due.is_none());
    }
    #[test]
    fn stale_settlement_cannot_finish_a_later_prompt() {
        let mut s = AppState::new();
        s.phase = Phase::Running;
        s.stream.generation = 2;
        s.stream.activity = 4;
        s.stream_checked(Checked {
            generation: 2,
            activity: 3,
            result: Ok(json!({"isPromptRunning":false})),
        });
        assert!(s.phase == Phase::Running);
        s.stream_checked(Checked {
            generation: 2,
            activity: 4,
            result: Ok(json!({"isPromptRunning":false,"isStreaming":true})),
        });
        assert!(s.phase == Phase::Running);
        s.stream.submissions = 1;
        s.stream_checked(Checked {
            generation: 2,
            activity: 4,
            result: Ok(json!({"isPromptRunning":false})),
        });
        assert!(s.phase == Phase::Running);
    }
}
