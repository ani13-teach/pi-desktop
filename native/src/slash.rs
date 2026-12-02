use crate::{
    bridge::encode_path,
    composer::Menu,
    i18n::t as tr,
    state::{AppState, Event, Phase},
};
use rune::{El, Key, ScrollSpec, TextEdit, TextStyle, Tx, col, row, text};
use rune_kit::{Kit, Placement, popover};
use serde_json::{Value, json};
use std::time::Duration;
#[derive(Default)]
pub struct Slash {
    context: (u64, String),
    epoch: u64,
    filter: u64,
    version: u64,
    observed: Option<(String, String, bool, u64)>,
    last_text: Option<String>,
    commands: Vec<Value>,
    dormancy: Value,
    pub groups: Vec<Value>,
    pub rects: Vec<[f32; 4]>,
    pub loading: bool,
}
pub enum Changed {
    Resources {
        epoch: u64,
        revision: u64,
        cwd: String,
        result: Result<(String, Vec<Value>, Value), String>,
    },
    Filter {
        request: u64,
        revision: u64,
        text: String,
        result: Result<Value, String>,
    },
}
pub fn query(text: &str) -> Option<&str> {
    text.strip_prefix('/')
        .filter(|value| !value.chars().any(crate::composer::is_js_whitespace))
}
fn next_index(rects: &[[f32; 4]], active: usize, len: usize, direction: Key) -> usize {
    if len == 0 {
        return 0;
    }
    let fallback = if matches!(direction, Key::Left | Key::Up) {
        active.saturating_sub(1)
    } else {
        (active + 1).min(len - 1)
    };
    if matches!(direction, Key::Left | Key::Right) {
        return fallback;
    }
    let Some(current) = rects.get(active).filter(|r| r[2] > 0.0) else {
        return fallback;
    };
    let x = current[0] + current[2] / 2.0;
    let y = current[1] + current[3] / 2.0;
    rects
        .iter()
        .take(len)
        .enumerate()
        .filter_map(|(index, rect)| {
            let dy = rect[1] + rect[3] / 2.0 - y;
            if index == active
                || rect[2] <= 0.0
                || if direction == Key::Down {
                    dy <= 4.0
                } else {
                    dy >= -4.0
                }
            {
                return None;
            }
            Some((
                index,
                dy.abs() * 1000.0 + (rect[0] + rect[2] / 2.0 - x).abs(),
            ))
        })
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|item| item.0)
        .unwrap_or(fallback)
}
impl AppState {
    pub fn slash_key(&mut self, key: Key) {
        self.composer.active = next_index(
            &self.slash.rects,
            self.composer.active,
            self.composer.items.len(),
            key,
        );
        self.composer.reveal = true;
    }
    pub fn slash_apply(&mut self, index: usize, tx: &mut Tx) {
        let Some(name) = self
            .composer
            .items
            .get(index)
            .and_then(|item| item["name"].as_str())
        else {
            return;
        };
        let value = format!("/{name} ");
        self.draft = TextEdit::new(&value);
        self.draft.focused = true;
        self.draft.set_selection(value.len(), value.len());
        self.composer.dismiss();
        tx.focus("composer", false);
    }
    pub fn slash_exact(&self) -> bool {
        self.composer
            .items
            .get(self.composer.active)
            .is_some_and(|item| {
                item["source"] == "builtin"
                    && self.draft.text.trim() == format!("/{}", item["name"].as_str().unwrap_or(""))
                    && (self.phase != Phase::Running || item["availableWhileStreaming"] == true)
            })
    }
    fn load_slash_resources(&mut self) {
        self.slash.epoch += 1;
        self.slash.loading = true;
        let epoch = self.slash.epoch;
        let revision = self.revision;
        let cwd = self.cwd.text.clone();
        let session = self.selected.clone();
        let inspection = !self.startup.promoted;
        let (slot, body) = self.startup_request();
        self.worker(move |client, emitter| {
            let result = (|| {
                let id = if session.is_empty() || inspection {
                    crate::session_startup::ensure(&client, &slot, body)?
                } else {
                    client.http_method_timeout(
                        "POST",
                        &format!("/api/agent/{session}"),
                        Some(json!({"type":"ensure_session"})),
                        Duration::from_secs(60),
                    )?;
                    session
                };
                let commands = client.http_method_timeout(
                    "POST",
                    &format!("/api/agent/{id}"),
                    Some(json!({"type":"get_commands"})),
                    Duration::from_secs(60),
                )?["data"]["commands"]
                    .as_array()
                    .cloned()
                    .unwrap_or_default();
                let mut dormancy = json!({});
                if let Ok(skills) =
                    client.http(&format!("/api/skills?cwd={}", encode_path(&cwd)), None)
                {
                    for skill in skills["skills"].as_array().into_iter().flatten() {
                        if let Some(name) = skill["name"].as_str() {
                            dormancy[name] = json!(skill["disableModelInvocation"] == true);
                        }
                    }
                }
                Ok((id, commands, dormancy))
            })();
            emitter.send(Event::Slash(Changed::Resources {
                epoch,
                revision,
                cwd,
                result,
            }));
        });
    }
    pub fn slash_done(&mut self, event: Changed) {
        match event {
            Changed::Resources {
                epoch,
                revision,
                cwd,
                result,
            } if revision == self.revision && cwd == self.cwd.text && epoch == self.slash.epoch => {
                self.slash.loading = false;
                match result {
                    Ok((id, commands, dormancy)) => {
                        if self.selected.is_empty() || !self.startup.promoted {
                            self.selected = id;
                        }
                        self.startup_ready();
                        self.slash.commands = commands;
                        self.slash.dormancy = dormancy;
                    }
                    Err(_) => {
                        self.slash.commands.clear();
                        self.slash.dormancy = json!({});
                    }
                }
                self.slash.version += 1;
            }
            Changed::Filter {
                request,
                revision,
                text,
                result,
            } if revision == self.revision
                && request == self.slash.filter
                && text == self.draft.text
                && self.composer.menu == Some(Menu::Slash) =>
            {
                if let Ok(value) = result {
                    self.composer.items = value["commands"].as_array().cloned().unwrap_or_default();
                    self.slash.groups = value["groups"].as_array().cloned().unwrap_or_default();
                    self.slash.rects.resize(self.composer.items.len(), [0.0; 4]);
                    self.composer.active = 0;
                    self.composer.reveal = true;
                }
            }
            _ => {}
        }
    }
    pub fn slash_tick(&mut self) -> Option<bool> {
        let context = (self.revision, self.cwd.text.clone());
        if self.slash.context != context {
            self.slash = Slash {
                context,
                epoch: self.slash.epoch + 1,
                filter: self.slash.filter + 1,
                dormancy: json!({}),
                ..Default::default()
            };
        }
        if query(&self.draft.text).is_none() {
            self.slash.last_text = None;
            self.slash.observed = None;
            if self.composer.menu == Some(Menu::Slash) {
                self.composer.dismiss();
            }
            return None;
        }
        let mut changed = false;
        if self.slash.last_text.as_ref() != Some(&self.draft.text) {
            let opening = self.composer.menu != Some(Menu::Slash);
            self.composer.dismiss();
            self.composer.menu = Some(Menu::Slash);
            self.slash.last_text = Some(self.draft.text.clone());
            if opening {
                self.load_slash_resources();
            }
            changed = true;
        }
        if self.composer.menu != Some(Menu::Slash) {
            return Some(changed);
        }
        let observed = (
            self.draft.text.clone(),
            self.preferences.locale.clone(),
            self.phase == Phase::Running,
            self.slash.version,
        );
        if self.slash.observed.as_ref() != Some(&observed) {
            self.slash.observed = Some(observed);
            self.slash.filter += 1;
            let request = self.slash.filter;
            let revision = self.revision;
            let text = self.draft.text.clone();
            let commands = self.slash.commands.clone();
            let dormancy = self.slash.dormancy.clone();
            let locale = self.preferences.locale.clone();
            let streaming = self.phase == Phase::Running;
            self.worker(move|client,emitter|{let result=client.call("native.composer-ui",json!({"operation":"slash","text":text,"commands":commands,"dormancy":dormancy,"locale":locale,"streaming":streaming}));emitter.send(Event::Slash(Changed::Filter{request,revision,text,result}));});
            changed = true;
        }
        Some(changed)
    }
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    let width = s.composer.rect[2].max(180.0);
    let mut list = col().w_full().padding(10.0);
    let columns = (((width - 22.0 + 8.0) / 228.0).floor() as usize).max(1);
    for group in &s.slash.groups {
        let source = group["source"].as_str().unwrap_or("");
        let items = group["items"].as_array().map(Vec::as_slice).unwrap_or(&[]);
        let title = tr(match source {
            "builtin" => "chat.builtIn",
            "extension" => "chat.extensions",
            "prompt" => "chat.prompts",
            _ => "chat.skills",
        });
        let header = row()
            .w_full()
            .pt(4.0)
            .pb(6.0)
            .fill(k.c.bg_base)
            .sticky_top(-10.0)
            .child(
                text(title)
                    .font(TextStyle::new(10.0, 600.0).lh(15.0))
                    .color(k.c.text_faint),
            )
            .child(
                row().grow(1.0).justify_end().child(
                    text(items.len().to_string())
                        .font(TextStyle::new(10.0, 500.0).mono().lh(15.0))
                        .color(k.c.text_faint),
                ),
            );
        let mut section = col().w_full().pb(12.0).child(header);
        let count = columns.min(items.len()).max(1);
        for (row_index, chunk) in items.chunks(count).enumerate() {
            if row_index > 0 {
                section = section.child(col().h(8.0));
            }
            let mut line = row().w_full().gap(8.0).items_stretch();
            for item in chunk {
                let index = item["index"].as_u64().unwrap_or(0) as usize;
                let command = &item["command"];
                let name = command["name"].as_str().unwrap_or("");
                let active = index == s.composer.active;
                let dormant = source == "skill"
                    && name
                        .strip_prefix("skill:")
                        .is_some_and(|name| s.slash.dormancy[name] == true);
                let mut label = row().w_full().gap(6.0).center_y().child(
                    text(format!("/{name}"))
                        .font(TextStyle::new(13.0, 400.0).mono().lh(19.5))
                        .color(if dormant {
                            k.c.text_faint
                        } else {
                            k.c.text_base
                        })
                        .wrap()
                        .shrink()
                        .min_w(0.0),
                );
                if dormant {
                    label = label.child(
                        text(tr("chat.dormant"))
                            .font(TextStyle::new(9.0, 400.0))
                            .color(k.c.text_faint)
                            .px(4.0)
                            .border(1.0, k.c.border_weak)
                            .radius(3.0),
                    );
                }
                let mut card = col()
                    .w((width - 22.0 - 8.0 * (count - 1) as f32) / count as f32)
                    .min_w(0.0)
                    .min_h(58.0)
                    .px(10.0)
                    .py(9.0)
                    .gap(4.0)
                    .justify_center()
                    .radius(7.0)
                    .border(
                        1.0,
                        if active {
                            k.c.text_accent
                        } else {
                            k.c.border_weak
                        },
                    )
                    .fill(if active { k.c.layer_03 } else { k.c.layer_01 })
                    .child(label);
                let description = command["displayDescription"].as_str().unwrap_or("");
                if !description.is_empty() {
                    card = card.child(
                        text(description)
                            .font(TextStyle::new(11.0, 400.0).lh(14.85))
                            .color(k.c.text_faint)
                            .wrap()
                            .max_lines(2),
                    );
                }
                line = line.child(
                    card.role("option")
                        .label(format!("/{name}"))
                        .checked(active)
                        .hit()
                        .preserve_focus_on_press(true)
                        .on_pointer_move(move |s: &mut AppState, _| s.composer.active = index)
                        .on_press_tx(move |s: &mut AppState, tx| s.slash_apply(index, tx))
                        .on_drawn_layout(move |s: &mut AppState, rect| {
                            if let Some(value) = s.slash.rects.get_mut(index) {
                                *value = rect;
                            }
                        })
                        .key(format!("composer-item-{index}")),
                );
            }
            for _ in chunk.len()..count {
                line = line.child(
                    col()
                        .w((width - 22.0 - 8.0 * (count - 1) as f32) / count as f32)
                        .min_w(0.0),
                );
            }
            section = section.child(line);
        }
        list = list.child(section);
    }
    if s.composer.items.is_empty() && !s.slash.loading {
        list = list.child(
            text(tr("chat.noCommands"))
                .font(TextStyle::new(12.0, 400.0))
                .color(k.c.text_faint)
                .padding(2.0),
        );
    }
    let count = s.composer.items.len();
    let label = if count == 1 {
        tr("chat.command")
    } else {
        tr("chat.commands").replace("{count}", &count.to_string())
    };
    let title = if s.slash.loading {
        tr("chat.loadingCommands")
    } else {
        tr("chat.slashCommands").replace("{label}", &label)
    };
    let surface = col()
        .w(width)
        .max_h(
            (s.workspace.viewport[1] * 0.728)
                .min(598.0)
                .min((s.composer.rect[1] - 8.0).max(60.0)),
        )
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
                .px(10.0)
                .py(8.0)
                .gap(8.0)
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .child(
                    text(title)
                        .font(TextStyle::new(11.0, 400.0).lh(16.5))
                        .color(k.c.text_faint),
                )
                .child(
                    row().grow(1.0).justify_end().child(
                        text(tr("chat.tabEnter"))
                            .font(TextStyle::new(11.0, 400.0).mono().lh(16.5))
                            .color(k.c.text_faint),
                    ),
                ),
        )
        .child(
            list.min_h(0.0)
                .shrink()
                .scroll(ScrollSpec::default())
                .key("composer-menu-scroll"),
        )
        .on_any_press(|s: &mut AppState, _, point, _| {
            let rect = s.composer.rect;
            let inside = point.window_x >= rect[0]
                && point.window_x <= rect[0] + rect[2]
                && point.window_y >= rect[1]
                && point.window_y <= rect[1] + rect[3];
            if !inside && (point.x < 0.0 || point.y < 0.0 || point.x > point.w || point.y > point.h)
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
    fn slash_query_is_whole_input_and_rejects_arguments() {
        assert_eq!(query("/技能🙂"), Some("技能🙂"));
        assert!(query(" /copy").is_none());
        assert!(query("/copy ").is_none());
        assert!(query("/name\narg").is_none());
        assert!(query("/copy\u{feff}").is_none());
        assert!(query("/copy\u{85}").is_some());
    }
    #[test]
    fn grid_navigation_follows_nearest_row_and_column_and_clamps() {
        let rects = [
            [0., 0., 220., 58.],
            [228., 0., 220., 58.],
            [0., 66., 220., 58.],
            [228., 66., 220., 58.],
        ];
        assert_eq!(next_index(&rects, 1, 4, Key::Down), 3);
        assert_eq!(next_index(&rects, 2, 4, Key::Up), 0);
        assert_eq!(next_index(&rects, 0, 4, Key::Left), 0);
        assert_eq!(next_index(&rects, 3, 4, Key::Right), 3);
    }
}
