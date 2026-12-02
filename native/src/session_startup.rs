use crate::{bridge::Client, state::AppState};
use serde_json::{Value, json};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
pub type Slot = Arc<Mutex<Option<Result<Value, String>>>>;
#[derive(Default)]
pub struct Startup {
    context: (u64, String),
    slot: Slot,
    pub promoted: bool,
    pub model_override: Option<Value>,
    pub thinking_override: Option<String>,
    pub choice_revision: u64,
    ready_id: String,
}
impl Startup {
    pub fn pending_or_ready(&self) -> bool {
        self.slot
            .try_lock()
            .map(|slot| slot.is_some())
            .unwrap_or(true)
    }
    fn slot(&mut self, revision: u64, cwd: &str) -> Slot {
        let failed = self
            .slot
            .try_lock()
            .ok()
            .is_some_and(|cached| matches!(cached.as_ref(), Some(Err(_))));
        if self.context != (revision, cwd.into()) {
            self.model_override = None;
            self.thinking_override = None;
            self.choice_revision += 1;
            self.ready_id.clear();
        }
        if self.context != (revision, cwd.into()) || failed {
            self.context = (revision, cwd.into());
            self.slot = Arc::default();
        }
        self.slot.clone()
    }
}
fn accepted(value: Value) -> Result<Value, String> {
    if value["sessionId"].as_str().is_none_or(str::is_empty) {
        return Err("Unable to create a session".into());
    }
    Ok(value)
}
fn resolve(
    slot: &Slot,
    probe: impl FnOnce(&Value) -> Result<bool, String>,
    create: impl FnOnce() -> Result<Value, String>,
) -> Result<Value, String> {
    // Only workers hold this lock during readiness checks; UI access uses try_lock.
    let mut cached = slot.lock().map_err(|error| error.to_string())?;
    if let Some(value) = cached.as_ref() {
        match value {
            Ok(value) if probe(value)? => return Ok(value.clone()),
            Err(error) => return Err(error.clone()),
            _ => {}
        }
    }
    let result = create().and_then(accepted);
    *cached = Some(result.clone());
    result
}
fn remaining(deadline: Instant) -> Result<Duration, String> {
    let duration = deadline.saturating_duration_since(Instant::now());
    if duration.is_zero() {
        Err("Agent session did not become ready".into())
    } else {
        Ok(duration)
    }
}
fn requested_choices(body: &Value) -> Value {
    json!({"model":body.get("modelId").map(|id|json!({"provider":body["provider"],"modelId":id})),"thinking":body.get("thinkingLevel"),"tools":body.get("toolNames")})
}
fn apply_choices(
    slot: &Slot,
    revision: u64,
    choices: Value,
    deadline: Instant,
    mut read: impl FnMut(&str) -> Result<Value, String>,
    mut write: impl FnMut(&str, Value) -> Result<Value, String>,
) -> Result<String, String> {
    let mut guard = slot.lock().map_err(|error| error.to_string())?;
    remaining(deadline)?;
    let current = guard
        .as_mut()
        .and_then(|value| value.as_mut().ok())
        .ok_or("Unable to create a session")?;
    let mut id = current["sessionId"]
        .as_str()
        .filter(|id| !id.is_empty())
        .ok_or("Unable to create a session")?
        .to_owned();
    if revision > current["_nativeChoiceRevision"].as_u64().unwrap_or(0) {
        let model_changed = current["_nativeChoices"]["model"] != choices["model"];
        let thinking_changed = current["_nativeChoices"]["thinking"] != choices["thinking"];
        let tools_changed =
            current["_nativeChoices"]["tools"] != choices["tools"] && !choices["tools"].is_null();
        let model = &choices["model"];
        let thinking = choices["thinking"].as_str();
        if (model_changed && !model.is_null())
            || (thinking_changed && thinking.is_some())
            || tools_changed
        {
            if tools_changed {
                let result = write(
                    &id,
                    json!({"type":"set_tools","toolNames":choices["tools"]}),
                )?;
                if let Some(active) = result["data"]["sessionId"]
                    .as_str()
                    .filter(|id| !id.is_empty())
                {
                    id = active.into();
                    current["sessionId"] = id.clone().into();
                }
            }
            let mut state = read(&id)?;
            if model_changed
                && !model.is_null()
                && (state["model"]["provider"] != model["provider"]
                    || state["model"]["id"] != model["modelId"])
            {
                write(
                    &id,
                    json!({"type":"set_model","provider":model["provider"],"modelId":model["modelId"],"modelIdentityVersion":1}),
                )?;
                state = read(&id)?;
            }
            if let Some(level) = thinking {
                if thinking_changed && state["thinkingLevel"] != level {
                    write(&id, json!({"type":"set_thinking_level","level":level}))?;
                }
            }
            state = read(&id)?;
            current["model"] =
                json!({"provider":state["model"]["provider"],"modelId":state["model"]["id"]});
            current["thinkingLevel"] = state["thinkingLevel"].clone();
        }
        current["_nativeChoices"] = choices;
        current["_nativeChoiceRevision"] = revision.into();
    }
    Ok(id)
}
pub fn ensure(client: &Client, slot: &Slot, mut body: Value) -> Result<String, String> {
    let revision = body
        .as_object_mut()
        .and_then(|object| object.remove("_nativeChoiceRevision"))
        .and_then(|value| value.as_u64())
        .unwrap_or(0);
    let choices = requested_choices(&body);
    let deadline = Instant::now() + Duration::from_secs(60);
    resolve(
        slot,
        |value| {
            let id = value["sessionId"]
                .as_str()
                .ok_or("Unable to create a session")?;
            let probe = client.http_method_timeout(
                "GET",
                &format!("/api/agent/{id}"),
                None,
                remaining(deadline)?,
            )?;
            Ok(probe["runtimeActive"]
                .as_bool()
                .or_else(|| probe["running"].as_bool())
                .unwrap_or(false))
        },
        || {
            let mut value = client.http_method_timeout(
                "POST",
                "/api/agent/new",
                Some(body),
                remaining(deadline)?,
            )?;
            value["_nativeChoiceRevision"] = revision.into();
            value["_nativeChoices"] = choices.clone();
            Ok(value)
        },
    )?;
    apply_choices(
        slot,
        revision,
        choices,
        deadline,
        |id| {
            Ok(client.http_method_timeout(
                "POST",
                &format!("/api/agent/{id}"),
                Some(json!({"type":"get_state"})),
                remaining(deadline)?,
            )?["data"]
                .clone())
        },
        |id, command| {
            client.http_method_timeout(
                "POST",
                &format!("/api/agent/{id}"),
                Some(command),
                remaining(deadline)?,
            )
        },
    )
}
impl AppState {
    pub fn choose_thinking(&mut self, level: &str) {
        if self.phase != crate::state::Phase::Idle
            || self.commands.busy
            || !crate::thinking::options(self).contains(&level)
        {
            return;
        }
        self.thinking = level.into();
        self.thinking_open = false;
        if !self.startup.promoted {
            let _ = self.startup_request();
            self.startup.thinking_override = (level != "auto").then(|| level.into());
            self.startup.choice_revision += 1;
            self.startup_ready();
            return;
        }
        if level == "auto" || self.selected.is_empty() {
            return;
        }
        let id = self.selected.clone();
        let level = level.to_owned();
        let revision = self.revision;
        self.worker(move |client, emitter| {
            let result = client.http(
                &format!("/api/agent/{id}"),
                Some(json!({"type":"set_thinking_level","level":level})),
            );
            emitter.send(crate::state::Event::ThinkingChanged(
                revision, level, result,
            ));
        });
    }
    pub fn startup_ready(&mut self) {
        if self.startup.promoted {
            return;
        }
        let ready = self.startup.slot.try_lock().ok().and_then(|value| {
            value
                .as_ref()
                .and_then(|value| value.as_ref().ok())
                .cloned()
        });
        if let Some(value) = ready {
            if value["_nativeChoiceRevision"].as_u64().unwrap_or(0) < self.startup.choice_revision {
                let (slot, body) = self.startup_request();
                let revision = self.revision;
                let choice = self.startup.choice_revision;
                self.worker(move |client, emitter| {
                    let result = ensure(&client, &slot, body);
                    emitter.send(crate::state::Event::StartupUpdated(
                        revision, choice, result,
                    ));
                });
                return;
            }
            let id = value["sessionId"].as_str().unwrap_or("");
            if value["_nativeChoiceRevision"].as_u64().unwrap_or(0) >= self.startup.choice_revision
            {
                self.tools.switching = false;
                if !id.is_empty() && id != self.selected {
                    self.selected = id.into();
                    self.slash = Default::default();
                }
            }
            if id == self.selected
                && self.startup.ready_id != id
                && value["_nativeChoiceRevision"].as_u64().unwrap_or(0)
                    >= self.startup.choice_revision
            {
                self.startup.ready_id = id.into();
                self.restore_context_choices(&value);
            }
        }
    }
    pub fn startup_request(&mut self) -> (Slot, Value) {
        let slot = self.startup.slot(self.revision, &self.cwd.text);
        let mut body = json!({"type":"ensure_session","cwd":self.cwd.text,"_nativeChoiceRevision":self.startup.choice_revision,"toolNames":crate::tool_presets::names(&self.tools.current)});
        if let Some(model) = &self.startup.model_override {
            body["provider"] = model["provider"].clone();
            body["modelId"] = model["modelId"].clone();
            body["modelIdentityVersion"] = 1.into();
        }
        if let Some(level) = &self.startup.thinking_override {
            body["thinkingLevel"] = level.clone().into();
        }
        (slot, body)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn newer_choices_apply_once_and_old_or_unrelated_choices_do_not_undo_sdk_changes() {
        let slot: Slot = Arc::default();
        *slot.lock().unwrap() = Some(Ok(
            json!({"sessionId":"session","_nativeChoiceRevision":1,"_nativeChoices":{"model":null,"thinking":null}}),
        ));
        let sdk = std::cell::RefCell::new(
            json!({"model":{"provider":"p","id":"a"},"thinkingLevel":"high"}),
        );
        let calls = std::cell::RefCell::new(Vec::new());
        let deadline = Instant::now() + Duration::from_secs(5);
        let choices = json!({"model":{"provider":"p","modelId":"b"},"thinking":"low"});
        apply_choices(
            &slot,
            3,
            choices.clone(),
            deadline,
            |_| Ok(sdk.borrow().clone()),
            |id, command| {
                assert_eq!(id, "session");
                calls
                    .borrow_mut()
                    .push(command["type"].as_str().unwrap().to_owned());
                let mut value = sdk.borrow_mut();
                if command["type"] == "set_model" {
                    value["model"] =
                        json!({"provider":command["provider"],"id":command["modelId"]});
                    value["thinkingLevel"] = "high".into();
                } else {
                    value["thinkingLevel"] = command["level"].clone();
                }
                Ok(Value::Null)
            },
        )
        .unwrap();
        assert_eq!(*calls.borrow(), vec!["set_model", "set_thinking_level"]);
        assert_eq!(sdk.borrow()["thinkingLevel"], "low");
        apply_choices(
            &slot,
            2,
            json!({"model":{"provider":"p","modelId":"a"},"thinking":"high"}),
            deadline,
            |_| panic!("old choice must not read"),
            |_, _| panic!("old choice must not write"),
        )
        .unwrap();
        sdk.borrow_mut()["model"]["id"] = "extension-choice".into();
        apply_choices(
            &slot,
            4,
            json!({"model":choices["model"],"thinking":null}),
            deadline,
            |_| panic!("clearing thinking does not rewrite an unchanged model"),
            |_, _| panic!("auto does not write SDK preferences"),
        )
        .unwrap();
        assert_eq!(sdk.borrow()["model"]["id"], "extension-choice");
    }
    #[test]
    fn tool_changes_adopt_recreated_inspection_id_and_do_not_repeat_unchanged_choices() {
        let slot: Slot = Arc::default();
        *slot.lock().unwrap() = Some(Ok(
            json!({"sessionId":"old","_nativeChoiceRevision":1,"_nativeChoices":{"model":null,"thinking":null,"tools":["read"]}}),
        ));
        let choices = json!({"model":null,"thinking":null,"tools":[]});
        let deadline = Instant::now() + Duration::from_secs(1);
        let id = apply_choices(
            &slot,
            2,
            choices.clone(),
            deadline,
            |id| {
                assert_eq!(id, "new");
                Ok(json!({"model":{"provider":"p","id":"m"},"thinkingLevel":"high"}))
            },
            |id, command| {
                assert_eq!(id, "old");
                assert_eq!(command["toolNames"], json!([]));
                Ok(json!({"data":{"sessionId":"new","recreated":true}}))
            },
        )
        .unwrap();
        assert_eq!(id, "new");
        assert_eq!(
            slot.lock().unwrap().as_ref().unwrap().as_ref().unwrap()["sessionId"],
            "new"
        );
        apply_choices(
            &slot,
            3,
            choices,
            deadline,
            |_| panic!("unchanged tools do not read"),
            |_, _| panic!("unchanged tools do not write"),
        )
        .unwrap();
    }
    #[test]
    fn creation_response_is_respected_without_reapplying_initial_overrides() {
        let slot: Slot = Arc::default();
        *slot.lock().unwrap() = Some(Ok(
            json!({"sessionId":"session","_nativeChoiceRevision":3,"model":{"modelId":"extension-choice"}}),
        ));
        apply_choices(
            &slot,
            3,
            json!({"model":{"provider":"p","modelId":"a"},"thinking":"high"}),
            Instant::now() + Duration::from_secs(1),
            |_| panic!("ready creation already applied its overrides"),
            |_, _| panic!("initial overrides must not be reapplied"),
        )
        .unwrap();
        assert_eq!(
            slot.lock().unwrap().as_ref().unwrap().as_ref().unwrap()["model"]["modelId"],
            "extension-choice"
        );
    }
    #[test]
    fn concurrent_inspection_and_submission_share_one_initialization() {
        let mut state = Startup::default();
        let a = state.slot(1, "project");
        let b = state.slot(1, "project");
        assert!(Arc::ptr_eq(&a, &b));
        let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        std::thread::scope(|scope| {
            for slot in [a, b] {
                let calls = calls.clone();
                scope.spawn(move || {
                    let value = resolve(
                        &slot,
                        |_| Ok(true),
                        || {
                            calls.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            std::thread::sleep(Duration::from_millis(20));
                            Ok(json!({"sessionId":"same"}))
                        },
                    )
                    .unwrap();
                    assert_eq!(value["sessionId"], "same");
                });
            }
        });
        assert_eq!(calls.load(std::sync::atomic::Ordering::Relaxed), 1);
    }
    #[test]
    fn dormant_inspection_is_recreated_once_and_probe_failures_preserve_the_cached_id() {
        let slot: Slot = Arc::default();
        resolve(&slot, |_| Ok(false), || Ok(json!({"sessionId":"old"}))).unwrap();
        assert!(
            resolve(
                &slot,
                |_| Err("retry probe".into()),
                || panic!("probe errors must not create sessions")
            )
            .is_err()
        );
        assert_eq!(
            slot.lock().unwrap().as_ref().unwrap().as_ref().unwrap()["sessionId"],
            "old"
        );
        assert_eq!(
            resolve(&slot, |_| Ok(false), || Ok(json!({"sessionId":"new"}))).unwrap()["sessionId"],
            "new"
        );
        assert_eq!(
            resolve(
                &slot,
                |_| Ok(true),
                || panic!("live inspection must be reused")
            )
            .unwrap()["sessionId"],
            "new"
        );
    }
    #[test]
    fn ui_slot_lookup_does_not_wait_for_an_inflight_startup() {
        let mut state = Startup::default();
        let slot = state.slot(1, "project");
        let guard = slot.lock().unwrap();
        assert!(Arc::ptr_eq(&slot, &state.slot(1, "project")));
        drop(guard);
    }
    #[test]
    fn malformed_session_results_are_retryable_errors() {
        assert!(accepted(json!({})).is_err());
        assert!(accepted(json!({"sessionId":""})).is_err());
        assert_eq!(
            accepted(json!({"sessionId":"ok","unknown":1})).unwrap()["unknown"],
            1
        );
        assert!(remaining(Instant::now()).is_err());
    }
    #[test]
    fn failed_initialization_and_changed_context_can_retry() {
        let mut state = Startup::default();
        let first = state.slot(1, "a");
        *first.lock().unwrap() = Some(Err("retry".into()));
        let retry = state.slot(1, "a");
        assert!(!Arc::ptr_eq(&first, &retry));
        *retry.lock().unwrap() = Some(Ok(json!({"sessionId":"ready"})));
        assert!(!Arc::ptr_eq(&retry, &state.slot(2, "a")));
        assert!(!Arc::ptr_eq(&retry, &state.slot(1, "b")));
    }
}
