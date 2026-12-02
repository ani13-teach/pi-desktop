use crate::{
    bridge::{Client, encode_path},
    state::{AppState, Event},
};
use rune::{TextEdit, Tx};
use serde_json::{Value, json};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
#[derive(Default)]
pub struct Picker {
    pub open: bool,
    pub path: TextEdit,
    pub current: String,
    pub parent: Option<String>,
    pub directories: Vec<Value>,
    pub drives: Option<Vec<Value>>,
    pub loading: bool,
    pub busy: bool,
    pub error: String,
    request: u64,
}
#[derive(Default)]
pub struct Projects {
    pub open: bool,
    pub query: TextEdit,
    pub picker: Picker,
    pub value: Value,
    pub home: String,
    pub error: String,
    pub focus: Option<&'static str>,
    pub memory: Value,
    pub last_custom: String,
    source: Value,
    signature: Value,
    request: u64,
    working: Option<u64>,
    due: Option<Instant>,
    home_loading: bool,
    home_done: bool,
    memory_due: Option<Instant>,
    memory_version: u64,
    memory_pending: Option<u64>,
    memory_dirty: bool,
    write: Arc<Mutex<Value>>,
}
pub enum Done {
    Display(u64, Value, Result<Value, String>),
    Home(Result<Value, String>),
    Browse(u64, Result<Value, String>),
    Validate(u64, Result<Value, String>),
    Saved(u64, Result<(), String>),
    Restore {
        revision: u64,
        cwd: String,
        project: String,
        id: String,
        result: Result<Value, String>,
    },
}
fn same(a: &str, b: &str) -> bool {
    a.replace('\\', "/")
        .trim_end_matches('/')
        .eq_ignore_ascii_case(b.replace('\\', "/").trim_end_matches('/'))
}
fn key(row: &Value) -> &str {
    row["projectKey"]
        .as_str()
        .or_else(|| row["projectRoot"].as_str())
        .or_else(|| row["cwd"].as_str())
        .unwrap_or("")
}
fn local_error(client: &Client, locale: &str, error: String) -> String {
    client
        .call(
            "native.composer-ui",
            json!({"operation":"message","message":error,"locale":locale}),
        )
        .ok()
        .and_then(|v| v["text"].as_str().map(str::to_owned))
        .unwrap_or_else(|| crate::i18n::translate(locale, "message.operationFailed"))
}
fn signature(s: &AppState) -> Value {
    json!({"minute":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs()/60,"sessions":s.sessions_version,"cwd":s.cwd.text,"project":if s.worktrees.ready(&s.cwd.text){json!([s.worktrees.value["projectRoot"],s.worktrees.value["projectKey"]])}else{Value::Null},"query":s.projects.query.text,"home":s.projects.home,"running":s.activity.running.iter().collect::<std::collections::BTreeSet<_>>(),"unread":s.activity.unread.iter().collect::<std::collections::BTreeSet<_>>(),"locale":s.preferences.locale})
}
fn source(s: &AppState) -> Value {
    let project = if s.worktrees.ready(&s.cwd.text) {
        json!({"root":s.worktrees.value["projectRoot"],"key":s.worktrees.value["projectKey"].as_str().unwrap_or_else(||s.worktrees.value["projectRoot"].as_str().unwrap_or(""))})
    } else {
        Value::Null
    };
    json!({"operation":"projects","sessions":s.sessions,"cwd":s.cwd.text,"project":project,"query":s.projects.query.text,"homeDir":s.projects.home,"running":s.activity.running.iter().cloned().collect::<std::collections::BTreeSet<_>>(),"unread":s.activity.unread.iter().cloned().collect::<std::collections::BTreeSet<_>>(),"locale":s.preferences.locale})
}
impl Projects {
    pub fn load(&mut self, value: &Value) {
        self.memory = value["lastOpen"]
            .as_object()
            .map(|map| {
                Value::Object(
                    map.iter()
                        .filter(|(_, v)| v.as_str().is_some_and(|s| !s.is_empty()))
                        .map(|(k, v)| (k.clone(), v.clone()))
                        .collect(),
                )
            })
            .unwrap_or(json!({}));
        self.last_custom = value["lastCustom"].as_str().unwrap_or("").into();
        *self.write.lock().unwrap_or_else(|e| e.into_inner()) =
            json!({"lastOpen":self.memory,"lastCustom":self.last_custom});
    }
}
impl Picker {
    pub fn can_select(&self) -> bool {
        self.open
            && !self.busy
            && !self.loading
            && !self.current.is_empty()
            && self.path.text.trim() == self.current
    }
}
impl AppState {
    pub fn projects_tick(&mut self, tx: &mut Tx) -> bool {
        if let Some(focus) = self.projects.focus.take() {
            tx.focus(focus, false);
        }
        if self.client.is_none() {
            return false;
        }
        if !self.projects.home_done && !self.projects.home_loading {
            self.projects.home_loading = true;
            self.worker(|client, e| {
                e.send(Event::Projects(Done::Home(client.http("/api/home", None))))
            });
        }
        if self.startup.promoted && !self.selected.is_empty() {
            if let Some(row) = self
                .sessions
                .iter()
                .find(|s| s["id"] == self.selected && s["transient"] != true)
            {
                let project = key(row).to_owned();
                let selected = self.selected.clone();
                if !project.is_empty() && self.projects.memory[&project] != selected {
                    self.projects.memory[&project] = selected.into();
                    self.project_memory_changed();
                }
            }
        }
        if self.projects.memory_dirty
            && self.projects.memory_pending.is_none()
            && self.projects.memory_due.is_none_or(|d| d <= Instant::now())
        {
            if let Some(path) = self.preferences_path.clone() {
                let version = self.projects.memory_version;
                let write = self.projects.write.clone();
                self.projects.memory_pending = Some(version);
                self.worker(move |_, e| {
                    let value = write.lock().unwrap_or_else(|e| e.into_inner());
                    let result = crate::preferences::save_projects(&path, &value);
                    e.send(Event::Projects(Done::Saved(version, result)));
                });
            }
        }
        if let Some(due) = self.projects.memory_due {
            if due > Instant::now() {
                tx.wake_after(due.saturating_duration_since(Instant::now()));
            }
        }
        if self.tray.main.as_ref().is_some_and(|w| !w.is_visible())
            || self
                .preview
                .window
                .as_ref()
                .is_some_and(|w| !crate::platform::window_visible(w))
        {
            return false;
        }
        let stamp = signature(self);
        if stamp != self.projects.signature {
            self.projects.signature = stamp;
            self.projects.source = source(self);
            self.projects.due = Some(Instant::now() + Duration::from_millis(40));
        }
        if self.projects.working.is_some() {
            return false;
        }
        let Some(due) = self.projects.due else {
            return false;
        };
        if due > Instant::now() {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return false;
        }
        self.projects.due = None;
        self.projects.request += 1;
        let request = self.projects.request;
        let input = self.projects.source.clone();
        self.projects.working = Some(request);
        self.worker(move |client, e| {
            let result = client.call("native.composer-ui", input.clone());
            e.send(Event::Projects(Done::Display(request, input, result)));
        });
        false
    }
    pub fn projects_done(&mut self, done: Done) {
        match done {
            Done::Restore {
                revision,
                cwd,
                project,
                id,
                result,
            } if revision == self.revision && same(&cwd, &self.cwd.text) => {
                if let Ok(value) = result {
                    let rows = value["sessions"].as_array().cloned().unwrap_or_default();
                    let matches = rows.iter().any(|s| s["id"] == id && key(s) == project);
                    self.update_sessions(rows);
                    if matches {
                        self.worktrees.drafts.insert(
                            crate::worktrees::path_key(&cwd),
                            (self.draft.clone(), self.images.items.clone()),
                        );
                        self.select(id);
                    } else {
                        if let Some(memory) = self.projects.memory.as_object_mut() {
                            memory.remove(&project);
                        }
                        self.project_memory_changed();
                    }
                }
            }
            Done::Home(result) => {
                self.projects.home_loading = false;
                self.projects.home_done = true;
                if let Ok(value) = result {
                    self.projects.home = value["home"].as_str().unwrap_or("").into();
                }
            }
            Done::Display(request, input, result) if self.projects.working == Some(request) => {
                self.projects.working = None;
                if input != source(self) {
                    self.projects.due = Some(Instant::now());
                    return;
                }
                match result {
                    Ok(value) => {
                        self.projects.value = value;
                        self.projects.error.clear();
                    }
                    Err(error) => {
                        self.projects.error = error;
                        self.projects.due = Some(Instant::now() + Duration::from_secs(5));
                    }
                }
            }
            Done::Browse(request, result)
                if self.projects.picker.open && request == self.projects.picker.request =>
            {
                let p = &mut self.projects.picker;
                p.loading = false;
                match result {
                    Ok(value) => {
                        p.current = value["path"].as_str().unwrap_or("").into();
                        let focused = p.path.focused;
                        p.path = TextEdit::new(&p.current);
                        p.path.focused = focused;
                        p.parent = value["parentPath"].as_str().map(str::to_owned);
                        p.directories =
                            value["directories"].as_array().cloned().unwrap_or_default();
                        p.drives = value["drives"].as_array().cloned();
                        p.error.clear();
                    }
                    Err(error) => p.error = error,
                }
            }
            Done::Validate(request, result) if request == self.projects.picker.request => {
                self.projects.picker.busy = false;
                match result {
                    Ok(value) => {
                        if let (Some(cwd), Some(root), Some(project)) = (
                            value["cwd"].as_str(),
                            value["projectRoot"].as_str(),
                            value["projectKey"].as_str(),
                        ) {
                            self.apply_project(cwd.into(), root.into(), project.into());
                        }
                    }
                    Err(error) => {
                        self.projects.picker.error = error.clone();
                        self.projects.error = error;
                    }
                }
            }
            Done::Saved(version, result) if self.projects.memory_pending == Some(version) => {
                self.projects.memory_pending = None;
                match result {
                    Ok(()) if version == self.projects.memory_version => {
                        self.projects.memory_dirty = false
                    }
                    Err(error) => {
                        self.projects.error = error;
                        self.projects.memory_due = Some(Instant::now() + Duration::from_secs(5));
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }
    fn project_memory_changed(&mut self) {
        self.projects.memory_version += 1;
        self.projects.memory_dirty = true;
        *self
            .projects
            .write
            .lock()
            .unwrap_or_else(|e| e.into_inner()) =
            json!({"lastOpen":self.projects.memory,"lastCustom":self.projects.last_custom});
    }
    pub fn flush_projects(&mut self) {
        if !self.projects.memory_dirty {
            return;
        }
        if let Some(path) = self.preferences_path.as_ref() {
            let value = self
                .projects
                .write
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            if let Err(error) = crate::preferences::save_projects(path, &value) {
                eprintln!("[workspace-memory] {error}");
            }
        }
    }
    pub fn open_project_picker(&mut self) {
        if self.projects.picker.busy {
            return;
        }
        self.projects.open = false;
        self.projects.picker.open = true;
        self.projects.picker.error.clear();
        let path = self.projects.last_custom.clone();
        self.projects.picker.path = TextEdit::new(&path);
        self.projects.picker.path.focused = true;
        self.browse_project(path);
        self.projects.focus = Some("directory-path");
    }
    pub fn close_project_picker(&mut self) {
        if self.projects.picker.busy {
            return;
        }
        self.projects.picker.open = false;
        self.projects.picker.loading = false;
        self.projects.picker.request += 1;
        self.projects.focus = None;
    }
    pub fn browse_project(&mut self, path: String) {
        if self.projects.picker.busy {
            return;
        }
        self.projects.picker.request += 1;
        let request = self.projects.picker.request;
        self.projects.picker.loading = true;
        self.projects.picker.error.clear();
        let locale = self.preferences.locale.clone();
        self.worker(move |client, e| {
            let result = client
                .http(
                    &format!("/api/cwd/browse?path={}", encode_path(&path)),
                    None,
                )
                .map_err(|e| local_error(&client, &locale, e));
            e.send(Event::Projects(Done::Browse(request, result)));
        });
    }
    pub fn validate_project(&mut self, path: String, default: bool) {
        if self.projects.picker.busy
            || self.settings.busy
            || self.maintenance.manual_busy()
            || self.actions.busy.is_some()
            || self.quote.busy
        {
            return;
        }
        self.projects.picker.request += 1;
        let request = self.projects.picker.request;
        self.projects.picker.busy = true;
        self.projects.picker.error.clear();
        self.projects.error.clear();
        let locale = self.preferences.locale.clone();
        self.worker(move |client, e| {
            let result = (|| {
                let cwd = if default {
                    client.http("/api/default-cwd", Some(json!({})))?["cwd"]
                        .as_str()
                        .ok_or("Invalid directory response")?
                        .to_owned()
                } else {
                    path
                };
                let value = client.http("/api/cwd/validate", Some(json!({"cwd":cwd})))?;
                if !value["cwd"].is_string()
                    || !value["projectRoot"].is_string()
                    || !value["projectKey"].is_string()
                {
                    return Err("Invalid directory response".into());
                }
                Ok(value)
            })()
            .map_err(|e| local_error(&client, &locale, e));
            e.send(Event::Projects(Done::Validate(request, result)));
        });
    }
    fn restore_project_fresh_draft(&mut self, cwd: &str) {
        if let Some((draft, images)) = self
            .worktrees
            .drafts
            .remove(&crate::worktrees::path_key(cwd))
        {
            self.draft = draft;
            self.images.items = images;
        }
    }
    pub fn apply_project(&mut self, cwd: String, root: String, project: String) {
        if self.settings.busy
            || self.maintenance.manual_busy()
            || self.actions.busy.is_some()
            || self.quote.busy
        {
            return;
        }
        let current = if self.worktrees.ready(&self.cwd.text) {
            self.worktrees.value["projectKey"]
                .as_str()
                .unwrap_or(&self.cwd.text)
                .to_owned()
        } else if let Some(row) = self.sessions.iter().find(|row| {
            row["cwd"]
                .as_str()
                .is_some_and(|path| same(path, &self.cwd.text))
        }) {
            key(row).to_owned()
        } else if self.projects.value["root"]
            .as_str()
            .is_some_and(|root| same(root, &self.cwd.text))
        {
            self.projects.value["key"]
                .as_str()
                .unwrap_or(&self.cwd.text)
                .to_owned()
        } else {
            self.cwd.text.clone()
        };
        let revision = self.revision;
        if current == project {
            self.switch_worktree(cwd.clone());
        } else {
            if !self.startup.promoted {
                let old = self.cwd.text.clone();
                self.worktrees.drafts.insert(
                    crate::worktrees::path_key(&old),
                    (self.draft.clone(), self.images.items.clone()),
                );
            }
            self.new_session();
            if self.revision == revision {
                return;
            }
            let file_active = self
                .workspace
                .active
                .as_ref()
                .is_some_and(|active| self.files.tabs.iter().any(|tab| &tab.id == active));
            let ids = self
                .files
                .tabs
                .iter()
                .map(|tab| tab.id.clone())
                .collect::<Vec<_>>();
            for id in ids {
                self.close_file_tab(id);
            }
            if file_active {
                self.workspace.active = None;
                self.workspace.open = false;
            }
            self.cwd = TextEdit::new(&cwd);
            let remembered = self.projects.memory[&project]
                .as_str()
                .filter(|id| {
                    self.client.is_some()
                        || self
                            .sessions
                            .iter()
                            .any(|s| s["id"] == *id && key(s) == project)
                })
                .map(str::to_owned);
            if let Some(id) = remembered {
                if self.client.is_some() {
                    self.restore_project_fresh_draft(&cwd);
                    let revision = self.revision;
                    let cwd = cwd.clone();
                    let project = project.clone();
                    self.worker(move |client, e| {
                        let result = client.http("/api/sessions", None);
                        e.send(Event::Projects(Done::Restore {
                            revision,
                            cwd,
                            project,
                            id,
                            result,
                        }));
                    });
                } else {
                    self.select(id);
                }
            } else {
                self.restore_project_fresh_draft(&cwd);
            }
            self.reset_browser();
            self.reload_models();
        }
        if !same(&self.cwd.text, &cwd) {
            return;
        }
        if self.projects.picker.open {
            self.projects.last_custom = cwd;
        }
        self.project_memory_changed();
        self.projects.open = false;
        self.projects.query = TextEdit::default();
        self.projects.picker.open = false;
        self.projects.picker.loading = false;
        self.projects.picker.request += 1;
        self.worktrees.invalidate(&self.cwd.text);
        self.worktrees.value = json!({"projectRoot":root,"projectKey":project});
        self.projects.signature = Value::Null;
        self.projects.source = Value::Null;
    }
}
#[cfg(test)]
#[path = "projects_tests.rs"]
mod tests;
