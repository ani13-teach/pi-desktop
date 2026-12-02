use crate::state::{AppState, Event};
use rune::{TextEdit, Tx};
use serde_json::{Value, json};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
#[derive(Default)]
pub struct Family {
    pub open: bool,
    pub query: TextEdit,
    pub value: Value,
    pub error: String,
    signature: Value,
    request: u64,
    pending: Option<u64>,
    due: Option<Instant>,
}
pub struct Done {
    pub revision: u64,
    pub request: u64,
    pub signature: Value,
    pub result: Result<Value, String>,
}
fn signature(s: &AppState) -> Value {
    json!({"sessions":s.sessions_version,"selected":s.selected,"running":s.activity.running.iter().collect::<std::collections::BTreeSet<_>>(),"query":s.family.query.text,"locale":s.preferences.locale,"clock":if s.family.open{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()/3}else{0}})
}
impl AppState {
    pub fn family_selecting(&mut self, id: &str) {
        self.family.pending = None;
        self.family.request += 1;
        self.family.signature = Value::Null;
        if !self.family.value["rows"]
            .as_array()
            .is_some_and(|rows| rows.iter().any(|row| row["id"] == id))
        {
            self.family.open = false;
            self.family.value = Value::Null;
            self.family.query = Default::default();
        }
    }
    pub fn toggle_family(&mut self) {
        self.family.open = !self.family.open;
        self.family.query = Default::default();
        self.inspection.active = None;
        self.branches.open = false;
        self.session_info.open = false;
    }
    pub fn select_family_session(&mut self, id: String) {
        if self.actions.busy.is_some()
            || self.quote.busy
            || self.settings.busy
            || self.maintenance.manual_busy()
        {
            return;
        }
        if id == self.selected {
            return;
        }
        let Some(session) = self.sessions.iter().find(|row| row["id"] == id).cloned() else {
            return;
        };
        if !self.family.value["rows"]
            .as_array()
            .is_some_and(|rows| rows.iter().any(|row| row["id"] == id))
        {
            return;
        }
        let cwd = session["cwd"].as_str().unwrap_or("").to_owned();
        if !cwd.is_empty() {
            let project = session["projectKey"]
                .as_str()
                .or_else(|| session["projectRoot"].as_str())
                .unwrap_or(&cwd)
                .to_owned();
            let root = session["projectRoot"].as_str().unwrap_or(&cwd).to_owned();
            self.apply_project(cwd, root, project);
        }
        self.select(id);
    }
    pub fn family_tick(&mut self, tx: &mut Tx) -> bool {
        if self.client.is_none()
            || self.tray.main.as_ref().is_some_and(|w| !w.is_visible())
            || self
                .preview
                .window
                .as_ref()
                .is_some_and(|w| !crate::platform::window_visible(w))
        {
            return false;
        }
        if self.selected.is_empty() {
            if !self.family.value.is_null() || self.family.open {
                self.family = Default::default();
                return true;
            }
            return false;
        }
        let stamp = signature(self);
        if stamp != self.family.signature {
            self.family.signature = stamp;
            self.family.due = Some(Instant::now() + Duration::from_millis(40));
        }
        let Some(due) = self.family.due else {
            return false;
        };
        if due > Instant::now() {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return false;
        }
        if self.family.pending.is_some() {
            return false;
        }
        self.family.due = None;
        self.family.request += 1;
        let request = self.family.request;
        self.family.pending = Some(request);
        let revision = self.revision;
        let signature = self.family.signature.clone();
        let locale = self.preferences.locale.clone();
        let params = json!({"operation":"agent-family","sessions":self.sessions,"selected":self.selected,"running":self.activity.running.iter().collect::<std::collections::BTreeSet<_>>(),"query":self.family.query.text,"locale":locale});
        self.worker(move |client, e| {
            let result = client.call("native.composer-ui", params).map_err(|error| {
                client
                    .call(
                        "native.composer-ui",
                        json!({"operation":"message","message":error,"locale":locale}),
                    )
                    .ok()
                    .and_then(|v| v["text"].as_str().map(str::to_owned))
                    .unwrap_or_else(|| crate::i18n::translate(&locale, "message.operationFailed"))
            });
            e.send(Event::Family(Done {
                revision,
                request,
                signature,
                result,
            }));
        });
        false
    }
    pub fn family_done(&mut self, done: Done) {
        if done.revision != self.revision || self.family.pending != Some(done.request) {
            return;
        }
        self.family.pending = None;
        if done.signature != self.family.signature {
            return;
        }
        match done.result {
            Ok(value) => {
                self.family.value = value;
                self.family.error.clear();
                if self.family.value["count"].as_u64().unwrap_or(0) == 0 {
                    self.family.open = false;
                }
            }
            Err(error) => {
                self.family.error = error;
                self.family.due = Some(Instant::now() + Duration::from_secs(5));
            }
        }
    }
}
#[cfg(test)]
#[path = "agent_family_tests.rs"]
mod tests;
