use crate::{
    bridge::encode_path,
    state::{AppState, Event},
};
use rune::{TextEdit, Tx};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[derive(Default)]
pub struct Worktrees {
    pub cwd: String,
    pub value: Value,
    pub loading: bool,
    pub open: bool,
    pub new_open: bool,
    pub focus: Option<&'static str>,
    pub branch: TextEdit,
    pub filter: TextEdit,
    pub busy: bool,
    pub drafts: std::collections::HashMap<String, (TextEdit, Vec<crate::attachments::Attachment>)>,
    pub error: String,
    pub confirm: Option<String>,
    request: u64,
    due: Option<Instant>,
}
pub enum Done {
    Loaded {
        cwd: String,
        request: u64,
        result: Result<Value, String>,
    },
    Mutated {
        cwd: String,
        request: u64,
        path: Option<String>,
        result: Result<(u64, Value), String>,
    },
}
pub(crate) fn path_key(path: &str) -> String {
    path.replace('\\', "/").trim_end_matches('/').to_lowercase()
}
fn same(a: &str, b: &str) -> bool {
    a.replace('\\', "/")
        .trim_end_matches('/')
        .eq_ignore_ascii_case(b.replace('\\', "/").trim_end_matches('/'))
}
fn display_result(
    client: &crate::bridge::Client,
    locale: &str,
    result: Result<(u64, Value), String>,
) -> Result<(u64, Value), String> {
    let local = |error: &str| {
        client
            .call(
                "native.composer-ui",
                json!({"operation":"message","message":error,"locale":locale}),
            )
            .ok()
            .and_then(|v| v["text"].as_str().map(str::to_owned))
            .unwrap_or_else(|| crate::i18n::translate(locale, "message.operationFailed"))
    };
    match result {
        Ok((status, mut value)) => {
            if status >= 300 && value["dirty"] != true {
                value["error"] =
                    local(value["error"].as_str().unwrap_or(&format!("HTTP {status}"))).into();
            }
            Ok((status, value))
        }
        Err(error) => Err(local(&error)),
    }
}
impl Worktrees {
    pub fn invalidate(&mut self,cwd:&str){self.cwd=cwd.into();self.request+=1;self.loading=false;self.busy=false;self.open=false;self.error.clear();self.confirm=None;self.due=None;self.value=Value::Null;}
    pub fn ready(&self, cwd: &str) -> bool {
        same(&self.cwd, cwd) && self.value["projectRoot"].is_string()
    }
    pub fn enabled(&self, cwd: &str) -> bool {
        self.ready(cwd) && self.value["isGit"] == true && self.value["isTopLevel"] == true
    }
    pub fn current(&self) -> Option<&Value> {
        let rows = self.value["worktrees"].as_array()?;
        rows.iter()
            .find(|row| {
                row["path"]
                    .as_str()
                    .is_some_and(|path| same(path, &self.cwd))
            })
            .or_else(|| {
                rows.iter()
                    .find(|row| row["path"] == self.value["currentWorktreePath"])
            })
            .or_else(|| rows.iter().find(|row| row["isMain"] == true))
    }
    pub fn includes(&self, session: &Value, cwd: &str) -> bool {
        if self.ready(cwd) {
            if let (Some(a), Some(b)) = (
                self.value["projectKey"].as_str(),
                session["projectKey"].as_str(),
            ) {
                return a == b;
            }
            let path = session["cwd"].as_str().unwrap_or("");
            if same(path, self.value["projectRoot"].as_str().unwrap_or("")) {
                return true;
            }
            if self.value["worktrees"].as_array().is_some_and(|rows| {
                rows.iter()
                    .any(|row| row["path"].as_str().is_some_and(|entry| same(entry, path)))
            }) {
                return true;
            }
        }
        same(session["cwd"].as_str().unwrap_or(""), cwd)
    }
}
impl AppState {
    pub fn worktree_history_cwd(&mut self, value: &Value) {
        if value["_nativeSelectCwd"] == true
            && value["_nativeLoadCwd"]
                .as_str()
                .is_some_and(|path| same(path, &self.cwd.text))
        {
            if let Some(cwd) = value["info"]["cwd"].as_str() {
                self.cwd = TextEdit::new(cwd);
            }
        }
    }
    pub fn worktrees_tick(&mut self, tx: &mut Tx) {
        if let Some(key) = self.worktrees.focus.take() {
            tx.focus(key, false);
        }
        if self.client.is_none() {
            return;
        }
        if !same(&self.worktrees.cwd, &self.cwd.text) {
            self.worktrees.request += 1;
            self.worktrees.cwd = self.cwd.text.clone();
            self.worktrees.loading = false;
            self.worktrees.busy = false;
            self.worktrees.open = false;
            self.worktrees.error.clear();
            self.worktrees.confirm = None;
            self.worktrees.due = None;
            self.worktrees.value = Value::Null;
        }
        if self.worktrees.busy || self.worktrees.loading {
            return;
        }
        if self
            .tray
            .main
            .as_ref()
            .is_some_and(|main| !main.is_visible())
            || self
                .preview
                .window
                .as_ref()
                .is_some_and(|window| !crate::platform::window_visible(window))
        {
            tx.wake_after(Duration::from_secs(1));
            return;
        }
        if let Some(due) = self.worktrees.due {
            if due > Instant::now() {
                tx.wake_after(due.saturating_duration_since(Instant::now()));
                return;
            }
        }
        self.worktrees.loading = true;
        self.worktrees.request += 1;
        let request = self.worktrees.request;
        let cwd = self.worktrees.cwd.clone();
        self.worker(move |client, emitter| {
            let result = client.http(&format!("/api/worktrees?cwd={}", encode_path(&cwd)), None);
            emitter.send(Event::Worktrees(Done::Loaded {
                cwd,
                request,
                result,
            }));
        });
    }
    pub fn worktrees_done(&mut self, done: Done) {
        match done {
            Done::Loaded {
                cwd,
                request,
                result,
            } if request == self.worktrees.request
                && same(&cwd, &self.worktrees.cwd)
                && same(&cwd, &self.cwd.text) =>
            {
                self.worktrees.loading = false;
                self.worktrees.due = Some(Instant::now() + Duration::from_secs(15));
                match result {
                    Ok(value) if value["projectRoot"].is_string() => self.worktrees.value = value,
                    Ok(_) => self.worktrees.value = Value::Null,
                    Err(_) => {
                        self.worktrees.value = Value::Null;
                    }
                }
            }
            Done::Mutated {
                cwd,
                request,
                path,
                result,
            } if request == self.worktrees.request
                && same(&cwd, &self.worktrees.cwd)
                && same(&cwd, &self.cwd.text) =>
            {
                self.worktrees.busy = false;
                match result {
                    Ok((status, value)) if status < 300 && value["error"].is_null() => {
                        if let Some(removed) = path {
                            if self.worktrees.current().is_some_and(|row| {
                                row["path"]
                                    .as_str()
                                    .is_some_and(|current| same(current, &removed))
                            }) {
                                if let Some(root) = self.worktrees.value["projectRoot"]
                                    .as_str()
                                    .map(str::to_owned)
                                {
                                    self.switch_worktree(root);
                                }
                            }
                            self.worktrees.confirm = None;
                        } else if let Some(path) = value["path"].as_str() {
                            let root = self.worktrees.value["projectRoot"].clone();
                            let project_key = self.worktrees.value["projectKey"].clone();
                            let mut rows = self.worktrees.value["worktrees"]
                                .as_array()
                                .cloned()
                                .unwrap_or_default();
                            rows.push(json!({"path":path,"branch":self.worktrees.branch.text,"isMain":false}));
                            self.worktrees.value = json!({"projectRoot":root,"projectKey":project_key,"worktrees":rows,"currentWorktreePath":path,"isGit":true,"isTopLevel":true});
                            self.switch_worktree(path.into());
                            self.worktrees.branch = TextEdit::default();
                            self.worktrees.new_open = false;
                            self.worktrees.open = false;
                        }
                        self.worktrees.due = None;
                        self.refresh();
                    }
                    Ok((409, value)) if path.is_some() && value["dirty"] == true => {
                        self.worktrees.confirm = path
                    }
                    Ok((status, value)) => {
                        self.worktrees.error = value["error"]
                            .as_str()
                            .map(str::to_owned)
                            .unwrap_or_else(|| format!("HTTP {status}"))
                    }
                    Err(error) => self.worktrees.error = error,
                }
            }
            _ => {}
        }
    }
    pub fn switch_worktree(&mut self, path: String) {
        if self.settings.busy
            || self.maintenance.manual_busy()
            || self.actions.busy.is_some()
            || self.quote.busy
        {
            return;
        }
        let old = self.cwd.text.clone();
        if same(&old, &path) {
            self.worktrees.open = false;
            return;
        }
        if !self.startup.promoted {
            let revision = self.revision;
            let draft = self.draft.clone();
            let images = self.images.items.clone();
            self.new_session();
            if self.revision == revision {
                return;
            }
            self.worktrees
                .drafts
                .insert(path_key(&old), (draft, images));
            if let Some((draft, images)) = self.worktrees.drafts.remove(&path_key(&path)) {
                self.draft = draft;
                self.images.items = images;
            }
        }
        self.cwd = TextEdit::new(&path);
        self.worktrees.cwd = path;
        self.worktrees.request += 1;
        self.worktrees.loading = false;
        self.worktrees.busy = false;
        self.worktrees.open = false;
        self.worktrees.filter = TextEdit::default();
        self.worktrees.error.clear();
        self.worktrees.confirm = None;
        self.worktrees.due = None;
        self.reset_browser_preserving_files();
        if self.selected.is_empty() {
            self.reload_models();
        }
    }
    pub fn worktree_create(&mut self) {
        let branch = self.worktrees.branch.text.trim().to_owned();
        if branch.is_empty() || self.worktrees.busy || !self.worktrees.enabled(&self.cwd.text) {
            return;
        }
        let cwd = self.worktrees.cwd.clone();
        let root = self.worktrees.value["projectRoot"].clone();
        self.worktrees.request += 1;
        let request = self.worktrees.request;
        self.worktrees.busy = true;
        self.worktrees.error.clear();
        let locale = self.general.draft.locale.clone();
        self.worker(move |client, emitter| {
            let result = client.http_method_response(
                "POST",
                "/api/worktrees",
                Some(json!({"cwd":root,"branch":branch})),
            );
            emitter.send(Event::Worktrees(Done::Mutated {
                cwd,
                request,
                path: None,
                result: display_result(&client, &locale, result),
            }));
        });
        self.worktrees.loading = false;
    }
    pub fn worktree_remove(&mut self, path: String, force: bool) {
        if self.worktrees.busy
            || !self.worktrees.enabled(&self.cwd.text)
            || self.worktrees.value["worktrees"]
                .as_array()
                .is_none_or(|rows| {
                    !rows
                        .iter()
                        .any(|row| row["isMain"] != true && row["path"] == path)
                })
        {
            return;
        }
        let cwd = self.worktrees.cwd.clone();
        let root = self.worktrees.value["projectRoot"].clone();
        self.worktrees.request += 1;
        let request = self.worktrees.request;
        self.worktrees.busy = true;
        self.worktrees.error.clear();
        let locale = self.general.draft.locale.clone();
        self.worker(move |client, emitter| {
            let result = client.http_method_response(
                "DELETE",
                "/api/worktrees",
                Some(json!({"cwd":root,"path":path,"force":force})),
            );
            emitter.send(Event::Worktrees(Done::Mutated {
                cwd,
                request,
                path: Some(path),
                result: display_result(&client, &locale, result),
            }));
        });
        self.worktrees.loading = false;
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn top_level_and_current_identity_follow_server_and_paths() {
        let mut w = Worktrees::default();
        w.cwd = "C:\\Repo\\Linked".into();
        w.value = json!({"projectRoot":"C:/Repo","projectKey":"c:/repo","isGit":true,"isTopLevel":true,"currentWorktreePath":"C:/Repo/Linked","worktrees":[{"path":"C:/Repo","isMain":true},{"path":"C:/Repo/Linked","branch":"feature"}]});
        assert!(w.enabled("c:/repo/linked"));
        assert_eq!(w.current().unwrap()["branch"], "feature");
        assert!(w.includes(
            &json!({"cwd":"C:/Repo","projectKey":"c:/repo"}),
            "c:/repo/linked"
        ));
        assert!(!w.includes(
            &json!({"cwd":"C:/Else","projectKey":"c:/else"}),
            "c:/repo/linked"
        ));
        w.value["isTopLevel"] = false.into();
        assert!(!w.enabled("c:/repo/linked"));
    }
    #[test]
    fn fresh_drafts_survive_git_path_slash_changes_and_existing_chat_remains() {
        let mut s = AppState::new();
        s.cwd = TextEdit::new("C:\\repo");
        s.draft = TextEdit::new("main draft");
        s.switch_worktree("C:/repo-linked".into());
        assert_eq!(s.draft.text, "");
        s.draft = TextEdit::new("linked draft");
        s.switch_worktree("c:/REPO".into());
        assert_eq!(s.draft.text, "main draft");
        s.switch_worktree("C:\\repo-linked".into());
        assert_eq!(s.draft.text, "linked draft");
        s.startup.promoted = true;
        s.worktrees.loading = true;
        let request = s.worktrees.request;
        s.selected = "existing".into();
        s.messages = vec![json!({"role":"user","content":"retained"})];
        let revision = s.revision;
        s.switch_worktree("C:/repo".into());
        assert_eq!(s.revision, revision);
        assert!(!s.worktrees.loading);
        assert!(s.worktrees.request > request);
        assert_eq!(s.selected, "existing");
        assert_eq!(s.messages.len(), 1);
        assert_eq!(s.draft.text, "linked draft");
    }
    #[test]
    fn dirty_response_needs_explicit_force_and_failure_preserves_branch() {
        let mut s = AppState::new();
        s.cwd = TextEdit::new("C:/repo");
        s.worktrees.cwd = "C:/repo".into();
        s.worktrees.request = 2;
        s.worktrees.busy = true;
        s.worktrees.branch = TextEdit::new("keep draft");
        s.worktrees_done(Done::Mutated {
            cwd: "C:/repo".into(),
            request: 2,
            path: Some("C:/linked".into()),
            result: Ok((409, json!({"dirty":true,"error":"uncommitted"}))),
        });
        assert_eq!(s.worktrees.confirm.as_deref(), Some("C:/linked"));
        assert!(!s.worktrees.busy);
        assert_eq!(s.worktrees.branch.text, "keep draft");
        s.worktrees_done(Done::Mutated {
            cwd: "C:/repo".into(),
            request: 2,
            path: None,
            result: Ok((400, json!({"error":"invalid branch"}))),
        });
        assert_eq!(s.worktrees.error, "invalid branch");
        assert_eq!(s.worktrees.branch.text, "keep draft");
    }
    #[test]
    fn history_refresh_preserves_explicit_worktree_but_session_selection_moves_it() {
        let mut s = AppState::new();
        s.cwd = TextEdit::new("C:/linked");
        s.worktree_history_cwd(&json!({"info":{"cwd":"C:/repo"},"_nativeSelectCwd":false,"_nativeLoadCwd":"C:/linked"}));
        assert_eq!(s.cwd.text, "C:/linked");
        s.worktree_history_cwd(
            &json!({"info":{"cwd":"C:/repo"},"_nativeSelectCwd":true,"_nativeLoadCwd":"C:/old"}),
        );
        assert_eq!(s.cwd.text, "C:/linked");
        s.worktree_history_cwd(
            &json!({"info":{"cwd":"C:/repo"},"_nativeSelectCwd":true,"_nativeLoadCwd":"C:/linked"}),
        );
        assert_eq!(s.cwd.text, "C:/repo");
    }
    #[test]
    fn worktree_menu_stays_bounded_at_both_window_sizes() {
        for width in [900.0, 1100.0] {
            let mut s = AppState::new();
            s.phase = crate::state::Phase::Idle;
            s.cwd = TextEdit::new("C:/repo");
            s.worktrees.cwd = s.cwd.text.clone();
            s.worktrees.value = json!({"projectRoot":"C:/repo","isGit":true,"isTopLevel":true,"worktrees":(0..18).map(|i|json!({"path":if i==0{"C:/repo".to_string()}else{format!("C:/repo-{i}")},"branch":format!("branch-{i}"),"isMain":i==0})).collect::<Vec<_>>()});
            s.worktrees.open = true;
            let mut rt = rune::Runtime::new(
                s,
                crate::view::view,
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..12 {
                rt.frame(1.0 / 60.0);
            }
            let bounds = rt.presented("worktree-list").expect("scrolling list").0;
            assert!(bounds[3] <= 260.1, "{bounds:?}");
            assert!(
                bounds[0] >= 0.0 && bounds[0] + bounds[2] <= width,
                "{bounds:?}"
            );
            assert!(rt.presented("worktree-filter").is_some());
        }
    }
    #[test]
    fn stale_load_does_not_replace_new_project() {
        let mut s = AppState::new();
        s.worktrees.request = 3;
        s.worktrees.cwd = "new".into();
        s.worktrees.loading = true;
        s.worktrees_done(Done::Loaded {
            cwd: "old".into(),
            request: 2,
            result: Ok(json!({"projectRoot":"old"})),
        });
        assert!(s.worktrees.loading);
        assert!(s.worktrees.value.is_null());
    }
}
