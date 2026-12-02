use crate::{
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, Tx, col, icon};
use rune_kit::Kit;
use serde_json::Value;
use std::{
    collections::HashSet,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Activity {
    pub running: HashSet<String>,
    pub unread: HashSet<String>,
    suppressed: HashSet<String>,
    version: Option<u64>,
    pending: bool,
    due: Option<Instant>,
    catalog_at: Option<Instant>,
    save_revision: u64,
    dirty: bool,
    saving: bool,
    save_due: Option<Instant>,
    written: Arc<Mutex<u64>>,
    pub completed: u64,
}
pub enum Changed {
    Snapshot(Result<Value, String>),
    Saved(u64, Result<(), String>),
}
pub fn ids(value: &Value) -> HashSet<String> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|id| !id.is_empty())
        .map(str::to_owned)
        .collect()
}
fn serialized(values: &HashSet<String>) -> Value {
    let mut values = values.iter().cloned().collect::<Vec<_>>();
    values.sort();
    values.into()
}
impl Activity {
    fn unread_changed(&mut self) {
        self.save_revision += 1;
        self.dirty = true;
        self.save_due = Some(Instant::now() + Duration::from_millis(250));
    }
    pub fn mark_read(&mut self, id: &str) {
        if self.unread.remove(id) {
            self.unread_changed();
        }
    }
    fn observe(&mut self, value: &Value, selected: &str, sessions: &[Value]) -> bool {
        let running = ids(&value["runningSessionIds"]);
        let subagents = sessions
            .iter()
            .filter(|session| session["relation"]["kind"] == "subagent")
            .filter_map(|session| session["id"].as_str())
            .collect::<HashSet<_>>();
        let completed = self
            .running
            .difference(&running)
            .filter(|id| id.as_str() != selected)
            .cloned()
            .collect::<Vec<_>>();
        let notifications = completed
            .iter()
            .filter(|id| !self.suppressed.contains(id.as_str()) && !subagents.contains(id.as_str()))
            .cloned()
            .collect::<Vec<_>>();
        let mut unread = self.unread.clone();
        for id in &running {
            unread.remove(id);
        }
        unread.extend(notifications.iter().cloned());
        unread.remove(selected);
        if unread != self.unread {
            self.unread = unread;
            self.unread_changed();
        }
        if !notifications.is_empty() {
            self.completed += 1;
        }
        let unlisted = running
            .difference(&self.running)
            .any(|id| !sessions.iter().any(|session| session["id"] == *id));
        let version = value["sessionListVersion"].as_u64();
        let refresh = !completed.is_empty()
            || unlisted
            || version != self.version
            || self
                .catalog_at
                .is_none_or(|last| last.elapsed() >= Duration::from_secs(15));
        if refresh {
            self.catalog_at = Some(Instant::now());
        }
        self.version = version;
        let suppressed = ids(&value["completionNotificationSuppressedSessionIds"]);
        self.suppressed = running
            .iter()
            .filter(|id| suppressed.contains(*id) || subagents.contains(id.as_str()))
            .cloned()
            .collect();
        self.running = running;
        refresh
    }
}
fn write_unread(
    path: &std::path::Path,
    written: &Mutex<u64>,
    revision: u64,
    value: &Value,
) -> Result<(), String> {
    let mut saved = written.lock().map_err(|error| error.to_string())?;
    if revision > *saved {
        crate::preferences::save_unread_sessions(path, value)?;
        *saved = revision;
    }
    Ok(())
}
impl AppState {
    pub fn activity_changed(&mut self, changed: Changed) {
        match changed {
            Changed::Snapshot(result) => {
                self.activity.pending = false;
                self.activity.due = Some(Instant::now() + Duration::from_millis(2500));
                if result.is_err() && self.client.as_ref().is_none_or(|client| !client.is_alive()) {
                    self.activity.running.clear();
                    self.activity.suppressed.clear();
                }
                if let Ok(value) = result {
                    let completed = self.activity.completed;
                    if self
                        .activity
                        .observe(&value, &self.selected, &self.sessions)
                    {
                        self.refresh();
                    }
                    if self.activity.completed != completed {
                        self.notify_sound(true);
                    }
                }
            }
            Changed::Saved(revision, result) => {
                self.activity.saving = false;
                if revision == self.activity.save_revision && result.is_ok() {
                    self.activity.dirty = false;
                }
                if self.activity.dirty {
                    self.activity.save_due = Some(
                        Instant::now()
                            + if result.is_err() {
                                Duration::from_secs(5)
                            } else {
                                Duration::ZERO
                            },
                    );
                }
            }
        }
    }
    pub fn flush_unread_sessions(&mut self) {
        if !self.activity.dirty {
            return;
        }
        let Some(path) = self.preferences_path.as_ref() else {
            return;
        };
        if write_unread(
            path,
            &self.activity.written,
            self.activity.save_revision,
            &serialized(&self.activity.unread),
        )
        .is_ok()
        {
            self.activity.dirty = false;
        }
    }
    pub fn activity_tick(&mut self, tx: &mut Tx) {
        let now = Instant::now();
        if self.activity.dirty && !self.activity.saving {
            let due = self.activity.save_due.unwrap_or(now);
            if due > now {
                tx.wake_after(due.saturating_duration_since(now));
            } else if let Some(path) = self.preferences_path.clone() {
                let revision = self.activity.save_revision;
                let written = self.activity.written.clone();
                let value = serialized(&self.activity.unread);
                self.activity.saving = true;
                self.worker(move |_, emitter| {
                    emitter.send(Event::SessionActivity(Changed::Saved(
                        revision,
                        write_unread(&path, &written, revision, &value),
                    )));
                });
            }
        }
        if self.activity.pending || self.client.as_ref().is_none_or(|client| !client.is_alive()) {
            return;
        }
        let due = self.activity.due.unwrap_or(now);
        if due > now {
            tx.wake_after(due.saturating_duration_since(now));
            return;
        }
        if self
            .preview
            .window
            .as_ref()
            .is_some_and(|window| !crate::platform::window_visible(window))
        {
            tx.wake_after(Duration::from_millis(250));
            return;
        }
        self.activity.pending = true;
        self.worker(|client, emitter| {
            emitter.send(Event::SessionActivity(Changed::Snapshot(
                client.http("/api/agent/running", None),
            )));
        });
    }
}
static RUNNING: rune::Icon = rune::Icon {
    name: "session-running",
    view: 24.0,
    body: r#"<path d="M21 12a9 9 0 1 1-3.8-7.4" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>"#,
};
static UNREAD_RING: rune::Icon = rune::Icon {
    name: "session-unread-ring",
    view: 14.0,
    body: r#"<circle cx="7" cy="7" r="3" fill="none" stroke="currentColor" stroke-width="1.4"/>"#,
};
static UNREAD_PULSE: [rune::Beat; 3] = [
    rune::Beat::new(0.0)
        .opacity(0.32)
        .scale(1.0)
        .easing(rune::Easing::LINEAR),
    rune::Beat::new(0.8)
        .opacity(0.0)
        .scale(2.0)
        .easing(rune::Easing::LINEAR),
    rune::Beat::new(1.6)
        .opacity(0.32)
        .scale(1.0)
        .easing(rune::Easing::LINEAR),
];
pub fn indicator(state: &AppState, id: &str, kit: &Kit) -> Option<El> {
    if state.activity.running.contains(id) {
        Some(
            icon(&RUNNING, 14.0)
                .color(kit.c.text_accent)
                .looping(rune::LoopSpec::rotation(0.9))
                .role("status")
                .label(tr("sidebar.agentRunning"))
                .key(format!("session-running-{id}")),
        )
    } else if state.activity.unread.contains(id) {
        Some(
            col()
                .size(14.0, 14.0)
                .center()
                .child(
                    col()
                        .size(5.0, 5.0)
                        .radius(3.0)
                        .fill(rune::color::hex("#0891b2").unwrap()),
                )
                .role("status")
                .child(
                    icon(&UNREAD_RING, 14.0)
                        .absolute(0.0, 0.0)
                        .color(rune::color::hex("#0891b2").unwrap())
                        .looping(rune::LoopSpec::sequence(
                            rune::Sequence::new(&UNREAD_PULSE).repeating(),
                        )),
                )
                .label(tr("sidebar.newSessionActivity"))
                .key(format!("session-unread-{id}")),
        )
    } else {
        None
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn background_audio_notifies_once_per_normal_batch_and_filters_selected_quiet_and_subagents() {
        let mut s = AppState::new();
        s.selected = "selected".into();
        s.sessions = vec![json!({"id":"child","relation":{"kind":"subagent"}})];
        let busy = snapshot(
            json!(["normal", "quiet", "child", "selected"]),
            json!(["quiet"]),
        );
        s.activity_changed(Changed::Snapshot(Ok(busy)));
        s.activity_changed(Changed::Snapshot(Ok(snapshot(json!([]), json!([])))));
        assert_eq!(s.audio.notifications, 1);
        s.activity_changed(Changed::Snapshot(Ok(snapshot(json!([]), json!([])))));
        assert_eq!(s.audio.notifications, 1);
        s.audio.enabled = false;
        s.activity_changed(Changed::Snapshot(Ok(snapshot(json!(["again"]), json!([])))));
        s.activity_changed(Changed::Snapshot(Ok(snapshot(json!([]), json!([])))));
        assert_eq!(s.audio.notifications, 1);
    }

    fn snapshot(running: Value, suppressed: Value) -> Value {
        json!({"sessionListVersion":1,"runningSessionIds":running,"completionNotificationSuppressedSessionIds":suppressed})
    }
    #[test]
    fn background_completions_respect_selected_subagents_and_suppression() {
        let mut activity = Activity::default();
        let sessions = vec![json!({"id":"child","relation":{"kind":"subagent"}})];
        activity.observe(
            &snapshot(
                json!(["shown", "quiet", "child", "other"]),
                json!(["quiet"]),
            ),
            "shown",
            &sessions,
        );
        assert!(activity.unread.is_empty());
        activity.observe(&snapshot(json!([]), json!([])), "shown", &sessions);
        assert_eq!(activity.unread, HashSet::from(["other".to_owned()]));
        assert_eq!(activity.completed, 1);
        activity.mark_read("other");
        assert!(activity.unread.is_empty());
        assert!(activity.dirty);
    }
    #[test]
    fn new_runs_clear_unread_and_unchanged_reports_do_not_refresh_catalog() {
        let mut activity = Activity::default();
        let value = snapshot(json!(["id"]), json!([]));
        let sessions = vec![json!({"id":"id"})];
        activity.unread.insert("id".into());
        assert!(activity.observe(&value, "", &sessions));
        assert!(activity.unread.is_empty());
        assert!(!activity.observe(&value, "", &sessions));
        let mut changed = value;
        changed["sessionListVersion"] = 2.into();
        assert!(activity.observe(&changed, "", &sessions));
    }
    #[test]
    fn unread_writes_merge_other_preferences_and_cannot_revert_a_newer_write() {
        let path = std::env::temp_dir().join(format!(
            "native-unread-{}.json",
            crate::platform::utc_stamp().replace(':', "-")
        ));
        let written = Mutex::new(0);
        std::fs::write(&path, r#"{"version":1,"unknown":{"preserved":true}}"#).unwrap();
        write_unread(&path, &written, 2, &json!(["new"])).unwrap();
        write_unread(&path, &written, 1, &json!(["old"])).unwrap();
        let value: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(value["unreadSessions"], json!(["new"]));
        assert_eq!(value["unknown"]["preserved"], true);
        std::fs::remove_file(path).unwrap();
    }
}
