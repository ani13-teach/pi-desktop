use crate::state::{AppState, Emitter, Event};
use rune::{Key, KeyEvent, TextEdit, Tx};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    thread,
    time::{Duration, Instant},
};
#[cfg(test)]
#[path = "custom_ui_tests.rs"]
mod tests;
#[derive(Default)]
pub struct CustomUi {
    pub request: Option<Value>,
    pub collapsed: bool,
    pub input: TextEdit,
    pub display: Value,
    pub summary: String,
    pub focus: bool,
    pub error: bool,
    epoch: u64,
    version: u64,
    working: Option<u64>,
    due: Option<Instant>,
    sending: bool,
    queue: VecDeque<String>,
    pub pending_title: Option<String>,
    pub editor_focus: bool,
}
pub enum Done {
    Display(u64, u64, String, u64, Result<Value, String>),
    Input(u64, u64, String, Result<Value, String>),
}
fn id(custom: &CustomUi) -> String {
    custom
        .request
        .as_ref()
        .and_then(|v| v["id"].as_str())
        .unwrap_or("")
        .into()
}
fn send(
    emitter: Emitter,
    client: std::sync::Arc<crate::bridge::Client>,
    revision: u64,
    selected: String,
    epoch: u64,
    request: String,
    data: String,
) {
    thread::spawn(move || {
        let result = client.http(
            &format!("/api/agent/{selected}"),
            Some(json!({"type":"extension_ui_input","id":request,"data":data})),
        );
        emitter.send(Event::CustomUi(Done::Input(
            revision, epoch, selected, result,
        )));
    });
}
impl AppState {
    pub fn receive_custom_ui(&mut self, event: Value) {
        let same = self
            .custom_ui
            .request
            .as_ref()
            .is_some_and(|old| old["id"] == event["id"]);
        if event["closed"] == true {
            if same {
                self.custom_ui.epoch += 1;
                self.custom_ui.request = None;
                self.custom_ui.queue.clear();
                self.custom_ui.sending = false;
                self.custom_ui.working = None;
            }
            return;
        }
        if !event["id"].is_string()
            || !event["lines"]
                .as_array()
                .is_some_and(|lines| lines.iter().all(Value::is_string))
        {
            return;
        }
        if !same {
            let title = self.custom_ui.pending_title.take();
            let epoch = self.custom_ui.epoch + 1;
            self.custom_ui = CustomUi {
                epoch,
                pending_title: title,
                ..Default::default()
            };
        }
        self.custom_ui.request = Some(event);
        self.custom_ui.version += 1;
        self.custom_ui
            .due
            .get_or_insert(Instant::now() + Duration::from_millis(40));
    }
    pub fn custom_input(&mut self, data: String) {
        if self.custom_ui.request.is_none() || data.is_empty() {
            return;
        }
        self.custom_ui.queue.push_back(data);
    }
    pub fn custom_text(&mut self) {
        if self.custom_ui.input.is_composing() {
            return;
        }
        let text = self.custom_ui.input.text.clone();
        self.custom_ui.input.replace_text("");
        self.custom_input(text);
    }
    pub fn custom_done(&mut self, event: Done) {
        match event {
            Done::Display(revision, epoch, request, version, result)
                if self.revision == revision
                    && self.custom_ui.epoch == epoch
                    && id(&self.custom_ui) == request
                    && self.custom_ui.working == Some(version) =>
            {
                self.custom_ui.working = None;
                if version == self.custom_ui.version {
                    match result {
                        Ok(value) => {
                            self.custom_ui.display = value["display"].clone();
                            self.custom_ui.summary = value["summary"].as_str().unwrap_or("").into();
                            self.custom_ui.due = None;
                        }
                        Err(_) => {
                            self.custom_ui.error = true;
                            self.custom_ui.due = Some(Instant::now() + Duration::from_secs(3));
                        }
                    }
                }
            }
            Done::Input(revision, epoch, selected, result)
                if self.revision == revision
                    && self.custom_ui.epoch == epoch
                    && self.selected == selected =>
            {
                self.custom_ui.sending = false;
                if result.is_err() {
                    self.custom_ui.error = true;
                }
            }
            _ => {}
        }
    }
    pub fn custom_tick(&mut self, tx: &mut Tx) -> bool {
        if self.custom_ui.editor_focus {
            tx.focus("composer", false);
            self.custom_ui.editor_focus = false;
        }
        if self.custom_ui.pending_title.take().is_some() {
            let name = std::path::Path::new(&self.cwd.text)
                .file_name()
                .and_then(|name| name.to_str())
                .filter(|name| !name.is_empty());
            tx.set_title(
                name.map(|name| format!("{name} - {}",crate::branding::NAME))
                    .unwrap_or_else(|| crate::branding::NAME.into()),
            );
        }
        if self.custom_ui.request.is_none() {
            return false;
        }
        if self.custom_ui.focus
            && !self.custom_ui.collapsed
            && !self.settings_open
            && self.images.viewer.is_none()
        {
            tx.focus("custom-input", false);
            self.custom_ui.focus = false;
        }
        let (Some(client), Some(emitter)) = (self.client.clone(), self.emitter.clone()) else {
            return false;
        };
        if !self.custom_ui.sending {
            if let Some(data) = self.custom_ui.queue.pop_front() {
                self.custom_ui.sending = true;
                send(
                    emitter.clone(),
                    client.clone(),
                    self.revision,
                    self.selected.clone(),
                    self.custom_ui.epoch,
                    id(&self.custom_ui),
                    data,
                );
            }
        }
        if self.custom_ui.working.is_some() {
            return false;
        }
        if let Some(due) = self.custom_ui.due {
            if Instant::now() < due {
                tx.wake_after(due.saturating_duration_since(Instant::now()));
                return false;
            }
        } else {
            return false;
        }
        let revision = self.revision;
        let epoch = self.custom_ui.epoch;
        let version = self.custom_ui.version;
        let request = id(&self.custom_ui);
        let lines = self.custom_ui.request.as_ref().unwrap()["lines"].clone();
        self.custom_ui.working = Some(version);
        thread::spawn(move || {
            let result = client.call(
                "native.composer-ui",
                json!({"operation":"custom-display","lines":lines}),
            );
            emitter.send(Event::CustomUi(Done::Display(
                revision, epoch, request, version, result,
            )));
        });
        false
    }
    pub fn extension_editor_text(&mut self, value: &str) {
        let start = self
            .draft
            .anchor
            .min(self.draft.focus)
            .min(self.draft.text.len());
        let end = self
            .draft
            .anchor
            .max(self.draft.focus)
            .min(self.draft.text.len());
        if !self.draft.text.is_char_boundary(start) || !self.draft.text.is_char_boundary(end) {
            return;
        }
        let before = &self.draft.text[..start];
        let separator = if before.is_empty() || before.ends_with(' ') {
            ""
        } else {
            " "
        };
        let prefix = format!("{before}{separator}{value}");
        let text = format!("{prefix}{}", &self.draft.text[end..]);
        self.draft.replace_text(text);
        self.draft.set_selection(prefix.len(), prefix.len());
        self.composer.dismiss();
        self.custom_ui.focus = false;
        self.custom_ui.editor_focus = true;
    }
}
pub fn key_data(event: &KeyEvent) -> Option<String> {
    let m = event.mods;
    let key = &event.key;
    if m.logo {
        return None;
    }
    let letter = match key {
        Key::Command(c) => Some(c.to_string()),
        Key::Text(value) => Some(value.clone()),
        _ => None,
    };
    if m.ctrl && !m.alt {
        if let Some(letter) = &letter {
            if letter.eq_ignore_ascii_case("v") {
                return None;
            }
            if letter.len() == 1 {
                let c = letter.as_bytes()[0].to_ascii_uppercase();
                if (64..=95).contains(&c) {
                    return Some(char::from(c & 0x1f).to_string());
                }
                if c == b'?' {
                    return Some("\x7f".into());
                }
            }
        }
    }
    if m.alt && !m.ctrl {
        match key {
            Key::Backspace => return Some("\x1b\x7f".into()),
            Key::Left => return Some("\x1bb".into()),
            Key::Right => return Some("\x1bf".into()),
            Key::Up => return Some("\x1bp".into()),
            Key::Down => return Some("\x1bn".into()),
            Key::Text(value) if value.encode_utf16().count() == 1 => {
                return Some(format!("\x1b{value}"));
            }
            _ => {}
        }
    }
    Some(
        match key {
            Key::Enter => {
                if m.shift {
                    "\n"
                } else {
                    "\r"
                }
            }
            Key::Tab => {
                if m.shift {
                    "\x1b[Z"
                } else {
                    "\t"
                }
            }
            Key::Up => "\x1b[A",
            Key::Down => "\x1b[B",
            Key::Right => "\x1b[C",
            Key::Left => "\x1b[D",
            Key::Home => "\x1b[H",
            Key::End => "\x1b[F",
            Key::Insert => "\x1b[2~",
            Key::Delete => "\x1b[3~",
            Key::PageUp => "\x1b[5~",
            Key::PageDown => "\x1b[6~",
            Key::Escape => "\x1b",
            Key::Backspace => "\x7f",
            _ => return None,
        }
        .into(),
    )
}
