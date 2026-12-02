use crate::state::{AppState, Phase};
use rune::{Key, KeyEvent, Tx};
impl AppState {
    pub fn global_key_preview(&mut self, key: &KeyEvent, _: &mut Tx) -> bool {
        if matches!(&key.key, Key::Command('n')) || key.key == Key::Text("n".into()) {
            if !(key.mods.ctrl && key.mods.alt && !self.cwd.text.is_empty()) {
                return false;
            }

            let revision = self.revision;
            self.new_session();
            if self.revision != revision {
                self.draft.focused = true;
            }
            return true;
        }
        false
    }
    pub fn global_key(&mut self, key: &KeyEvent, _: &mut Tx) -> bool {
        if key.key == Key::Escape && self.phase == Phase::Running {
            self.abort();
            return true;
        }
        false
    }
}
#[cfg(test)]
#[path = "keyboard_tests.rs"]
mod tests;
