use crate::{
    bridge::encode_path,
    state::{AppState, Event, Phase},
};
use rune::Tx;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[derive(Default)]
pub struct Branches {
    pub open: bool,
    pub tree: Value,
    pub display: Value,
    pub error: String,
    pub loading: bool,
    version: u64,
    request: u64,
    working: Option<u64>,
    due: Option<Instant>,
    selection: u64,
}
pub enum Done {
    Display {
        revision: u64,
        version: u64,
        request: u64,
        result: Result<Value, String>,
    },
    Context {
        revision: u64,
        request: u64,
        session: String,
        leaf: String,
        result: Result<Value, String>,
    },
}
#[cfg(test)]
#[path = "branches_tests.rs"]
mod tests;
impl AppState {
    pub fn branches_loaded(&mut self, value: &Value) {
        if let Some(tree) = value.get("tree").filter(|v| v.is_array()) {
            if self.branches.tree != *tree {
                self.branches.tree = tree.clone();
                self.branches_changed();
            }
        }
        if value["_nativeBranches"].is_object() {
            self.branches.display = value["_nativeBranches"].clone();
            self.branches.due = None;
            self.branches.error.clear();
        }
        if let Some(error) = value["_nativeBranchError"].as_str() {
            self.branches.error = error.into();
        }
    }
    pub fn branches_changed(&mut self) {
        self.branches.version += 1;
        self.branches.due = Some(Instant::now() + Duration::from_millis(40));
    }
    pub fn toggle_branches(&mut self) {
        self.branches.open = !self.branches.open;
        self.inspection.active = None;
        self.family.open = false;
        self.session_info.open = false;
    }
    pub fn branches_tick(&mut self, tx: &mut Tx) -> bool {
        if self.client.is_none() || self.branches.working.is_some() {
            return false;
        }
        let Some(due) = self.branches.due else {
            return false;
        };
        if due > Instant::now() {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return false;
        }
        self.branches.due = None;
        self.branches.request += 1;
        let request = self.branches.request;
        self.branches.working = Some(request);
        let version = self.branches.version;
        let revision = self.revision;
        let tree = self.branches.tree.as_array().cloned().unwrap_or_default();
        let leaf = self.active_leaf.clone();
        self.worker(move |client, e| {
            let result = client.call(
                "native.composer-ui",
                json!({"operation":"branches","tree":tree,"activeLeaf":leaf}),
            );
            e.send(Event::Branches(Done::Display {
                revision,
                version,
                request,
                result,
            }));
        });
        false
    }
    pub fn select_branch(&mut self, leaf: String) {
        eprintln!(
            "[branches] press leaf={leaf} loading={} action={} quote={} settings={} maintenance={}",
            self.branches.loading,
            self.actions.busy.is_some(),
            self.quote.busy,
            self.settings.busy,
            self.maintenance.manual_busy()
        );
        if self.selected.is_empty()
            || self.phase == Phase::Loading
            || self.branches.loading
            || self.actions.busy.is_some()
            || self.quote.busy
            || self.settings.busy
            || self.maintenance.manual_busy()
        {
            return;
        }
        if !self.branches.display["rows"]
            .as_array()
            .is_some_and(|rows| rows.iter().any(|row| row["id"] == leaf))
        {
            return;
        }
        eprintln!(
            "[branches] select session={} leaf={leaf} revision={}",
            self.selected, self.revision
        );
        self.branches.selection += 1;
        let request = self.branches.selection;
        self.branches.loading = true;
        self.branches.error.clear();
        let revision = self.revision;
        let session = self.selected.clone();
        self.worker(move |client, e| {
            let result = client
                .http(
                    &format!(
                        "/api/sessions/{}/context?leafId={}&tail=50&deferThinking=1&deferMedia=1",
                        encode_path(&session),
                        encode_path(&leaf)
                    ),
                    None,
                )
                .map(|mut value| {
                    let mut images = Vec::new();
                    if let Some(messages) = value["context"]["messages"].as_array_mut() {
                        for message in messages {
                            crate::attachments::prepare_message_images(message, &mut images);
                        }
                    }
                    e.send(Event::Attachment(
                        crate::attachments::AttachmentEvent::History(revision, images),
                    ));
                    value
                });
            e.send(Event::Branches(Done::Context {
                revision,
                request,
                session,
                leaf,
                result,
            }));
        });
    }
    pub fn branches_done(&mut self, done: Done) {
        match done {
            Done::Display {
                revision,
                version,
                request,
                result,
            } => {
                if revision != self.revision || self.branches.working != Some(request) {
                    return;
                }
                self.branches.working = None;
                if revision != self.revision || version != self.branches.version {
                    return;
                }
                match result {
                    Ok(value) => {
                        self.branches.display = value;
                        if self.branches.display["hasBranches"] != true {
                            self.branches.open = false;
                        }
                    }
                    Err(error) => {
                        self.branches.error = error;
                        self.branches.due = Some(Instant::now() + Duration::from_secs(5));
                    }
                }
            }
            Done::Context {
                revision,
                request,
                session,
                leaf,
                result,
            } => {
                if revision != self.revision
                    || session != self.selected
                    || request != self.branches.selection
                {
                    return;
                }
                self.branches.loading = false;
                match result {
                    Err(error) => self.branches.error = error,
                    Ok(value) => {
                        eprintln!(
                            "[branches] loaded leaf={leaf} entries={}",
                            value["context"]["messages"].as_array().map_or(0, Vec::len)
                        );
                        let history_ticket = self.history.ticket + 1;
                        self.history = Default::default();
                        self.minimap = Default::default();
                        self.process_open.clear();
                        self.thoughts = Default::default();
                        self.reset_tool_view(false);
                        self.set_context_messages(&value["context"]);
                        self.active_leaf = Some(leaf.clone());
                        self.history_loaded(&value["context"], false);
                        self.history.ticket = history_ticket;
                        self.has_more = value["context"]["hasMore"] == true;
                        self.images.retain_messages(&self.messages);
                        self.restore_context_choices(&value["context"]);
                        self.branches_changed();
                        self.cancel_search_position();
                        self.worker(move |client, _| {
                            let _ = client.http(
                                &format!("/api/agent/{}", encode_path(&session)),
                                Some(json!({"type":"navigate_tree","targetId":leaf})),
                            );
                        });
                    }
                }
            }
        }
    }
}
