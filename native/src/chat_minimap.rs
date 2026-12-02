use crate::state::{AppState, Event};
use rune::{Align, El, Side, TextStyle, Tx, col, row, text};
use rune_kit::Kit;
use serde_json::Value;
use std::{
    thread,
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Minimap {
    pub items: Vec<Value>,
    pub active: Option<String>,
    pub rect: [f32; 4],
    pub target: Option<String>,
    pub content_height: f32,
    pub viewport_height: f32,
    scope: Option<(u64, String, Option<String>)>,
    ticket: u64,
    working: Option<u64>,
    due: Option<Instant>,
    lock: Option<Instant>,
    pub hovered: bool,
    pub nearest: Option<usize>,
    hide: Option<Instant>,
    center: bool,
    drag_left: bool,
}
pub struct Directory {
    pub context: (u64, String, Option<String>),
    pub ticket: u64,
    pub result: Result<Value, String>,
    pub identities: Option<Value>,
}
impl AppState {
    fn minimap_context(&self) -> (u64, String, Option<String>) {
        (
            self.revision,
            self.selected.clone(),
            self.active_leaf.clone(),
        )
    }
    pub fn minimap_changed(&mut self) {
        self.minimap.due = Some(Instant::now() + Duration::from_millis(350));
    }
    pub fn minimap_directory(&mut self, directory: Directory) {
        if directory.context != self.minimap_context()
            || self.minimap.working != Some(directory.ticket)
        {
            return;
        }
        self.minimap.working = None;
        if let Some(context) = directory.identities {
            self.sync_user_entry_ids(&context);
        }
        match directory.result {
            Ok(value) => {
                self.minimap.items = value["questions"].as_array().cloned().unwrap_or_default()
            }
            Err(_) => self.minimap.items.clear(),
        }
    }
    pub fn minimap_tick(&mut self, tx: &mut Tx) -> bool {
        let context = self.minimap_context();
        if self.minimap.scope.as_ref() != Some(&context) {
            self.minimap.items.clear();
            self.minimap.active = None;
            self.minimap.target = None;
            self.minimap.hovered = false;
            self.minimap.nearest = None;
            self.minimap.hide = None;
            self.minimap.scope = Some(context.clone());
            self.minimap.ticket += 1;
            self.minimap.working = None;
            self.minimap_changed();
        }
        let mut changed = false;
        if let Some(hide) = self.minimap.hide {
            if Instant::now() >= hide {
                self.minimap.hovered = false;
                self.minimap.hide = None;
                changed = true;
            } else {
                tx.wake_after(hide.saturating_duration_since(Instant::now()));
            }
        }
        if self.minimap.center {
            if let Some(index) = self.minimap.nearest {
                tx.scroll_key_center_at(
                    format!("question-preview-{index}"),
                    self.minimap.rect[3] / 2.0,
                );
            }
            self.minimap.center = false;
        }
        if let Some(target) = self.minimap.target.clone() {
            if self.entry_ids.iter().any(|id| id == &target) {
                self.history.standalone.clear();
                self.history.wheel_up = false;
                tx.scroll_key_to(format!("message-{target}"), 0.0);
                self.minimap.target = None;
                changed = true;
            } else if self.history.failed || !self.has_more {
                self.minimap.target = None;
                changed = true;
            } else {
                changed |= self.fetch_older_history();
            }
        }
        let Some(due) = self.minimap.due else {
            return changed;
        };
        if self.selected.is_empty() || self.minimap.working.is_some() {
            return changed;
        }
        let now = Instant::now();
        if now < due {
            tx.wake_after(due - now);
            return changed;
        }
        let (Some(client), Some(emitter)) = (self.client.clone(), self.emitter.clone()) else {
            return changed;
        };
        self.minimap.ticket += 1;
        let ticket = self.minimap.ticket;
        self.minimap.working = Some(ticket);
        self.minimap.due = None;
        let live = self.phase == crate::state::Phase::Running;
        thread::spawn(move || {
            let leaf = if live {
                String::new()
            } else {
                context
                    .2
                    .as_ref()
                    .map(|id| format!("?leafId={}", crate::bridge::encode_path(id)))
                    .unwrap_or_default()
            };
            let result = client.http(
                &format!(
                    "/api/sessions/{}/questions{leaf}",
                    crate::bridge::encode_path(&context.1)
                ),
                None,
            );
            let identities = if live && result.is_ok() {
                client
                    .http(
                        &format!(
                            "/api/sessions/{}/context?tail=50&deferThinking=1&deferMedia=1",
                            crate::bridge::encode_path(&context.1)
                        ),
                        None,
                    )
                    .ok()
                    .map(|value| value["context"].clone())
            } else {
                None
            };
            emitter.send(Event::QuestionDirectory(Directory {
                context,
                ticket,
                result,
                identities,
            }));
        });
        changed
    }
    pub fn jump_question(&mut self, id: String, tx: &mut Tx) {
        if !self.minimap.items.iter().any(|item| item["entryId"] == id) {
            return;
        }
        self.history.failed = false;
        self.history.expanded = true;
        self.history.wheel_up = false;
        self.minimap.active = Some(id.clone());
        self.minimap.lock = Some(Instant::now() + Duration::from_millis(1600));
        if self.entry_ids.iter().any(|entry| entry == &id) {
            self.history.standalone.clear();
            tx.scroll_key_to(format!("message-{id}"), 0.0);
        } else {
            self.minimap.target = Some(id);
            self.fetch_older_history();
        }
    }
    pub fn minimap_hover(&mut self, inside: bool, tx: &mut Tx) {
        if inside {
            self.minimap.center |= !self.minimap.hovered;
            self.minimap.hovered = true;
            self.minimap.hide = None;
        } else {
            self.minimap.hide = Some(Instant::now() + Duration::from_millis(250));
            tx.wake_after(Duration::from_millis(250));
        }
    }
    pub fn minimap_point(&mut self, y: f32) {
        let count = self.minimap.items.len();
        if count == 0 {
            return;
        }
        let spacing = gap(count, self.minimap.rect[3]);
        let index = if spacing > 0.0 {
            ((y - 12.0) / spacing)
                .round()
                .clamp(0.0, (count - 1) as f32) as usize
        } else {
            0
        };
        if self.minimap.nearest != Some(index) {
            self.minimap.nearest = Some(index);
            self.minimap.center = true;
        }
    }
    pub fn minimap_drag(&mut self, drag: &mut rune::Drag, tx: &mut Tx) {
        let point = drag.window_point();
        let rect = self.minimap.rect;
        let inside = point[0] >= rect[0]
            && point[0] <= rect[0] + rect[2]
            && point[1] >= rect[1]
            && point[1] <= rect[1] + rect[3];
        if drag.phase == rune::Phase::Down {
            self.minimap.drag_left = false;
        }
        if drag.phase == rune::Phase::Move && !inside {
            self.minimap.drag_left = true;
        }
        self.minimap_point(point[1] - rect[1]);
        if drag.phase == rune::Phase::Up && !drag.cancelled() && inside && !self.minimap.drag_left {
            if let Some(id) = self
                .minimap
                .nearest
                .and_then(|index| self.minimap.items.get(index))
                .and_then(|item| item["entryId"].as_str())
                .map(str::to_owned)
            {
                self.jump_question(id, tx);
            }
        }
    }
    pub fn minimap_visible(&mut self, first: usize) -> bool {
        if self
            .minimap
            .lock
            .is_some_and(|until| Instant::now() < until)
        {
            return false;
        }
        let projected = crate::message_groups::project(self);
        let index = match projected.get(first) {
            Some(crate::message_groups::Row::Message(part)) => part.index,
            Some(crate::message_groups::Row::Process { anchor, .. }) => *anchor,
            None => return false,
        };
        let active = (0..=index).rev().find_map(|i| {
            (self.messages[i]["role"] == "user")
                .then(|| self.entry_ids.get(i).filter(|id| !id.is_empty()).cloned())
                .flatten()
        });
        if self.minimap.active == active {
            return false;
        }
        self.minimap.active = active;
        true
    }
}
fn gap(count: usize, height: f32) -> f32 {
    if count < 2 {
        50.0
    } else {
        ((height - 24.0).max(0.0) / (count - 1) as f32).min(50.0)
    }
}
pub fn view(s: &AppState, k: &Kit) -> Option<El> {
    let nodes = &s.minimap.items;
    if nodes.is_empty() || s.minimap.content_height - s.minimap.viewport_height <= 20.0 {
        return None;
    }
    let height = s.minimap.rect[3].max(1.0);
    let gap = gap(nodes.len(), height);
    let grey = rune::color::hex("#808080").unwrap();
    let mut rail = col()
        .key("chat-minimap")
        .w(36.0)
        .min_w(36.0)
        .max_w(36.0)
        .h_full()
        .min_h(0.0)
        .clip_rounded(0.0)
        .fill(k.c.layer_01)
        .border_sides([0.0, 0.0, 0.0, 1.0], k.c.border_weak)
        .wheel_scrolls("chat-scroll")
        .hit()
        .on_hover_change(AppState::minimap_hover)
        .on_pointer_move_local(|s: &mut AppState, p, _| s.minimap_point(p.y))
        .on_drag(AppState::minimap_drag)
        .on_layout_tx(|s: &mut AppState, rect, tx| {
            let changed = s.minimap.rect[3] != rect[3];
            s.minimap.rect = rect;
            if !changed {
                tx.live_only();
            }
        })
        .child(
            col()
                .absolute(17.5, 12.0)
                .w(1.0)
                .h((gap * (nodes.len() - 1) as f32).max(1.0))
                .fill(k.c.border_weak),
        );
    for (index, node) in nodes.iter().enumerate() {
        let Some(id) = node["entryId"].as_str() else {
            continue;
        };
        let preview = node["preview"].as_str().unwrap_or("");
        let active = s.minimap.active.as_deref() == Some(id);
        let id = id.to_owned();
        let key = format!("question-node-{id}");
        rail = rail.child(
            row()
                .absolute(0.0, 12.0 + index as f32 * gap - gap.max(1.0) / 2.0)
                .w(36.0)
                .h(gap.max(1.0))
                .center()
                .key(key)
                .role("button")
                .label(preview)
                .focusable(false)
                .no_focus_ring()
                .hit()
                .on_drag(AppState::minimap_drag)
                .on_press_tx(move |s: &mut AppState, tx| s.jump_question(id.clone(), tx))
                .child(
                    col()
                        .size(8.0, 8.0)
                        .radius(2.0)
                        .scale(if s.minimap.hovered && s.minimap.nearest == Some(index) {
                            1.25
                        } else {
                            1.0
                        })
                        .fill(grey.alpha(if active { 0.42 } else { 0.16 }))
                        .border(1.5, grey.alpha(if active { 0.95 } else { 0.58 })),
                ),
        );
    }
    Some(rail)
}

pub fn preview(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if !s.minimap.hovered
        || s.minimap.items.is_empty()
        || s.minimap.content_height - s.minimap.viewport_height <= 20.0
    {
        return;
    }
    let mut content = col()
        .key("question-preview-scroll")
        .transition_motion(rune::Anim::INSTANT, rune::Anim::INSTANT)
        .instant_changes()
        .w(320.0)
        .h(s.minimap.rect[3])
        .min_h(0.0)
        .fill(k.c.bg_base)
        .border_sides([0.0, 0.0, 0.0, 1.0], k.c.border_weak)
        .shadow(0.0, 26.0, rune::Color::BLACK.alpha(0.07))
        .scroll(rune::ScrollSpec::default())
        .on_hover_change(AppState::minimap_hover);
    for (index, node) in s.minimap.items.iter().enumerate() {
        let Some(id) = node["entryId"].as_str().map(str::to_owned) else {
            continue;
        };
        let located = s.minimap.nearest == Some(index);
        let value = node["preview"].as_str().unwrap_or("");
        let button = row()
            .key(format!("question-preview-{index}"))
            .w_full()
            .min_h(33.0)
            .max_h(87.0)
            .min_w(0.0)
            .fill(if located {
                k.c.bg_base.mix(k.c.text_base, 0.04)
            } else {
                k.c.bg_base
            })
            .border_sides(
                [0.0, 0.0, 1.0, if located { 2.0 } else { 0.0 }],
                k.c.border_weak,
            )
            .hover_fill(k.c.bg_base.mix(k.c.text_base, 0.06))
            .role("button")
            .label(value)
            .hit()
            .focusable(true)
            .focus_ring(1.0, 0.0, k.c.text_muted)
            .on_press_tx(move |s: &mut AppState, tx| s.jump_question(id.clone(), tx))
            .child(
                text(format!("{:02}", index + 1))
                    .w(34.0)
                    .min_w(34.0)
                    .h(32.0)
                    .align(Align::Center)
                    .align_y(Align::Center)
                    .font(TextStyle::new(10.0, 400.0).mono().lh(18.0))
                    .color(if located {
                        k.c.text_muted
                    } else {
                        k.c.text_faint
                    }),
            )
            .child(
                text(value)
                    .grow(1.0)
                    .min_w(0.0)
                    .max_lines(4)
                    .selectable(true)
                    .pt(7.0)
                    .pb(7.0)
                    .pl(6.0)
                    .pr(10.0)
                    .font(TextStyle::new(14.0, 500.0).lh(18.0))
                    .color(k.c.text_base),
            );
        content = content.child(button);
    }
    layers.push(content.anchored("chat-minimap", Side::Left, Align::Start, 0.0));
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn node_spacing_matches_original_and_only_explicit_press_schedules_a_jump() {
        assert_eq!(gap(1, 650.0), 50.0);
        assert_eq!(gap(3, 650.0), 50.0);
        assert_eq!(gap(80, 650.0), 626.0 / 79.0);
        let mut s = AppState::new();
        s.minimap.items = vec![json!({"entryId":"a","preview":"question"})];
        s.minimap.active = Some("a".into());
        s.history.wheel_up = true;
        let mut tx = Tx::default();
        s.jump_question("other".into(), &mut tx);
        assert!(s.minimap.target.is_none());
        assert!(s.history.wheel_up);
        s.jump_question("a".into(), &mut tx);
        assert_eq!(s.minimap.target.as_deref(), Some("a"));
        assert!(!s.history.wheel_up);
    }
    #[test]
    fn dragging_updates_only_preview_until_release() {
        let mut s = AppState::new();
        s.selected = "history".into();
        s.phase = crate::state::Phase::Idle;
        s.messages = vec![
            json!({"role":"assistant","content":[{"type":"text","text":"A historical paragraph. ".repeat(300)}]}),
        ];
        s.entry_ids = vec!["answer".into()];
        s.minimap.items = (0..3)
            .map(|i| json!({"entryId":format!("user-{i}"),"preview":format!("Question {i}")}))
            .collect();
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (900.0, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..15 {
            rt.frame(1.0 / 60.0);
        }
        let bounds = rt
            .presented("chat-minimap")
            .unwrap_or_else(|| {
                panic!(
                    "missing rail content={} viewport={} nodes={} list={:?} row={:?}",
                    rt.state.minimap.content_height,
                    rt.state.minimap.viewport_height,
                    rt.state.minimap.items.len(),
                    rt.presented("messages-history"),
                    rt.presented("message-answer")
                )
            })
            .0;
        let x = bounds[0] + 18.0;
        let y = bounds[1] + 12.0;
        rt.pointer_move(x, y);
        rt.frame(1.0 / 60.0);
        assert_eq!(
            rt.presented("question-preview-scroll")
                .expect("hover preview")
                .1,
            1.0,
            "preview must be opaque on its first frame"
        );
        rt.pointer_down(x, y);
        rt.pointer_move(x, y + 100.0);
        rt.frame(1.0 / 60.0);
        assert_eq!(rt.state.minimap.nearest, Some(2));
        assert!(rt.state.minimap.target.is_none());
        rt.pointer_up(x, y + 100.0);
        rt.frame(1.0 / 60.0);
        assert_eq!(rt.state.minimap.target.as_deref(), Some("user-2"));
        rt.update(|s, _| s.minimap.target = None);
        rt.pointer_move(x, y);
        rt.pointer_down(x, y);
        rt.pointer_move(x - 60.0, y + 100.0);
        rt.pointer_up(x - 60.0, y + 100.0);
        rt.frame(1.0 / 60.0);
        assert!(
            rt.state.minimap.target.is_none(),
            "leaving the rail cancels navigation"
        );
    }
    #[test]
    fn old_directory_cannot_show_another_session_questions() {
        let mut s = AppState::new();
        s.selected = "current".into();
        s.minimap.working = Some(1);
        s.minimap_directory(Directory {
            context: (s.revision, "other".into(), None),
            ticket: 1,
            result: Ok(json!({"questions":[{"entryId":"bad"}]})),
            identities: None,
        });
        assert!(s.minimap.items.is_empty());
        assert_eq!(s.minimap.working, Some(1));
    }
}
