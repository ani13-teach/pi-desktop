use crate::{
    bridge::encode_path,
    i18n::t as tr,
    state::{AppState, Event, Phase},
};
use rune::{El, Key, KeyEvent, ScrollSpec, TextEdit, TextStyle, Tx, col, icon, row, text};
use rune_kit::{Kit, Placement, popover};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
pub(crate) fn is_js_whitespace(c: char) -> bool {
    matches!(c, '\u{9}'..='\u{d}' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}
pub(crate) fn js_trim(text: &str) -> &str {
    text.trim_matches(is_js_whitespace)
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Menu {
    Slash,
    Files,
    History,
}
#[derive(Default)]
pub struct Composer {
    pub menu: Option<Menu>,
    pub items: Vec<Value>,
    pub active: usize,
    pub loading: bool,
    pub error: String,
    pub rect: [f32; 4],
    context: (u64, String),
    ticket: u64,
    observed: Option<(String, usize)>,
    due: Option<Instant>,
    composing: Option<Instant>,
    pub reveal: bool,
}
#[derive(Clone, Copy)]
pub enum Kind {
    Files,
    History,
    Insert,
}
pub struct Done {
    ticket: u64,
    revision: u64,
    cwd: String,
    text: String,
    focus: usize,
    kind: Kind,
    result: Result<Value, String>,
}
fn prefix(edit: &TextEdit) -> &str {
    &edit.text[..edit.range().0]
}
impl Composer {
    pub fn dismiss(&mut self) {
        self.ticket += 1;
        self.menu = None;
        self.items.clear();
        self.loading = false;
        self.due = None;
        self.error.clear();
    }
    fn current(&self, done: &Done, revision: u64, cwd: &str, edit: &TextEdit) -> bool {
        self.ticket == done.ticket
            && done.revision == revision
            && done.cwd == cwd
            && done.text == edit.text
            && done.focus == edit.range().0
    }
    fn step(&mut self, delta: isize) {
        let n = self.items.len();
        if n == 0 {
            return;
        }
        self.active = if self.menu == Some(Menu::Files) {
            (self.active as isize + delta).rem_euclid(n as isize) as usize
        } else {
            (self.active as isize + delta).clamp(0, n as isize - 1) as usize
        };
        self.reveal = true;
    }
}
impl AppState {
    pub fn composer_history(&mut self, tx: &mut Tx) {
        if self
            .messages
            .iter()
            .all(|message| message["role"] != "user")
        {
            return;
        }
        self.composer.dismiss();
        self.composer.menu = Some(Menu::History);
        self.composer.loading = true;
        let ticket = self.composer.ticket;
        let revision = self.revision;
        let cwd = self.cwd.text.clone();
        let text = self.draft.text.clone();
        let focus = self.draft.range().0;
        let messages: Vec<Value> = self
            .messages
            .iter()
            .filter(|message| message["role"] == "user")
            .map(|message| {
                let content = if let Some(blocks) = message["content"].as_array() {
                    Value::Array(
                        blocks
                            .iter()
                            .filter(|block| block["type"] == "text")
                            .cloned()
                            .collect(),
                    )
                } else {
                    message["content"].clone()
                };
                json!({"role":"user","content":content})
            })
            .collect();
        tx.focus("composer", false);
        self.composer.observed = Some((text.clone(), focus));
        self.worker(move |client, emitter| {
            let result = client.call(
                "native.composer-ui",
                json!({"operation":"history","messages":messages}),
            );
            emitter.send(Event::Composer(Done {
                ticket,
                revision,
                cwd,
                text,
                focus,
                kind: Kind::History,
                result,
            }));
        });
    }
    pub fn composer_apply(&mut self, index: usize, tx: &mut Tx) {
        let Some(item) = self.composer.items.get(index).cloned() else {
            return;
        };
        if self.composer.menu == Some(Menu::Slash) {
            self.slash_apply(index, tx);
            return;
        }
        if self.composer.menu == Some(Menu::History) {
            if let Some(value) = item.as_str() {
                self.draft = TextEdit::new(value);
                self.draft.focused = true;
                self.draft.set_selection(value.len(), value.len());
                self.composer.dismiss();
                self.composer.observed = Some((self.draft.text.clone(), self.draft.range().0));
                tx.focus("composer", false);
            }
            return;
        }
        self.composer.ticket += 1;
        let ticket = self.composer.ticket;
        let revision = self.revision;
        let cwd = self.cwd.text.clone();
        let text = self.draft.text.clone();
        let focus = self.draft.range().0;
        let before = prefix(&self.draft).to_owned();
        self.worker(move |client, emitter| {
            let result = client.call(
                "native.composer-ui",
                json!({"operation":"insert-file","text":text,"prefix":before,"entry":item}),
            );
            emitter.send(Event::Composer(Done {
                ticket,
                revision,
                cwd,
                text,
                focus,
                kind: Kind::Insert,
                result,
            }));
        });
        tx.focus("composer", false);
    }
    pub fn composer_done(&mut self, done: Done) {
        if !self
            .composer
            .current(&done, self.revision, &self.cwd.text, &self.draft)
        {
            return;
        }
        self.composer.loading = false;
        match done.result {
            Err(error) => {
                self.composer.error = error;
                self.composer.items.clear();
            }
            Ok(value) => {
                self.composer.error.clear();
                match done.kind {
                    Kind::Files => {
                        if value["query"].is_null() {
                            self.composer.dismiss();
                        } else {
                            self.composer.menu = Some(Menu::Files);
                            self.composer.items =
                                value["matches"].as_array().cloned().unwrap_or_default();
                            self.composer.active = 0;
                        }
                    }
                    Kind::History => {
                        self.composer.items =
                            value["history"].as_array().cloned().unwrap_or_default();
                        self.composer.active = self.composer.items.len().saturating_sub(1);
                        self.composer.reveal = true;
                        if self.composer.items.is_empty() {
                            self.composer.dismiss();
                        }
                    }
                    Kind::Insert => {
                        if let (Some(text), Some(cursor)) =
                            (value["text"].as_str(), value["cursorByte"].as_u64())
                        {
                            self.draft = TextEdit::new(text);
                            self.draft.focused = true;
                            self.draft.set_selection(cursor as usize, cursor as usize);
                            self.composer.dismiss();
                            self.composer.observed = None;
                        }
                    }
                }
            }
        }
    }
    pub fn composer_key(&mut self, key: &KeyEvent, tx: &mut Tx) -> bool {
        if self.draft.preedit().is_some() {
            self.composer.composing = Some(Instant::now());
            return false;
        }
        if key.key == Key::Enter
            && !key.mods.shift
            && self
                .composer
                .composing
                .is_some_and(|time| time.elapsed() < Duration::from_millis(100))
        {
            return true;
        }
        if self.composer.menu == Some(Menu::Slash) {
            if matches!(key.key, Key::Up | Key::Down | Key::Left | Key::Right) {
                self.slash_key(key.key.clone());
                return true;
            }
            if key.key == Key::Enter && !key.mods.shift && self.slash_exact() {
                self.composer.dismiss();
                self.send();
                return true;
            }
        }
        if self.composer.menu.is_some() {
            match key.key {
                Key::Down => {
                    self.composer.step(1);
                    return true;
                }
                Key::Up => {
                    self.composer.step(-1);
                    return true;
                }
                Key::Escape => {
                    self.composer.dismiss();
                    return true;
                }
                Key::Tab | Key::Enter
                    if (key.key == Key::Tab || !key.mods.shift)
                        && !self.composer.items.is_empty() =>
                {
                    self.composer_apply(self.composer.active, tx);
                    return true;
                }
                _ => {}
            }
        }
        if key.key == Key::Up
            && self.phase == Phase::Idle
            && self.draft.text.trim().is_empty()
            && self
                .messages
                .iter()
                .any(|message| message["role"] == "user")
        {
            self.composer_history(tx);
            return true;
        }
        if key.key == Key::Escape && self.phase == Phase::Running {
            self.abort();
            return true;
        }
        if key.key == Key::Enter && !key.mods.shift {
            if self.phase == Phase::Running && key.mods.alt {
                self.queue_submit("followUp");
            } else {
                self.send();
            }
            return true;
        }
        false
    }
    pub fn composer_tick(&mut self, tx: &mut Tx) -> bool {
        if self.draft.preedit().is_some() {
            self.composer.composing = Some(Instant::now());
        }
        let context = (self.revision, self.cwd.text.clone());
        if self.composer.context != context {
            let rect = self.composer.rect;
            self.composer = Composer {
                context,
                rect,
                ticket: self.composer.ticket + 1,
                ..Default::default()
            };
        }
        if self.settings_open
            || self.commands.busy
            || self.images.viewer.is_some()
            || self.picker.target.is_some()
            || self.thinking_open
        {
            if self.composer.menu.is_some() {
                self.composer.dismiss();
                return true;
            }
            return false;
        }
        if self.composer.reveal {
            self.composer.reveal = false;
            tx.scroll_into_view(format!("composer-item-{}", self.composer.active));
        }
        if !self.draft.focused {
            return false;
        }
        if self.draft.preedit().is_none() {
            if let Some(changed) = self.slash_tick() {
                return changed;
            }
        }
        let different =
            self.composer.observed.as_ref().is_none_or(|(text, focus)| {
                text != &self.draft.text || *focus != self.draft.range().0
            });
        let mut changed = false;
        if different {
            self.composer.dismiss();
            self.composer.observed = Some((self.draft.text.clone(), self.draft.range().0));
            if prefix(&self.draft).contains('@') && self.draft.preedit().is_none() {
                self.composer.due = Some(Instant::now() + Duration::from_millis(150));
            }
            changed = true;
        }
        if self.draft.preedit().is_some() {
            return changed;
        }
        if let Some(due) = self.composer.due {
            if due > Instant::now() {
                tx.wake_after(due.saturating_duration_since(Instant::now()));
                return changed;
            }
            self.composer.due = None;
            let ticket = self.composer.ticket;
            let revision = self.revision;
            let cwd = self.cwd.text.clone();
            let text = self.draft.text.clone();
            let focus = self.draft.range().0;
            let before = prefix(&self.draft).to_owned();
            self.composer.loading = true;
            self.composer.menu = Some(Menu::Files);
            self.worker(move |client, emitter| {
                let result = (|| {
                    let value = client.call(
                        "native.composer-ui",
                        json!({"operation":"files","prefix":before,"matches":[]}),
                    )?;
                    if value["query"].is_null() {
                        return Ok(value);
                    }
                    let query = value["query"]["query"].as_str().unwrap_or("");
                    let listing = client.http(
                        &format!(
                            "/api/file-index?cwd={}&q={}",
                            encode_path(&cwd),
                            encode_path(query)
                        ),
                        None,
                    )?;
                    let mut params = json!({"operation":"files","prefix":before});
                    if let Some(files) = listing.get("files") {
                        params["files"] = files.clone();
                    } else {
                        params["matches"] = listing["matches"].clone();
                    }
                    client.call("native.composer-ui", params)
                })();
                emitter.send(Event::Composer(Done {
                    ticket,
                    revision,
                    cwd,
                    text,
                    focus,
                    kind: Kind::Files,
                    result,
                }));
            });
            return true;
        }
        changed
    }
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    let Some(menu) = s.composer.menu else {
        return;
    };
    if s.settings_open || s.images.viewer.is_some() {
        return;
    }
    if menu == Menu::Slash {
        crate::slash::view(s, k, layers);
        return;
    }
    let mut list = col().w_full().padding(4.0);
    for (index, item) in s.composer.items.iter().enumerate() {
        let active = index == s.composer.active;
        let history = menu == Menu::History;
        let directory = item["isDir"] == true;
        let label = if history {
            item.as_str()
                .unwrap_or("")
                .split([' ', '\n', '\r', '\t', '\u{c}'])
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join(" ")
        } else {
            format!(
                "{}{}",
                item["path"].as_str().unwrap_or(""),
                if directory { "/" } else { "" }
            )
        };

        let mut option = row()
            .w_full()
            .min_h(30.0)
            .px(8.0)
            .py(if history { 7.0 } else { 6.0 })
            .gap(8.0)
            .items_start()
            .radius(6.0)
            .fill(if active {
                k.c.layer_03
            } else {
                rune::Color::TRANSPARENT
            })
            .hover_fill(if active {
                k.c.layer_03
            } else {
                rune::Color::TRANSPARENT
            })
            .on_pointer_move(move |s: &mut AppState, _| s.composer.active = index)
            .role("option")
            .checked(active)
            .hit()
            .preserve_focus_on_press(true)
            .on_press_tx(move |s: &mut AppState, tx| s.composer_apply(index, tx));
        option = if history {
            option.child(
                text((index + 1).to_string())
                    .font(TextStyle::new(11.0, 400.0))
                    .color(k.c.text_muted),
            )
        } else {
            option.child(
                icon(
                    if directory {
                        &crate::icons::FOLDER
                    } else {
                        &crate::icons::FILE
                    },
                    14.0,
                )
                .color(k.c.text_muted),
            )
        };
        let content = text(label)
            .font(if history {
                TextStyle::new(12.5, 400.0).lh(18.125)
            } else {
                TextStyle::new(12.5, 400.0).mono().lh(18.125)
            })
            .color(k.c.text_base)
            .grow(1.0)
            .min_w(0.0);
        list = list.child(
            option
                .child(if history {
                    content.wrap().max_lines(2)
                } else {
                    content.nowrap().truncate()
                })
                .key(format!("composer-item-{index}")),
        );
    }
    if s.composer.items.is_empty() {
        list = list.child(
            text(tr(if s.composer.loading {
                "chat.loadingFiles"
            } else {
                "chat.noMatchingFiles"
            }))
            .font(k.ty.small)
            .color(k.c.text_muted)
            .padding(10.0),
        );
    }
    let height = if menu == Menu::History {
        (s.workspace.viewport[1] * 0.44).min(360.0)
    } else {
        (s.workspace.viewport[1] * 0.48).min(400.0)
    };
    let title = if menu == Menu::History {
        tr("chat.inputHistory")
    } else if s.composer.loading {
        tr("chat.loadingFiles")
    } else {
        tr("chat.files")
            .replace(
                "{label}",
                &if s.composer.items.len() == 1 {
                    tr("chat.match")
                } else {
                    tr("chat.matches").replace("{count}", &s.composer.items.len().to_string())
                },
            )
            .replace("{hint}", "")
    };
    let surface = col()
        .w(s.composer.rect[2].max(180.0))
        .max_h(height)
        .min_h(0.0)
        .radius(8.0)
        .border(1.0, k.c.border_weak)
        .fill(k.c.bg_base)
        .clip_rounded(8.0)
        .shadow(-6.0, 20.0, rune::Color::BLACK.alpha(0.12))
        .role("listbox")
        .label(title.clone())
        .child(
            row()
                .w_full()
                .h(30.0)
                .px(10.0)
                .center_y()
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .child(if menu == Menu::History {
                    icon(&crate::icons::HISTORY, 14.0).color(k.c.text_muted)
                } else {
                    text(title)
                        .font(TextStyle::new(11.0, 400.0))
                        .color(k.c.text_muted)
                })
                .child(if menu == Menu::Files {
                    row().grow(1.0).justify_end().child(
                        text(tr("chat.tabEnter"))
                            .font(TextStyle::new(11.0, 400.0))
                            .color(k.c.text_muted),
                    )
                } else {
                    row()
                }),
        )
        .child(
            list.min_h(0.0)
                .shrink()
                .scroll(ScrollSpec::default())
                .key("composer-menu-scroll"),
        )
        .on_any_press(|s: &mut AppState, _, point, _| {
            let rect = s.composer.rect;
            let inside_input = point.window_x >= rect[0]
                && point.window_x <= rect[0] + rect[2]
                && point.window_y >= rect[1]
                && point.window_y <= rect[1] + rect[3];
            if !inside_input
                && (point.x < 0.0 || point.y < 0.0 || point.x > point.w || point.y > point.h)
            {
                s.composer.dismiss();
            }
        })
        .key("composer-menu");
    layers.push(popover::anchored(
        k,
        surface,
        "composer-anchor",
        Placement::TopStart,
        8.0,
    ));
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cursor_prefix_is_a_utf8_boundary() {
        let mut edit = TextEdit::new("中🙂 @file suffix");
        edit.focus = 2;
        assert_eq!(prefix(&edit), "");
        edit.set_selection("中🙂 @file".len(), "中🙂 @file".len());
        assert_eq!(prefix(&edit), "中🙂 @file");
    }
    #[test]
    fn files_cycle_and_history_clamps() {
        let mut composer = Composer {
            menu: Some(Menu::Files),
            items: vec![json!(1), json!(2)],
            ..Default::default()
        };
        composer.step(-1);
        assert_eq!(composer.active, 1);
        composer.step(1);
        assert_eq!(composer.active, 0);
        composer.menu = Some(Menu::History);
        composer.step(-1);
        assert_eq!(composer.active, 0);
        composer.step(5);
        assert_eq!(composer.active, 1);
    }
    #[test]
    fn stale_result_does_not_replace_new_draft() {
        let mut state = AppState::new();
        state.draft = TextEdit::new("new");
        state.composer.ticket = 8;
        let done = Done {
            ticket: 8,
            revision: state.revision,
            cwd: state.cwd.text.clone(),
            text: "old".into(),
            focus: 3,
            kind: Kind::Insert,
            result: Ok(json!({"text":"lost","cursorByte":4})),
        };
        state.composer_done(done);
        assert_eq!(state.draft.text, "new");
    }
}
