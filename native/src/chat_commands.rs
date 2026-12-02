use crate::{
    bridge::Client,
    i18n::t as tr,
    state::{AppState, Event, Phase},
};
use rune::{TextEdit, Tx};
use serde_json::{Value, json};
#[derive(Clone, Debug, PartialEq)]
enum Command {
    Compact(String),
    Reload,
    Name(String),
    Session,
    Copy,
    Clone,
}
impl Command {
    fn parse(text: &str) -> Option<Self> {
        let text = text.trim().strip_prefix('/')?;
        let (name, args) = text
            .find(char::is_whitespace)
            .map(|at| (&text[..at], text[at..].trim()))
            .unwrap_or((text, ""));
        Some(match name {
            "compact" => Self::Compact(args.into()),
            "reload" => Self::Reload,
            "name" => Self::Name(args.into()),
            "session" => Self::Session,
            "copy" => Self::Copy,
            "clone" => Self::Clone,
            _ => return None,
        })
    }
    fn read_only(&self) -> bool {
        matches!(self, Self::Session | Self::Copy)
    }
    fn notice(&self) -> &'static str {
        match self {
            Self::Compact(_) => "message.compacted",
            Self::Reload => "message.reloaded",
            Self::Name(_) => "message.renamed",
            Self::Clone => "message.cloned",
            Self::Copy => "message.copied",
            Self::Session => "message.commandCompleted",
        }
    }
}
#[derive(Default)]
pub struct Commands {
    pub busy: bool,
    request: u64,
    revision: u64,
    clipboard: Option<(u64, u64, String, String)>,
    after_load: Option<String>,
    renamed_to: String,
}
pub enum Changed {
    Ready {
        request: u64,
        revision: u64,
        session: String,
    },
    Done(Done),
}
pub struct Done {
    request: u64,
    revision: u64,
    submitted: String,
    command: Command,
    result: Result<Value, String>,
}
fn local_message(client: &Client, message: &str, locale: &str) -> String {
    client
        .call(
            "native.composer-ui",
            json!({"operation":"message","message":message,"locale":locale}),
        )
        .ok()
        .and_then(|value| value["text"].as_str().map(str::to_owned))
        .unwrap_or_else(|| crate::i18n::translate(locale, "message.operationFailed"))
}
fn finish_input(state: &mut AppState, submitted: &str) {
    if state.draft.text.trim() == submitted && state.images.items.is_empty() {
        state.draft = TextEdit::new("");
        state.draft.focused = true;
        state.composer.dismiss();
    }
}
impl AppState {
    pub fn run_builtin(&mut self) -> bool {
        if self.commands.busy {
            return true;
        }
        if !self.images.items.is_empty()
            || self.images.pending > 0
            || self.client.is_none()
            || self.phase == Phase::Loading
        {
            return false;
        }
        let submitted = self.draft.text.trim().to_owned();
        let Some(command) = Command::parse(&submitted) else {
            return false;
        };
        if self.phase == Phase::Running && !command.read_only() {
            return false;
        }
        if matches!(command,Command::Compact(_)){self.feedback_event(&json!({"type":"compaction_start"}));}
        self.commands.request += 1;
        self.commands.busy = true;
        self.commands.revision = self.revision;
        self.composer.dismiss();
        let request = self.commands.request;
        let revision = self.revision;
        let session = self.selected.clone();
        let leaf = self.active_leaf.clone();
        let inspection = !self.startup.promoted;
        let (startup, startup_body) = self.startup_request();
        let locale = self.preferences.locale.clone();
        self.worker(move |client, emitter| {
            let result = (|| -> Result<Value, String> {
                let id = if session.is_empty() || inspection {
                    crate::session_startup::ensure(&client, &startup, startup_body)?
                } else {
                    session
                };
                emitter.send(Event::ChatCommand(Changed::Ready {
                    request,
                    revision,
                    session: id.clone(),
                }));
                let body = match &command {
                    Command::Compact(instructions) => {
                        let mut value = json!({"type":"compact"});
                        if !instructions.is_empty() {
                            value["customInstructions"] = instructions.clone().into();
                        }
                        value
                    }
                    Command::Reload => json!({"type":"reload"}),
                    Command::Name(name) => {
                        if name.is_empty() {
                            return Err("Usage: /name <name>".into());
                        }
                        json!({"type":"set_session_name","name":name})
                    }
                    Command::Session => json!({"type":"get_session_stats"}),
                    Command::Copy => json!({"type":"get_last_assistant_text"}),
                    Command::Clone => json!({"type":"clone","leafId":leaf}),
                };
                let result = client.http(&format!("/api/agent/{id}"), Some(body))?["data"].clone();
                if command == Command::Copy && result["text"].as_str().unwrap_or("").is_empty() {
                    return Err("No assistant message to copy".into());
                }
                if command == Command::Clone
                    && (result["cancelled"] == true
                        || result["newSessionId"].as_str().is_none_or(str::is_empty))
                {
                    return Err("Cannot clone an empty or unsaved session".into());
                }
                Ok(result)
            })()
            .map_err(|error| local_message(&client, &error, &locale));
            emitter.send(Event::ChatCommand(Changed::Done(Done {
                request,
                revision,
                submitted,
                command,
                result,
            })));
        });
        true
    }
    pub fn chat_command_done(&mut self, event: Changed) {
        match event {
            Changed::Ready {
                request,
                revision,
                session,
            } if request == self.commands.request && revision == self.revision => {
                if self.selected.is_empty() || !self.startup.promoted {
                    self.selected = session;
                }
                self.startup_ready();
            }
            Changed::Done(done)
                if done.request == self.commands.request && done.revision == self.revision =>
            {
                match done.result {
                    Err(error) => {
                        if matches!(done.command,Command::Compact(_)){self.feedback.finish(Value::Null,Some(&error),false,"manual");}
                        self.commands.busy = false;
                        self.notice = error;
                    }
                    Ok(value) => {
                        if matches!(done.command,Command::Compact(_)){self.feedback.finish(value.clone(),None,value["aborted"]==true,"manual");}
                        if done.command == Command::Copy {
                            self.commands.clipboard = Some((
                                done.request,
                                done.revision,
                                value["text"].as_str().unwrap_or("").into(),
                                done.submitted,
                            ));
                            return;
                        }
                        self.commands.busy = false;
                        finish_input(self, &done.submitted);
                        let notice = done.command.notice().to_owned();
                        if let Command::Name(name) = &done.command {
                            self.commands.renamed_to = name.clone();
                        }
                        match done.command {
                            Command::Session => {
                                self.open_session_info(value);
                            }
                            Command::Clone => {
                                if let Some(id) = value["newSessionId"].as_str() {
                                    self.select(id.into());
                                    self.commands.revision = self.revision;
                                    self.commands.busy = true;
                                    self.commands.after_load = Some(notice);
                                    self.worker(|client, emitter| {
                                        emitter.send(Event::Sessions(
                                            client.http("/api/sessions", None),
                                        ))
                                    });
                                }
                            }
                            Command::Name(_) | Command::Reload | Command::Compact(_) => {
                                if matches!(done.command, Command::Reload) {
                                    self.reload_models();
                                }
                                self.commands.after_load = Some(notice);
                                self.commands.busy = true;
                                self.phase = Phase::Loading;
                                self.load_history(self.selected.clone());
                                self.worker(|client, emitter| {
                                    emitter
                                        .send(Event::Sessions(client.http("/api/sessions", None)))
                                });
                            }
                            _ => {}
                        }
                    }
                }
            }
            _ => {}
        }
    }
    pub fn restore_chat_command_notice(&mut self, success: bool) {
        if let Some(notice) = self.commands.after_load.take() {
            self.commands.busy = false;
            if success {
                self.notice = notice;
            }
        }
    }
    pub fn composer_notice(&self) -> String {
        let text = tr(&self.notice);
        if self.notice == "message.renamed" {
            text.replace("{name}", &self.commands.renamed_to)
        } else {
            text
        }
    }
    pub fn chat_commands_tick(&mut self, tx: &mut Tx) -> bool {
        if self.commands.revision != self.revision {
            let request = self.commands.request + 1;
            self.commands = Commands {
                request,
                revision: self.revision,
                ..Default::default()
            };
        }
        if let Some((request, revision, text, submitted)) = self.commands.clipboard.take() {
            tx.copy_then(
                crate::platform::clipboard_text(&text),
                move |state: &mut AppState, result, _| {
                    if request != state.commands.request || revision != state.revision {
                        return;
                    }
                    state.commands.busy = false;
                    if result.is_ok() {
                        finish_input(state, &submitted);
                        state.notice = "message.copied".into();
                    } else {
                        state.notice = "message.operationFailed".into();
                    }
                },
            );
            return true;
        }
        false
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn builtin_commands_keep_case_and_arguments_and_readonly_limits() {
        assert_eq!(
            Command::parse(" /name 中文 会话 "),
            Some(Command::Name("中文 会话".into()))
        );
        assert_eq!(
            Command::parse("/compact extra\nnotes"),
            Some(Command::Compact("extra\nnotes".into()))
        );
        assert_eq!(Command::parse("/copy"), Some(Command::Copy));
        assert!(Command::Copy.read_only() && Command::Session.read_only());
        assert!(!Command::Reload.read_only());
        for text in ["/COPY", "ordinary", "/custom", "/copying"] {
            assert!(Command::parse(text).is_none());
        }
    }
    #[test]
    fn completed_command_preserves_changed_text_and_clears_unchanged_input() {
        let mut state = AppState::new();
        state.draft = TextEdit::new("new draft");
        finish_input(&mut state, "/copy");
        assert_eq!(state.draft.text, "new draft");
        state.draft = TextEdit::new(" /copy ");
        finish_input(&mut state, "/copy");
        assert_eq!(state.draft.text, "");
    }
    #[test]
    fn stale_command_completion_cannot_clear_current_input_or_open_a_panel() {
        let mut state = AppState::new();
        state.draft = TextEdit::new("/session");
        state.commands.request = 4;
        state.chat_command_done(Changed::Done(Done {
            request: 3,
            revision: state.revision,
            submitted: "/session".into(),
            command: Command::Session,
            result: Ok(json!({"sessionId":"old"})),
        }));
        assert_eq!(state.draft.text, "/session");
        assert!(state.inspection.active.is_none());
    }
}
