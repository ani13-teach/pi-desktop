use crate::{
    bridge::{Client, encode_path},
    files::FileTab,
    state::{AppState, Event},
};
use rune::{TextEdit, Tx};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[derive(Default)]
pub struct Directory {
    pub address: TextEdit,
    pub requested: String,
    pub directory: String,
    pub parent: String,
    pub selected: Option<String>,
    pub entries: Vec<Value>,
    pub loading: bool,
    pub error: String,
    pub request: u64,
}
#[derive(Default)]
pub struct Links {
    next: u64,
    pending: Option<(u64, String, String, Instant)>,
}
pub enum Done {
    Directory {
        tab: String,
        session: String,
        locale: String,
        request: u64,
        result: Result<Value, String>,
    },
    Revealed {
        revision: u64,
        session: String,
        locale: String,
        result: Result<(), String>,
    },
}
fn load(client: &Client, path: &str, session: &str) -> Result<Value, String> {
    let query = if session.is_empty() {
        String::new()
    } else {
        format!("&sessionId={}", encode_path(session))
    };
    let meta = client.http(
        &format!("/api/files/{}?type=meta{query}", encode_path(path)),
        None,
    )?;
    let is_dir = meta["isDir"].as_bool().ok_or("files.invalidMetadata")?;
    let resolved = client.call("native.linked-ui", json!({"path":path,"isDir":is_dir}))?;
    let parent = resolved["directory"]
        .as_str()
        .ok_or("files.noParentDirectory")?;
    match client.http(
        &format!("/api/files/{}?type=list{query}", encode_path(parent)),
        None,
    ) {
        Ok(list) => client.call(
            "native.linked-ui",
            json!({"path":path,"isDir":is_dir,"list":list}),
        ),
        Err(error) => {
            let mut value = client.call(
                "native.linked-ui",
                json!({"path":path,"isDir":is_dir,"list":{"path":parent,"entries":[]}}),
            )?;
            value["error"] = error.into();
            Ok(value)
        }
    }
}
impl AppState {
    pub fn cancel_linked_preview(&mut self) {
        self.links.pending = None;
    }
    pub fn schedule_linked_preview(
        &mut self,
        revision: u64,
        session: String,
        path: String,
        due: Instant,
    ) {
        self.links.pending = Some((revision, session, path, due));
    }
    pub fn open_linked_path(&mut self, path: String, session: String) {
        let id = format!("explorer:{path}");
        if let Some(tab) = self.files.tabs.iter_mut().find(|tab| tab.id == id) {
            if tab.session != session {
                tab.session = session;
                self.suspend_file();
            }
        } else {
            let mut tab = FileTab::new(path, self.cwd.text.clone(), session);
            tab.id = id.clone();
            tab.location = Some(Directory::default());
            self.files.tabs.push(tab);
        }
        self.select_workspace_tab(id);
    }
    pub fn linked_click(&mut self, path: String, session: String, tx: &mut Tx) {
        self.cancel_chat_link();
        if tx.press_point().is_none() {
            self.links.pending = None;
            self.open_linked_path(path, session);
            return;
        }
        self.links.pending = Some((
            self.revision,
            session,
            path,
            Instant::now() + Duration::from_millis(500),
        ));
        tx.wake_after(Duration::from_millis(500));
    }
    pub fn linked_tick(&mut self, tx: &mut Tx) -> bool {
        let Some((revision, session, _, due)) = &self.links.pending else {
            return false;
        };
        if *revision != self.revision || *session != self.selected {
            self.links.pending = None;
            return false;
        }
        if *due > Instant::now() {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return false;
        }
        let (_, session, path, _) = self.links.pending.take().unwrap();
        self.open_linked_path(path, session);
        true
    }
    pub fn linked_reveal(&mut self, path: String, session: String) {
        self.cancel_chat_link();
        self.links.pending = None;
        let revision = self.revision;
        let locale = self.preferences.locale.clone();
        self.worker(move|client,emitter|{
            let result=(||{let target=client.call("native.authorize-local-file",json!({"filePath":path,"sourceSessionId":if session.is_empty(){None}else{Some(session.as_str())}}))?;
                let path=target["filePath"].as_str().ok_or("Invalid authorized local path")?;let is_dir=target["isDir"].as_bool().ok_or("Invalid authorized local type")?;crate::platform::reveal_path(path,is_dir)})();
            let result=result.map_err(|error|client.call("native.composer-ui",json!({"operation":"message","locale":locale,"message":error})).ok().and_then(|value|value["text"].as_str().map(str::to_owned)).unwrap_or_else(||crate::i18n::translate(&locale,"message.operationFailed")));
            emitter.send(Event::Linked(Done::Revealed{revision,session,locale,result}));
        });
    }
    pub fn load_linked(&mut self, path: String) {
        let path = crate::composer::js_trim(&path).to_owned();
        if path.is_empty() {
            return;
        }
        let Some(tab) = self.files.active_mut() else {
            return;
        };
        let Some(data) = tab.location.as_mut() else {
            return;
        };
        self.links.next += 1;
        let request = self.links.next;
        data.request = request;
        data.requested = path.clone();
        data.address.text = path.clone();
        data.address.focus = path.len();
        data.address.anchor = path.len();
        data.loading = true;
        data.error.clear();
        data.entries.clear();
        data.directory.clear();
        data.parent.clear();
        data.selected = None;
        let tab = tab.id.clone();
        let session = self.files.active().unwrap().session.clone();
        let locale = self.preferences.locale.clone();
        self.worker(move |client, emitter| {
            let translate = |error: String| {
                client
                    .call(
                        "native.composer-ui",
                        json!({"operation":"message","locale":locale,"message":error}),
                    )
                    .ok()
                    .and_then(|value| value["text"].as_str().map(str::to_owned))
                    .unwrap_or_else(|| crate::i18n::translate(&locale, "message.operationFailed"))
            };
            let result = match load(&client, &path, &session) {
                Ok(mut value) => {
                    if let Some(error) = value["error"].as_str() {
                        value["error"] = translate(error.to_owned()).into();
                    }
                    Ok(value)
                }
                Err(error) => Err(translate(error)),
            };
            emitter.send(Event::Linked(Done::Directory {
                tab,
                request,
                result,
                session,
                locale,
            }));
        });
    }
    pub fn linked_refresh(&mut self) {
        let path = self
            .files
            .active()
            .and_then(|tab| tab.location.as_ref())
            .map(|data| data.requested.clone());
        if let Some(path) = path {
            self.load_linked(path);
        }
    }
    pub fn linked_done(&mut self, done: Done) {
        match done {
            Done::Directory {
                tab,
                session,
                locale,
                request,
                result,
            } => {
                if self.files.current.as_ref() != Some(&tab) {
                    return;
                }
                let Some(active) = self
                    .files
                    .active_mut()
                    .filter(|active| active.session == session)
                else {
                    return;
                };
                let Some(data) = active
                    .location
                    .as_mut()
                    .filter(|data| data.request == request)
                else {
                    return;
                };
                if locale != self.preferences.locale {
                    self.linked_refresh();
                    return;
                }
                data.loading = false;
                match result {
                    Ok(value) => {
                        data.directory = value["directory"].as_str().unwrap_or("").into();
                        data.address.text = value["address"].as_str().unwrap_or("").into();
                        data.address.focus = data.address.text.len();
                        data.address.anchor = data.address.focus;
                        data.parent = value["parentDirectory"].as_str().unwrap_or("").into();
                        data.selected = value["selectedName"].as_str().map(str::to_owned);
                        data.entries = value["entries"].as_array().cloned().unwrap_or_default();
                        data.error = value["error"].as_str().unwrap_or("").into();
                    }
                    Err(error) => data.error = error,
                }
            }
            Done::Revealed {
                revision,
                session,
                locale,
                result,
            } => {
                if revision == self.revision
                    && session == self.selected
                    && locale == self.preferences.locale
                {
                    if let Err(error) = result {
                        let body = crate::i18n::translate(&locale, "chat.systemOpenFailed")
                            .replace("{error}", &error);
                        if let Some(window) = &self.tray.window {
                            if crate::platform::alert(window, &body).is_err() {
                                self.notice = body;
                            }
                        } else {
                            self.notice = body;
                        }
                    }
                }
            }
        }
    }
}
#[cfg(test)]
#[path = "linked_files_tests.rs"]
mod tests;
