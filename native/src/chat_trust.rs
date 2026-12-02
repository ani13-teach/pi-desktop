use crate::{
    bridge::encode_path,
    state::{AppState, Event},
};
use rune::Tx;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[derive(Default)]
pub struct Trust {
    pub cwd: String,
    pub value: Value,
    pub open: bool,
    pub busy: bool,
    pub error: String,
    request: u64,
    pending: Option<u64>,
    due: Option<Instant>,
}
pub struct Done {
    pub request: u64,
    pub cwd: String,
    pub mutation: bool,
    pub result: Result<Value, String>,
}
fn cwd(s: &AppState) -> String {
    if s.startup.promoted && !s.selected.is_empty() {
        s.sessions
            .iter()
            .find(|v| v["id"] == s.selected)
            .and_then(|v| v["cwd"].as_str())
            .or_else(|| s.loaded_session_cwd())
            .filter(|v| !v.is_empty())
            .unwrap_or(&s.cwd.text)
            .into()
    } else {
        s.cwd.text.clone()
    }
}
impl Trust {
    pub fn warning(&self) -> bool {
        self.value["requiresTrust"] == true && self.value["trusted"] == false
    }
}
fn load(
    client: &crate::bridge::Client,
    url: &str,
    body: Option<Value>,
    locale: &str,
) -> Result<Value, String> {
    client
        .http(url, body)
        .and_then(|v| {
            if v["requiresTrust"].is_boolean() && v["trusted"].is_boolean() {
                Ok(v)
            } else {
                Err("Invalid project trust status".into())
            }
        })
        .map_err(|error| {
            client
                .call(
                    "native.composer-ui",
                    json!({"operation":"message","message":error,"locale":locale}),
                )
                .ok()
                .and_then(|v| v["text"].as_str().map(str::to_owned))
                .unwrap_or_else(|| crate::i18n::translate(locale, "message.operationFailed"))
        })
}
impl AppState {
    pub fn invalidate_chat_trust(&mut self) {
        self.trust.request += 1;
        self.trust.pending = None;
        self.trust.due = Some(Instant::now());
    }
    pub fn chat_trust_tick(&mut self, tx: &mut Tx) -> bool {
        let cwd = cwd(self);
        if cwd != self.trust.cwd {
            let request = self.trust.request + 1;
            self.trust = Trust {
                cwd: cwd.clone(),
                request,
                due: Some(Instant::now()),
                ..Default::default()
            };
        }
        if self.trust.cwd.is_empty()
            || self.client.is_none()
            || self.trust.pending.is_some()
            || self.trust.busy
        {
            return false;
        }
        let Some(due) = self.trust.due else {
            return false;
        };
        if due > Instant::now() {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return false;
        }
        self.trust.due = None;
        self.trust.request += 1;
        let request = self.trust.request;
        self.trust.pending = Some(request);
        let locale = self.preferences.locale.clone();
        self.worker(move |client, e| {
            let result = load(
                &client,
                &format!("/api/project-trust?cwd={}", encode_path(&cwd)),
                None,
                &locale,
            );
            e.send(Event::ChatTrust(Done {
                request,
                cwd,
                mutation: false,
                result,
            }));
        });
        false
    }
    pub fn open_chat_trust(&mut self) {
        if self.trust.warning() && !self.trust.busy {
            self.trust.error.clear();
            self.trust.open = true;
        }
    }
    pub fn close_chat_trust(&mut self) {
        if !self.trust.busy {
            self.trust.open = false;
        }
    }
    pub fn confirm_chat_trust(&mut self) {
        if !self.trust.open || !self.trust.warning() || self.trust.busy || self.client.is_none() {
            return;
        }
        self.trust.busy = true;
        self.trust.error.clear();
        self.trust.request += 1;
        self.trust.pending = None;
        let request = self.trust.request;
        let cwd = self.trust.cwd.clone();
        let locale = self.preferences.locale.clone();
        self.worker(move |client, e| {
            let result = load(
                &client,
                "/api/project-trust",
                Some(json!({"cwd":cwd})),
                &locale,
            );
            e.send(Event::ChatTrust(Done {
                request,
                cwd,
                mutation: true,
                result,
            }));
        });
    }
    pub fn chat_trust_done(&mut self, done: Done) {
        if done.request != self.trust.request || done.cwd != self.trust.cwd || done.cwd != cwd(self)
        {
            return;
        }
        self.trust.pending = None;
        if done.mutation {
            self.trust.busy = false;
        }
        match done.result {
            Err(error) => {
                self.trust.error = error;
                if !done.mutation {
                    self.trust.due = Some(Instant::now() + Duration::from_secs(5));
                }
            }
            Ok(value) => {
                let trusted = value["trusted"] == true;
                self.trust.value = value;
                self.trust.error.clear();
                if done.mutation && trusted {
                    self.trust.open = false;
                    if self.startup.promoted && !self.selected.is_empty() {
                        self.select(self.selected.clone());
                    } else {
                        self.startup = Default::default();
                        self.inspection = Default::default();
                    }
                    self.reload_models();
                }
            }
        }
    }
}
#[cfg(test)]
#[path = "chat_trust_tests.rs"]
mod tests;
