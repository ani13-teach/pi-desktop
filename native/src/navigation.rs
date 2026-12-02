use crate::{
    settings::Section,
    state::{AppState, Event},
};
use rune::Tx;
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

#[derive(Default)]
struct WriteState {
    section: Option<String>,
    selections: HashMap<String, String>,
}
#[derive(Default)]
pub struct Navigation {
    pub section: Option<String>,
    pub selections: HashMap<String, String>,
    version: u64,
    pending: Option<u64>,
    dirty: bool,
    deadline: Option<Instant>,
    write: Arc<Mutex<WriteState>>,
}
fn selection_key(section: Section, cwd: &str) -> Option<String> {
    if section == Section::General {
        return None;
    }
    if section == Section::Models {
        return Some("models".into());
    }
    if cwd.is_empty() {
        return None;
    }
    Some(serde_json::to_string(&[section.key(), cwd]).unwrap())
}
impl Navigation {
    pub fn parse(value: &Value) -> Self {
        Self {
            section: value["section"]
                .as_str()
                .filter(|value| value.len() < 80)
                .map(str::to_owned),
            selections: value["selections"]
                .as_object()
                .into_iter()
                .flatten()
                .filter_map(|(key, value)| {
                    value
                        .as_str()
                        .filter(|value| !value.is_empty())
                        .map(|value| (key.clone(), value.to_owned()))
                })
                .collect(),
            ..Default::default()
        }
    }
    pub fn section(&self) -> Section {
        match self.section.as_deref() {
            Some("models") => Section::Models,
            Some("skills") => Section::Skills,
            Some("agents") => Section::Agents,
            Some("plugins") => Section::Plugins,
            Some("mcp") => Section::Mcp,
            Some("automode") => Section::Automode,
            _ => Section::General,
        }
    }
    pub fn selection(&self, section: Section, cwd: &str) -> Option<&str> {
        selection_key(section, cwd)
            .and_then(|key| self.selections.get(&key))
            .map(String::as_str)
    }
    fn changed(&mut self) {
        self.version += 1;
        self.dirty = true;
        self.deadline = Some(Instant::now() + Duration::from_millis(250));
    }
    pub fn set_section(&mut self, section: Section) {
        if self.section.as_deref() != Some(section.key()) {
            self.section = Some(section.key().into());
            self.changed();
        }
    }
    pub fn set_selection(&mut self, section: Section, cwd: &str, value: &str) {
        if value.is_empty() {
            return;
        }
        let Some(key) = selection_key(section, cwd) else {
            return;
        };
        if self
            .selections
            .get(&key)
            .is_none_or(|current| current != value)
        {
            self.selections.insert(key, value.into());
            self.changed();
        }
    }
    pub fn saved(&mut self, version: u64, result: Result<(), String>) {
        if self.pending != Some(version) {
            return;
        }
        self.pending = None;
        match result {
            Ok(()) => {
                if version == self.version {
                    self.dirty = false;
                    self.deadline = None;
                }
            }
            Err(error) => {
                eprintln!("[settings-navigation] {error}");
                self.deadline = Some(Instant::now() + Duration::from_secs(5));
            }
        }
    }
}
impl AppState {
    pub fn reopen_settings(&mut self) {
        let early = self.client.is_none();
        self.show_settings(self.navigation.section());
        if early && self.settings_open {
            self.settings.restore_on_boot = true;
        }
    }
    pub fn restore_settings_selection(&mut self, value: &Value) {
        let Some(target) = self
            .navigation
            .selection(self.settings.section, &self.cwd.text)
            .map(str::to_owned)
        else {
            return;
        };
        match self.settings.section {
            Section::Skills => {
                if value["skills"]
                    .as_array()
                    .is_some_and(|items| items.iter().any(|item| item["filePath"] == target))
                {
                    self.skills.selected = target;
                }
            }
            Section::Plugins => self.plugins.restore_selection(value, &target),
            _ => {}
        }
    }
    pub(crate) fn capture_navigation(&mut self) {
        if self.settings_open && !self.settings.loading {
            match self.settings.section {
                Section::Skills => self.navigation.set_selection(
                    Section::Skills,
                    &self.cwd.text,
                    &self.skills.selected,
                ),
                Section::Models => {
                    if !self.models_config.selection.is_null() {
                        self.navigation.set_selection(
                            Section::Models,
                            &self.cwd.text,
                            &self.models_config.selection.to_string(),
                        );
                    }
                }
                Section::Mcp => {
                    let name = self.mcp.selected();
                    if !name.is_empty() {
                        self.navigation.set_selection(Section::Mcp,&self.cwd.text,&serde_json::json!({"scope":self.mcp.scope,"name":name,"runtime":!self.mcp.runtime.is_empty()}).to_string());
                    }
                }
                Section::Agents => self.navigation.set_selection(
                    Section::Agents,
                    &self.cwd.text,
                    &self.agents.selected,
                ),
                Section::Plugins => self.navigation.set_selection(
                    Section::Plugins,
                    &self.cwd.text,
                    &self.plugins.selected,
                ),
                _ => {}
            }
        }
    }
    pub fn flush_navigation(&mut self) {
        self.capture_navigation();
        if !self.navigation.dirty {
            return;
        }
        let Some(path) = self.preferences_path.as_ref() else {
            return;
        };
        let mut state = self
            .navigation
            .write
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        state.section = self.navigation.section.clone();
        state.selections = self.navigation.selections.clone();
        if let Err(error) =
            crate::preferences::save_navigation(path, state.section.as_deref(), &state.selections)
        {
            eprintln!("[settings-navigation] {error}");
        }
    }
    pub fn navigation_tick(&mut self, tx: &mut Tx) -> bool {
        self.capture_navigation();
        if !self.navigation.dirty || self.navigation.pending.is_some() {
            return false;
        }
        let Some(path) = self.preferences_path.clone() else {
            return false;
        };
        if let Some(delay) = self
            .navigation
            .deadline
            .and_then(|deadline| deadline.checked_duration_since(Instant::now()))
        {
            tx.wake_after(delay);
            return false;
        }
        let Some(emitter) = self.emitter.clone() else {
            return false;
        };
        let version = self.navigation.version;
        self.navigation.pending = Some(version);
        let write = self.navigation.write.clone();
        {
            let mut state = write.lock().unwrap_or_else(|error| error.into_inner());
            state.section = self.navigation.section.clone();
            state.selections = self.navigation.selections.clone();
        }
        std::thread::spawn(move || {
            let state = write.lock().unwrap_or_else(|error| error.into_inner());
            let result = crate::preferences::save_navigation(
                &path,
                state.section.as_deref(),
                &state.selections,
            );
            drop(state);
            emitter.send(Event::NavigationSaved(version, result));
        });
        false
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn navigation_follows_original_project_keys_and_ignores_unknown_sections() {
        let mut state = Navigation::parse(
            &json!({"section":"plugins","selections":{"[\"skills\",\"C:/中文项目\"]":"C:/a/SKILL.md","models":"provider"}}),
        );
        assert_eq!(state.section(), Section::Plugins);
        assert_eq!(
            state.selection(Section::Skills, "C:/中文项目"),
            Some("C:/a/SKILL.md")
        );
        assert_eq!(state.selection(Section::Skills, "C:/other"), None);
        assert_eq!(
            state.selection(Section::Models, "C:/other"),
            Some("provider")
        );
        state.set_selection(Section::Skills, "C:/other", "C:/b/SKILL.md");
        assert_eq!(state.selections.len(), 3);
        assert!(state.dirty);
        assert_eq!(
            Navigation::parse(&json!({"section":"future"})).section(),
            Section::General
        );
    }
    #[test]
    fn late_save_does_not_clear_new_selection_and_failure_remains_retryable() {
        let mut state = Navigation::default();
        state.set_section(Section::Plugins);
        let old = state.version;
        state.pending = Some(old);
        state.set_section(Section::Skills);
        state.saved(old, Ok(()));
        assert!(state.dirty && state.pending.is_none());
        state.pending = Some(state.version);
        state.saved(state.version, Err("disk failure".into()));
        assert!(state.dirty && state.deadline.is_some());
        state.pending = Some(state.version);
        state.saved(state.version, Ok(()));
        assert!(!state.dirty);
    }
}
