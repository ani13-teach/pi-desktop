use crate::{
    grill_draft::{Draft, Fault},
    state::{AppState, Event},
};
use rune::{TextEdit, Tx};
use serde_json::{Value, json};
use std::{
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

type Scope = (u64, String, String, String);
fn agent_data(value: Value) -> Result<Value, String> {
    if value["success"] == false {
        return Err(value["error"]
            .as_str()
            .unwrap_or("Grill request failed")
            .into());
    }
    Ok(value.get("data").cloned().unwrap_or(value))
}
pub enum Done {
    Prepared(Scope, Result<Value, String>),
    Draft(Scope, u64, Result<Value, String>),
    Response(Scope, Result<Value, String>),
    Task(u64, String, String, Result<Value, String>),
}
#[derive(Default)]
pub struct Grill {
    scope: Option<Scope>,
    pub meta: Option<Value>,
    pub checked: bool,
    preparing: bool,
    pub draft: Option<Draft>,
    pub editor: TextEdit,
    pub collapsed: bool,
    pub editor_height: f32,
    pub editor_drag: f32,
    pub ending: bool,
    pub response_error: bool,
    pub busy: bool,
    pending: Option<Value>,
    pub focus: bool,
    pub composing: Option<Instant>,
    pub task_busy: bool,
    pub task_error: bool,
    task_ticket: String,
    task_scope: Option<(String, String)>,
}
fn expired(request: &Value) -> bool {
    request["expiresAt"].as_u64().is_some_and(|deadline| {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis()
            >= deadline as u128
    })
}
fn bounded_text(previous: &str, next: &str) -> (String, usize) {
    if next.encode_utf16().count() <= 4000 {
        return (next.into(), next.len());
    }
    let prefix = previous
        .chars()
        .zip(next.chars())
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a.len_utf8())
        .sum::<usize>();
    let suffix = previous[prefix..]
        .chars()
        .rev()
        .zip(next[prefix..].chars().rev())
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a.len_utf8())
        .sum::<usize>();
    let kept =
        next[..prefix].encode_utf16().count() + next[next.len() - suffix..].encode_utf16().count();
    let available = 4000usize.saturating_sub(kept);
    let mut used = 0;
    let inserted: String = next[prefix..next.len() - suffix]
        .chars()
        .take_while(|c| {
            used += c.len_utf16();
            used <= available
        })
        .collect();
    let caret = prefix + inserted.len();
    (
        format!(
            "{}{}{}",
            &next[..prefix],
            inserted,
            &next[next.len() - suffix..]
        ),
        caret,
    )
}
fn client_id() -> String {
    let mut bytes = [0u8; 16];
    if getrandom::fill(&mut bytes).is_ok() {
        bytes.iter().map(|byte| format!("{byte:02x}")).collect()
    } else {
        format!(
            "{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        )
    }
}
impl Grill {
    pub fn task_matches(&self, task: &Value) -> bool {
        self.task_scope.as_ref().is_some_and(|(id, revision)| {
            task["sessionId"] == id.as_str() && task["revision"] == revision.as_str()
        })
    }
    pub fn selected(&self) -> Option<&str> {
        self.draft.as_ref()?.value["option"].as_str()
    }
    pub fn has_text(&self) -> bool {
        !crate::composer::js_trim(&self.editor.text).is_empty()
    }
    pub fn length(&self) -> usize {
        self.editor.text.encode_utf16().count()
            + if self
                .meta
                .as_ref()
                .is_some_and(|meta| meta["screen"] == "question")
            {
                self.selected()
                    .map(|value| value.encode_utf16().count())
                    .unwrap_or(0)
            } else {
                0
            }
    }
    pub fn inline(&self) -> bool {
        self.meta
            .as_ref()
            .is_some_and(|meta| meta["interaction"] == "inline-v1")
    }
    pub fn save_fault(&self) -> Option<&Fault> {
        self.draft.as_ref()?.fault.as_ref()
    }
}
impl AppState {
    pub(crate) fn prepare_grill_request(&mut self) {
        let Some(request) = self.dialog.as_ref().filter(|request| {
            request["method"] == "select" && request["grill"]["kind"] == "pi-grill-me"
        }) else {
            self.grill = Grill::default();
            return;
        };
        let scope = (
            self.revision,
            self.selected.clone(),
            request["id"].as_str().unwrap_or("").into(),
            request["grill"].to_string(),
        );
        if self.grill.scope.as_ref() == Some(&scope) {
            return;
        }
        self.grill = Grill {
            scope: Some(scope),
            focus: true,
            ..Default::default()
        };
    }
    pub fn grill_blocked(&self) -> bool {
        self.grill.busy
            || self.dialog.as_ref().is_none_or(expired)
            || self.grill.draft.as_ref().is_none_or(Draft::loading)
    }
    pub fn grill_edit(&mut self) {
        if self.grill_blocked() {
            return;
        }
        let previous = self
            .grill
            .draft
            .as_ref()
            .and_then(|draft| draft.value["text"].as_str())
            .unwrap_or("");
        let (text, caret) = bounded_text(previous, &self.grill.editor.text);
        if text != self.grill.editor.text {
            self.grill.editor.replace_text(text.clone());
            self.grill.editor.set_selection(caret, caret);
        }
        if let Some(draft) = &mut self.grill.draft {
            let mut value = draft.value.clone();
            value["text"] = text.into();
            draft.edit(value, Instant::now());
        }
        self.grill.response_error = false;
    }
    pub fn grill_choose(&mut self, option: Option<String>) {
        if self.grill_blocked() {
            return;
        }
        if option.as_deref().is_some_and(|option| {
            !self.grill.meta.as_ref().is_some_and(|meta| {
                meta["actions"].as_array().is_some_and(|actions| {
                    actions
                        .iter()
                        .any(|action| action["kind"] == "answer" && action["option"] == option)
                })
            })
        }) {
            return;
        }
        if let Some(draft) = &mut self.grill.draft {
            let mut value = draft.value.clone();
            if let Some(option) = option {
                value["option"] = option.into();
            } else {
                value.as_object_mut().unwrap().remove("option");
            }
            draft.edit(value, Instant::now());
        }
        self.grill.response_error = false;
    }
    pub fn grill_retry_draft(&mut self) {
        if self.grill.busy {
            return;
        }
        if let Some(draft) = &mut self.grill.draft {
            if draft.fault == Some(Fault::Conflict) {
                draft.load_remote();
            } else {
                draft.retry();
            }
        }
    }
    pub fn grill_submit(&mut self, action: &str, option: Option<String>) {
        let exiting = action == "pause" || action == "cancel";
        if self.grill.busy
            || self.dialog.as_ref().is_none_or(expired)
            || self.grill.meta.is_none()
            || self.grill.editor.preedit().is_some()
            || self
                .grill
                .composing
                .is_some_and(|when| when.elapsed() < Duration::from_millis(100))
        {
            return;
        }
        if !exiting && self.grill.draft.as_ref().is_none_or(Draft::loading) {
            return;
        }
        self.grill.pending = Some(json!({"action":action,"option":option}));
        self.grill.busy = true;
        self.grill.response_error = false;
        if let Some(draft) = &mut self.grill.draft {
            draft.flush(Instant::now());
        }
    }
    pub fn grill_done(&mut self, done: Done) {
        match done {
            Done::Prepared(scope, result) if self.grill.scope.as_ref() == Some(&scope) => {
                self.grill.preparing = false;
                self.grill.checked = true;
                self.grill.meta = result
                    .ok()
                    .and_then(|value| value.get("grill").filter(|meta| meta.is_object()).cloned());
                if let Some(meta) = &self.grill.meta {
                    self.grill.draft = Some(Draft::new(
                        scope.2,
                        meta["revision"].as_str().unwrap_or("").into(),
                        client_id(),
                    ));
                }
            }
            Done::Draft(scope, token, result) if self.grill.scope.as_ref() == Some(&scope) => {
                if let Some(draft) = &mut self.grill.draft {
                    draft.finish(token, result, Instant::now());
                    let text = draft.value["text"].as_str().unwrap_or("");
                    if self.grill.editor.text != text {
                        self.grill.editor = TextEdit::new(text);
                    }
                }
            }
            Done::Response(scope, result) if self.grill.scope.as_ref() == Some(&scope) => {
                match result {
                    Ok(_) => {
                        if self
                            .dialog
                            .as_ref()
                            .is_some_and(|request| request["id"] == scope.2)
                        {
                            self.dialog = None;
                        }
                    }
                    Err(_) => {
                        self.grill.busy = false;
                        self.grill.pending = None;
                        self.grill.response_error = true;
                    }
                }
            }
            Done::Task(revision, selected, ticket, result)
                if self.revision == revision
                    && self.selected == selected
                    && self.grill.task_ticket == ticket =>
            {
                self.grill.task_busy = false;
                self.grill.task_error = result.is_err();
            }
            _ => {}
        }
    }
    pub fn grill_tick(&mut self, tx: &mut Tx) -> bool {
        if self.grill.scope.is_none() {
            return false;
        }
        if self.dialog.is_none() {
            self.grill.scope = None;
            self.grill.draft = None;
            return false;
        }
        let (Some(client), Some(emitter), Some(scope)) = (
            self.client.clone(),
            self.emitter.clone(),
            self.grill.scope.clone(),
        ) else {
            return false;
        };
        if !self.grill.checked && !self.grill.preparing {
            let request = self.dialog.clone().unwrap();
            self.grill.preparing = true;
            thread::spawn(move || {
                let result = client.call(
                    "native.composer-ui",
                    json!({"operation":"grill-display","request":request}),
                );
                emitter.send(Event::Grill(Done::Prepared(scope, result)));
            });
            return false;
        }
        if self.grill.meta.is_none() {
            return false;
        }
        if self.grill.focus {
            if !self.grill.collapsed {
                tx.scroll_to_instant("grill-scroll", 0.0, 0.0);
            }
            tx.focus(
                if self.grill.collapsed {
                    "grill-expand"
                } else {
                    "grill-card"
                },
                false,
            );
            self.grill.focus = false;
        }
        if self.grill.editor.preedit().is_some() {
            self.grill.composing = Some(Instant::now());
        }
        if self.dialog.as_ref().is_some_and(expired) {
            return false;
        }
        let Some(draft) = &mut self.grill.draft else {
            return false;
        };
        if let Some(work) = draft.poll(Instant::now()) {
            let selected = self.selected.clone();
            thread::spawn(move || {
                let result = client
                    .http(&format!("/api/agent/{selected}"), Some(work.command))
                    .and_then(agent_data);
                emitter.send(Event::Grill(Done::Draft(scope, work.token, result)));
            });
            return false;
        }
        if let Some(due) = draft.next_due() {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
        }
        let Some(action) = self.grill.pending.as_ref() else {
            return false;
        };
        if draft.busy() || draft.loading() {
            return false;
        }
        let exiting = action["action"] == "pause" || action["action"] == "cancel";
        if !draft.ready() && !(exiting && draft.fault.is_some()) {
            if draft.fault.is_some() {
                self.grill.pending = None;
                self.grill.busy = false;
                return true;
            }
            return false;
        }
        let Some(action) = self.grill.pending.take() else {
            return false;
        };
        let clear = if draft.ready() {
            Some(draft.clear_command(draft.stamp.clone()))
        } else {
            None
        };
        let draft_value = draft.value.clone();
        let request = self.dialog.clone().unwrap();
        let selected = self.selected.clone();
        thread::spawn(move || {
            let result = (|| {
                let response=client.call("native.composer-ui",json!({"operation":"grill-response","request":request,"draft":draft_value,"action":action["action"],"option":action["option"]}))?;
                let mut command = response["response"].clone();
                command["type"] = "extension_ui_response".into();
                command["id"] = request["id"].clone();
                let accepted = client
                    .http(&format!("/api/agent/{selected}"), Some(command))
                    .and_then(agent_data)?;
                if accepted["accepted"] != true {
                    return Err("Rejected Grill response".into());
                }
                if response["preserveDraft"] != true {
                    if let Some(clear) = clear {
                        let _ = client.http(&format!("/api/agent/{selected}"), Some(clear));
                    }
                }
                Ok(accepted)
            })();
            emitter.send(Event::Grill(Done::Response(scope, result)));
        });
        false
    }
    pub fn grill_task_action(&mut self, action: &str) {
        let task = self.extension_status.display["grillTask"].clone();
        if self.phase != crate::state::Phase::Idle
            || self.grill.task_busy && self.grill.task_matches(&task)
            || self.dialog.is_some()
            || !matches!(action, "resume" | "cancel")
        {
            return;
        }
        if task["status"] != "paused" {
            return;
        }
        let (Some(client), Some(emitter)) = (self.client.clone(), self.emitter.clone()) else {
            return;
        };
        self.grill.task_busy = true;
        self.grill.task_error = false;
        self.grill.task_scope = Some((
            task["sessionId"].as_str().unwrap_or("").into(),
            task["revision"].as_str().unwrap_or("").into(),
        ));
        self.grill.task_ticket = client_id();
        let revision = self.revision;
        let selected = self.selected.clone();
        let ticket = self.grill.task_ticket.clone();
        let action = action.to_owned();
        thread::spawn(move || {
            let result=client.http_prompt_response(&format!("/api/agent/{selected}"),json!({"type":"grill_task_action","action":action,"taskId":task["sessionId"],"revision":task["revision"]})).and_then(|(status,value)|{if status>=400{return Err("Grill task request failed".into());}let value=agent_data(value)?;if value["accepted"]!=true {Err("Rejected Grill task action".into())}else{Ok(value)}});
            emitter.send(Event::Grill(Done::Task(revision, selected, ticket, result)));
        });
    }
}

#[cfg(test)]
pub(crate) fn test_state(meta: Value) -> AppState {
    let mut s = AppState::new();
    s.phase = crate::state::Phase::Running;
    s.selected = "fixture".into();
    let options = meta["actions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|action| action["option"].clone())
        .collect::<Vec<_>>();
    s.dialog = Some(
        json!({"id":"grill-test","method":"select","title":"Question","options":options,"grill":meta}),
    );
    s.prepare_grill_request();
    let scope = s.grill.scope.clone().unwrap();
    s.grill_done(Done::Prepared(scope, Ok(json!({"grill":meta}))));
    let work = s
        .grill
        .draft
        .as_mut()
        .unwrap()
        .poll(Instant::now())
        .unwrap();
    let scope = s.grill.scope.clone().unwrap();
    s.grill_done(Done::Draft(
        scope,
        work.token,
        Ok(json!({"current":{"text":""},"stamp":null,"conflict":false})),
    ));
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request(id: &str) -> Value {
        json!({"id":id,"method":"select","title":"Question","options":["A","pause"],"grill":{"kind":"pi-grill-me","revision":"v","screen":"question","interaction":"inline-v1","actions":[{"kind":"answer","option":"A"},{"kind":"pause","option":"pause"}]}})
    }
    fn loaded(s: &mut AppState) {
        let scope = s.grill.scope.clone().unwrap();
        s.grill_done(Done::Prepared(
            scope,
            Ok(json!({"grill":s.dialog.as_ref().unwrap()["grill"]})),
        ));
        let work = s
            .grill
            .draft
            .as_mut()
            .unwrap()
            .poll(Instant::now())
            .unwrap();
        let scope = s.grill.scope.clone().unwrap();
        s.grill_done(Done::Draft(
            scope,
            work.token,
            Ok(json!({"current":{"text":""},"stamp":null,"conflict":false})),
        ));
    }
    #[test]
    fn textarea_limit_preserves_existing_suffix_and_counts_surrogate_pairs() {
        let previous = format!("{}TAIL", "x".repeat(3994));
        let next = format!("{}🙂abcTAIL", "x".repeat(3994));
        let (text, caret) = bounded_text(&previous, &next);
        assert_eq!(text, format!("{}🙂TAIL", "x".repeat(3994)));
        assert_eq!(caret, 3998);
        let previous = "x".repeat(4000);
        assert_eq!(
            bounded_text(&previous, &format!("new{previous}")).0,
            previous
        );
    }
    #[test]
    fn task_failures_are_scoped_and_old_reply_cannot_finish_a_new_action() {
        let mut s = AppState::new();
        s.selected = "fixture".into();
        s.grill.task_scope = Some(("task".into(), "v".into()));
        s.grill.task_ticket = "new".into();
        s.grill.task_busy = true;
        assert!(
            s.grill
                .task_matches(&json!({"sessionId":"task","revision":"v"}))
        );
        assert!(
            !s.grill
                .task_matches(&json!({"sessionId":"task","revision":"next"}))
        );
        s.grill_done(Done::Task(
            s.revision,
            s.selected.clone(),
            "old".into(),
            Err("old failure".into()),
        ));
        assert!(s.grill.task_busy && !s.grill.task_error);
        s.grill_done(Done::Task(
            s.revision,
            s.selected.clone(),
            "new".into(),
            Err("new failure".into()),
        ));
        assert!(!s.grill.task_busy && s.grill.task_error);
    }
    #[test]
    fn original_http_wrappers_are_unwrapped_and_failures_are_not_accepted() {
        assert_eq!(
            agent_data(
                json!({"success":true,"data":{"stamp":null,"current":{"text":""},"conflict":false}})
            )
            .unwrap()["current"]["text"],
            ""
        );
        assert_eq!(
            agent_data(json!({"data":{"accepted":false}})).unwrap()["accepted"],
            false
        );
        assert!(agent_data(json!({"success":false,"error":"failed"})).is_err());
    }
    #[test]
    fn selection_and_text_are_saved_without_submitting_and_same_request_preserves_them() {
        let mut s = AppState::new();
        s.dialog = Some(request("one"));
        s.prepare_grill_request();
        loaded(&mut s);
        s.grill_choose(Some("A".into()));
        s.grill.editor = TextEdit::new("note 中文🙂");
        s.grill_edit();
        assert_eq!(s.grill.selected(), Some("A"));
        assert_eq!(s.grill.length(), 10);
        assert!(!s.grill.busy);
        assert!(s.grill.pending.is_none());
        s.prepare_grill_request();
        assert_eq!(s.grill.editor.text, "note 中文🙂");
    }
    #[test]
    fn new_metadata_and_old_async_results_do_not_reuse_other_question_drafts() {
        let mut s = AppState::new();
        s.dialog = Some(request("one"));
        s.prepare_grill_request();
        let old = s.grill.scope.clone().unwrap();
        loaded(&mut s);
        s.grill.editor = TextEdit::new("old");
        s.grill_edit();
        s.dialog = Some(request("two"));
        s.prepare_grill_request();
        s.grill_done(Done::Prepared(old, Ok(json!({"grill":{"revision":"old"}}))));
        assert!(!s.grill.checked);
        assert!(s.grill.meta.is_none());
        assert_eq!(s.grill.editor.text, "");
    }
    #[test]
    fn answer_waits_for_draft_load_and_expired_requests_cannot_submit() {
        let mut s = AppState::new();
        s.dialog = Some(request("one"));
        s.prepare_grill_request();
        s.grill_submit("answer", None);
        assert!(!s.grill.busy);
        loaded(&mut s);
        s.dialog.as_mut().unwrap()["expiresAt"] = 1.into();
        s.grill_submit("cancel", None);
        assert!(!s.grill.busy);
    }
    #[test]
    fn choosing_an_unknown_option_is_ignored_and_ime_blocks_all_responses() {
        let mut s = AppState::new();
        s.dialog = Some(request("one"));
        s.prepare_grill_request();
        loaded(&mut s);
        s.grill_choose(Some("unknown".into()));
        assert_eq!(s.grill.selected(), None);
        s.grill.composing = Some(Instant::now());
        s.grill_submit("cancel", None);
        assert!(!s.grill.busy);
    }
}
