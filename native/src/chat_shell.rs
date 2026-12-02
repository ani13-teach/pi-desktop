use crate::{
    bridge::encode_path,
    state::{AppState, Event, Phase},
};
use rune::{TextEdit, Tx};
use serde_json::{Value, json};
use std::collections::HashMap;

#[derive(Default)]
pub struct Shell {
    revision: u64,
    request: u64,
    pub running: bool,
    pub outputs: HashMap<String, Output>,
}
#[derive(Default)]
pub struct Output {
    pub loading: bool,
    pub text: Option<String>,
    pub error: String,
}
#[derive(Clone)]
pub struct Job {
    revision: u64,
    request: u64,
    origin: String,
    session: String,
    cwd: String,
    submitted: String,
}
pub enum Done {
    Started(Job),
    Executed(Job, Result<(), String>),
    Output {
        revision: u64,
        key: String,
        path: String,
        result: Result<String, String>,
    },
    Downloaded(u64, Result<(), String>),
}
pub fn mode(s: &AppState) -> Option<(String, bool)> {
    if !s.images.items.is_empty() {
        return None;
    }
    let text = crate::composer::js_trim(&s.draft.text);
    let exclude = text.starts_with("!!");
    let command = text.strip_prefix(if exclude { "!!" } else { "!" })?;
    Some((crate::composer::js_trim(command).into(), exclude))
}
pub fn running(s: &AppState) -> bool {
    s.shell.revision == s.revision && s.shell.running
}
pub fn block(message: &Value) -> Value {
    json!({"type":"toolCall","toolCallId":format!("bash-{}",message["timestamp"].as_u64().map(|v|v.to_string()).unwrap_or_default()),"toolName":if message["excludeFromContext"]==true{"bash (local)"}else{"bash"},"input":{"command":message["command"]}})
}
pub fn item(s: &AppState, index: usize) -> Value {
    let original = &s.messages[index];
    let expanded = s
        .tool_cards
        .expanded
        .contains(&crate::tool_calls::key(s, index, 0));
    let mut message = json!({"role":"bashExecution","command":original["command"],"output":if expanded{original["output"].as_str().unwrap_or("").to_owned()}else{original["output"].as_str().unwrap_or("").chars().take(1).collect::<String>()}});
    for name in ["timestamp", "exitCode", "cancelled", "excludeFromContext"] {
        if !original[name].is_null() {
            message[name] = original[name].clone();
        }
    }
    let mut item = json!({"index":index,"blockIndex":0,"expanded":expanded,"message":message});
    if expanded {
        if let Some(output) = s
            .shell
            .outputs
            .get(&crate::tool_calls::key(s, index, 0))
            .and_then(|o| o.text.as_ref())
        {
            item["fullOutput"] = output.clone().into();
        }
    }
    item
}
fn output_url(session: &str, path: &str) -> String {
    format!(
        "/api/agent/{}/bash-output?path={}",
        encode_path(session),
        encode_path(path)
    )
}
impl AppState {
    pub fn run_shell(&mut self) -> bool {
        let Some((command, exclude)) = mode(self) else {
            return false;
        };
        if command.is_empty()
            || self.phase != Phase::Idle
            || self.client.is_none()
            || self.actions.busy.is_some()
            || self.tools.switching
            || self.images.pending > 0
        {
            return true;
        }
        self.cancel_subscription();
        self.shell.request += 1;
        self.shell.revision = self.revision;
        self.shell.running = true;
        let job = Job {
            revision: self.revision,
            request: self.shell.request,
            origin: self.selected.clone(),
            session: self.selected.clone(),
            cwd: self.cwd.text.clone(),
            submitted: format!("{}{}", if exclude { "!!" } else { "!" }, command),
        };
        let inspection = !self.startup.promoted;
        let (startup, body) = self.startup_request();
        self.draft = TextEdit::new("");
        self.draft.focused = true;
        self.composer.dismiss();
        self.messages.push(json!({"role":"bashExecution","command":command,"output":"","excludeFromContext":exclude,"nativeShell":job.request}));
        self.entry_ids.resize(self.messages.len(), String::new());
        self.tool_cards.dirty = true;
        self.phase = Phase::Running;
        self.stream.submissions += 1;
        self.notice = crate::i18n::t("chat.runningCommand");
        let mut fallback = job.clone();
        if !self.reserve_initial(move |client, emitter| {
            let mut job = job;
            let result = (|| -> Result<(), String> {
                if job.session.is_empty() || inspection {
                    job.session = crate::session_startup::ensure(&client, &startup, body)?;
                } else {
                    client.http(
                        &format!("/api/agent/{}", job.session),
                        Some(json!({"type":"ensure_session"})),
                    )?;
                }
                emitter.send(Event::Shell(Done::Started(job.clone())));
                let (status, value) = client.http_prompt_response(
                    &format!("/api/agent/{}", job.session),
                    json!({"type":"bash","command":command,"excludeFromContext":exclude}),
                )?;
                if status >= 400 || value["success"] == false {
                    return Err(value["error"].as_str().unwrap_or("Command failed").into());
                }
                Ok(())
            })();
            emitter.send(Event::Shell(Done::Executed(job, result)));
        }) {
            fallback.session = self.selected.clone();
            self.shell_done(Done::Executed(
                fallback,
                Err("message.operationFailed".into()),
            ));
        }
        true
    }
    pub fn shell_done(&mut self, done: Done) {
        match done {
            Done::Started(job)
                if job.revision == self.revision && job.request == self.shell.request =>
            {
                self.selected = job.session;
                self.startup_ready();
                self.startup.promoted = true;
                self.notice = crate::i18n::t("chat.runningCommand");
            }
            Done::Executed(job, result) => {
                let current = job.revision == self.revision && job.request == self.shell.request;
                if current {
                    self.stream.submissions = self.stream.submissions.saturating_sub(1);
                    self.shell.running = false;
                    let mut kept = Vec::new();
                    let mut ids = Vec::new();
                    for (index, message) in
                        std::mem::take(&mut self.messages).into_iter().enumerate()
                    {
                        if message["nativeShell"].as_u64() != Some(job.request) {
                            kept.push(message);
                            ids.push(self.entry_ids.get(index).cloned().unwrap_or_default());
                        }
                    }
                    self.messages = kept;
                    self.entry_ids = ids;
                    self.tool_cards.dirty = true;
                    match &result {
                        Ok(()) => {
                            self.phase = Phase::Idle;
                            self.notice.clear();
                            self.load_idle_history();
                        }
                        Err(error) => {
                            self.notice = error.clone();
                            if self.selected.is_empty() {
                                self.phase = Phase::Idle;
                            } else {
                                self.stream_settled();
                            }
                        }
                    }
                }
                if result.is_err() {
                    let visible =
                        current || (!job.session.is_empty() && job.session == self.selected);
                    let target = if visible {
                        &mut self.draft
                    } else if !job.origin.is_empty() {
                        self.drafts.entry(job.origin).or_default()
                    } else if !job.session.is_empty() {
                        self.drafts.entry(job.session).or_default()
                    } else {
                        &mut self
                            .worktrees
                            .drafts
                            .entry(crate::worktrees::path_key(&job.cwd))
                            .or_default()
                            .0
                    };
                    let text = if target.text.is_empty() {
                        job.submitted
                    } else {
                        format!("{}\n\n{}", job.submitted, target.text)
                    };
                    *target = TextEdit::new(&text);
                }
                self.refresh();
            }
            Done::Output {
                revision,
                key,
                path,
                result,
            } if revision == self.revision
                && self.messages.iter().enumerate().any(|(i, m)| {
                    crate::tool_calls::key(self, i, 0) == key && m["fullOutputPath"] == path
                }) =>
            {
                let output = self.shell.outputs.entry(key).or_default();
                output.loading = false;
                match result {
                    Ok(text) => {
                        output.text = Some(text);
                        output.error.clear();
                    }
                    Err(error) => output.error = error,
                }
                self.tool_cards.dirty = true;
            }
            Done::Downloaded(revision, Err(error)) if revision == self.revision => {
                self.notice = error
            }
            _ => {}
        }
    }
    pub fn shell_runtime(&mut self, value: &Value) {
        self.shell.revision = self.revision;
        self.shell.running = value["isBashRunning"] == true;
    }
    pub fn load_shell_output(&mut self, index: usize) {
        let Some(path) = self
            .messages
            .get(index)
            .and_then(|m| m["fullOutputPath"].as_str())
            .map(str::to_owned)
        else {
            return;
        };
        let key = crate::tool_calls::key(self, index, 0);
        let output = self.shell.outputs.entry(key.clone()).or_default();
        if output.loading {
            return;
        }
        output.loading = true;
        output.error.clear();
        let revision = self.revision;
        let session = self.selected.clone();
        self.worker(move |client, emitter| {
            let result = client
                .http(&output_url(&session, &path), None)
                .and_then(|value| {
                    if value["success"] == true {
                        value["data"]["output"]
                            .as_str()
                            .map(str::to_owned)
                            .ok_or("Invalid command output".into())
                    } else {
                        Err(value["error"]
                            .as_str()
                            .unwrap_or("Full output unavailable")
                            .into())
                    }
                });
            emitter.send(Event::Shell(Done::Output {
                revision,
                key,
                path,
                result,
            }));
        });
    }
    pub fn download_shell_output(&mut self, index: usize, tx: &mut Tx) {
        let Some(path) = self
            .messages
            .get(index)
            .and_then(|m| m["fullOutputPath"].as_str())
            .map(str::to_owned)
        else {
            return;
        };
        let session = self.selected.clone();
        let revision = self.revision;
        tx.save_file(rune::FileDialogOptions{file_name:Some("bash-output.log".into()),..Default::default()},move|s:&mut AppState,answer,_|match answer{
            Ok(Some(destination))=>s.worker(move|client,emitter|{
                let result=(||->Result<(),String>{
                    use std::io::Write;
                    static NEXT:std::sync::atomic::AtomicU64=std::sync::atomic::AtomicU64::new(1);
                    let serial=NEXT.fetch_add(1,std::sync::atomic::Ordering::Relaxed);
                    let stream=format!("shell-output-{}-{revision}-{serial}",client.pid());
                    let temporary=destination.with_extension(format!("pi-shell-{}-{revision}-{serial}.tmp",std::process::id()));
                    let mut created=false;
                    let result=(||->Result<(),String>{
                        let response=client.call("http.request",json!({"method":"GET","url":format!("{}&download=1",output_url(&session,&path)),"streamId":stream}))?;
                        if response["status"]!=200{return Err("Full output unavailable".into());}
                        let mut file=std::fs::OpenOptions::new().create_new(true).write(true).open(&temporary).map_err(|e|e.to_string())?;
                        created=true;
                        if response["streamed"]==true{loop{let chunk=client.call("http.pull",json!({"streamId":stream}))?;if chunk["done"]==true{break;}file.write_all(&crate::bridge::decode(&chunk["chunkBase64"])?).map_err(|e|e.to_string())?;}}
                        else{file.write_all(&crate::bridge::decode(&response["bodyBase64"])?).map_err(|e|e.to_string())?;}
                        file.sync_all().map_err(|e|e.to_string())?;drop(file);
                        std::fs::rename(&temporary,&destination).map_err(|e|e.to_string())
                    })();
                    client.cancel_stream(&stream);if result.is_err()&&created{let _=std::fs::remove_file(&temporary);}result
                })();emitter.send(Event::Shell(Done::Downloaded(revision,result)));
            }),
            Err(error)=>s.notice=error.to_string(),_=>{}
        });
    }
}
#[cfg(test)]
#[path = "chat_shell_tests.rs"]
mod tests;
