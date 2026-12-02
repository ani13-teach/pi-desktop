use crate::state::{AppState, Event};
use rune::{El, Icon, TextStyle, Tx, col, row, text};
use rune_kit::Kit;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    thread,
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Widgets {
    pub items: Vec<Value>,
    pub display: Value,
    // None follows the shared default; Some(None) preserves a manual collapse.
    pub selection: Option<Option<String>>,
    pub shelf_width: f32,
    pub expand_todo: bool,
    processed: Option<Vec<Value>>,
    pub request: u64,
    working: Option<u64>,
    due: Option<Instant>,
    updated: HashMap<String, Instant>,
    paint_at: Option<Instant>,
}
pub struct Done {
    pub revision: u64,
    pub request: u64,
    pub result: Result<Value, String>,
}
impl Widgets {
    fn contains(&self, key: &str) -> bool {
        self.items.iter().any(|item| item["key"] == key)
    }
    pub fn expanded(&self) -> Option<&str> {
        match &self.selection {
            Some(None) => return None,
            Some(Some(key)) if !key.is_empty() && self.contains(key) => return Some(key),
            _ => {}
        }
        let field = if self.expand_todo {
            "todoDefaultKey"
        } else {
            "defaultKey"
        };
        self.display[field]
            .as_str()
            .filter(|key| self.contains(key))
    }
    fn pulse(&self, key: &str, reduced: bool) -> f32 {
        let Some(start) = self.updated.get(key) else {
            return 0.0;
        };
        let t = self
            .paint_at
            .unwrap_or_else(Instant::now)
            .saturating_duration_since(*start)
            .as_secs_f32();
        if reduced {
            return if t < 1.1 { 0.12 } else { 0.0 };
        }
        if t >= 1.28 {
            return 0.0;
        }
        if t >= 1.1 {
            return 0.12 * (1.0 - rune::Easing::EASE_OUT.eval(((t - 1.1) / 0.18).clamp(0.0, 1.0)));
        }
        let period = t % 1.8;
        let amount = if period <= 0.9 {
            period / 0.9
        } else {
            (1.8 - period) / 0.9
        };
        0.18 - 0.12 * rune::Easing::EASE_IN_OUT.eval(amount)
    }
}
impl AppState {
    pub(crate) fn sync_extension_widgets(&mut self, value: &Value) {
        let Some(values) = value.as_array() else {
            return;
        };
        let items:Vec<Value>=values.iter().filter(|item|item["key"].is_string()&&item["key"]!="fleet"&&item["lines"].as_array().is_some_and(|lines|lines.iter().all(Value::is_string))).map(|item|json!({"key":item["key"],"lines":item["lines"],"placement":if item["placement"]=="belowEditor" {"belowEditor"}else{"aboveEditor"}})).collect();
        if self.widgets.items == items {
            return;
        }
        if self.widgets.contains("rpiv-todos")
            && !items.iter().any(|item| item["key"] == "rpiv-todos")
        {
            self.widgets.expand_todo = false;
        }
        self.widgets.items = items;
        if self.widgets.items.is_empty()
            || self
                .widgets
                .selection
                .as_ref()
                .and_then(Option::as_ref)
                .is_some_and(|key| !self.widgets.contains(key))
        {
            self.widgets.selection = None;
        }
        self.widgets
            .updated
            .retain(|key, _| self.widgets.items.iter().any(|item| item["key"] == *key));
        self.widgets.request += 1;
        self.widgets.due = Some(Instant::now() + Duration::from_millis(40));
        if self.widgets.items.is_empty() {
            self.widgets.display = Value::Null;
            self.widgets.processed = None;
            self.widgets.due = None;
        }
    }
    pub(crate) fn receive_extension_widget(&mut self, event: &Value) {
        let Some(key) = event["widgetKey"].as_str() else {
            return;
        };
        if key == "fleet" {
            return;
        }
        if event.get("widgetLines").is_some_and(|lines| {
            !lines.is_null()
                && !lines
                    .as_array()
                    .is_some_and(|lines| lines.iter().all(Value::is_string))
        }) {
            return;
        }
        if key == "rpiv-todos" && !event["widgetLines"].is_array() {
            self.widgets.expand_todo = false;
        }
        let mut items = self.widgets.items.clone();
        items.retain(|item| item["key"] != key);
        if let Some(lines) = event["widgetLines"].as_array() {
            items.push(json!({"key":key,"lines":lines,"placement":if event["widgetPlacement"]=="belowEditor" {"belowEditor"}else{"aboveEditor"}}));
        }
        self.sync_extension_widgets(&Value::Array(items));
    }
    pub fn toggle_extension_widget(&mut self, key: &str) {
        if !self.widgets.items.iter().any(|item| {
            item["key"] == key
                && item["lines"]
                    .as_array()
                    .is_some_and(|lines| !lines.is_empty())
        }) {
            return;
        }
        self.widgets.selection = Some(if self.widgets.expanded() == Some(key) {
            None
        } else {
            Some(key.to_owned())
        });
    }
    pub fn extension_widgets_done(&mut self, done: Done) {
        if done.revision != self.revision || self.widgets.working != Some(done.request) {
            return;
        }
        self.widgets.working = None;
        if done.request != self.widgets.request {
            return;
        }
        match done.result {
            Ok(value) => {
                let now = Instant::now();
                for key in value["updated"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                {
                    self.widgets.updated.insert(key.to_owned(), now);
                }
                self.widgets.processed = Some(self.widgets.items.clone());
                self.widgets.display = value;
            }
            Err(_) => self.widgets.due = Some(Instant::now() + Duration::from_secs(1)),
        }
    }
    pub fn extension_widgets_tick(&mut self, tx: &mut Tx) -> bool {
        let now = Instant::now();
        self.widgets.paint_at = Some(now);
        let previous = self.widgets.updated.len();
        self.widgets
            .updated
            .retain(|_, t| now.saturating_duration_since(*t) < Duration::from_millis(1280));
        let animated = !self.widgets.updated.is_empty();
        if animated {
            tx.wake_after(Duration::from_millis(16));
        }
        if let Some(due) = self.widgets.due {
            if self.widgets.working.is_none() {
                if now < due {
                    tx.wake_after(due - now);
                } else if let (Some(client), Some(emitter)) =
                    (self.client.clone(), self.emitter.clone())
                {
                    if client.is_alive() {
                        let revision = self.revision;
                        let request = self.widgets.request;
                        let items = self.widgets.items.clone();
                        let previous = self.widgets.processed.clone();
                        self.widgets.working = Some(request);
                        self.widgets.due = None;
                        thread::spawn(move || {
                            let result=client.call("native.composer-ui",json!({"operation":"extension-widgets","widgets":items,"previous":previous}));
                            emitter.send(Event::ExtensionWidgets(Done {
                                revision,
                                request,
                                result,
                            }));
                        });
                    }
                }
            }
        }
        animated || previous != self.widgets.updated.len()
    }
}
static ABOVE: Icon = Icon {
    name: "WIDGET_ABOVE",
    view: 8.0,
    body: r#"<path d="M4 1l4 6H0z" fill="currentColor"/>"#,
};
static BELOW: Icon = Icon {
    name: "WIDGET_BELOW",
    view: 8.0,
    body: r#"<path d="M0 1h8L4 7z" fill="currentColor"/>"#,
};
pub fn panel(s: &AppState, k: &Kit) -> Option<El> {
    let key = s.widgets.expanded()?;
    let item = s.widgets.display["widgets"]
        .as_array()?
        .iter()
        .find(|item| item["key"] == key)?;
    if item["lines"].as_array()?.is_empty() {
        return None;
    }
    let size = s.preferences.font_size;
    Some(
        col()
            .key("extension-widget-panels")
            .w_full()
            .min_w(0.0)
            .min_h(0.0)
            .max_h((s.workspace.viewport[1] * 0.18).min(144.0))
            .scroll(rune::ScrollSpec::default())
            .role("region")
            .label(key)
            .focusable(true)
            .fill(k.c.layer_01)
            .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak.alpha(0.78))
            .child(
                text(key.to_owned())
                    .w_full()
                    .h(26.0)
                    .px(12.0)
                    .pt(5.0)
                    .font(TextStyle::new(11.0, 600.0).mono().lh(16.5))
                    .color(k.c.text_base)
                    .truncate(),
            )
            .child(
                col().w_full().min_w(0.0).px(12.0).pt(3.0).pb(8.0).child(
                    crate::extension_status::ansi_text(
                        &item["display"],
                        k,
                        format!("extension-widget-text-{key}"),
                        TextStyle::new(size, 400.0).mono().lh(size * 1.45),
                    )
                    .w_full()
                    .wrap(),
                ),
            ),
    )
}
pub fn triggers(s: &AppState, k: &Kit, has_status: bool, reduced: bool) -> Option<El> {
    if s.widgets.items.is_empty() {
        return None;
    }
    let mut chips = row()
        .key("extension-widget-triggers")
        .min_w(0.0)
        .h(35.0)
        .scroll_x()
        .role("group")
        .label(crate::i18n::t("chat.extensionWidgets"));
    if has_status {
        chips = chips.max_w((s.widgets.shelf_width * 0.7).max(1.0)).shrink();
    } else {
        chips = chips.w_full();
    }
    for item in &s.widgets.items {
        let key = item["key"].as_str().unwrap_or("");
        let count = item["lines"].as_array().map(Vec::len).unwrap_or(0);
        let expanded = s.widgets.expanded() == Some(key) && count > 0;
        let above = item["placement"] != "belowEditor";
        let placement = crate::i18n::t(if above {
            "chat.extensionWidgetAbove"
        } else {
            "chat.extensionWidgetBelow"
        });
        let count_string = count.to_string();
        let lines = crate::i18n::format(
            if count == 1 {
                "chat.extensionWidgetLine"
            } else {
                "chat.extensionWidgetLines"
            },
            &[("count", &count_string)],
        );
        let label = format!("{placement}: {key}, {lines}");
        let caption = format!("{key} - {placement}");
        let mut chip = row()
            .key(format!("extension-widget-trigger-{key}"))
            .w(108.0)
            .min_w(108.0)
            .max_w(108.0)
            .h(35.0)
            .gap(5.0)
            .px(7.0)
            .items_center()
            .clip_rounded(0.0)
            .fill(if expanded {
                k.c.hover
            } else {
                rune::Color::TRANSPARENT
            })
            .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak.alpha(0.78));
        let alpha = s.widgets.pulse(key, reduced);
        if alpha > 0.0 {
            chip = chip.child(
                col()
                    .absolute(0.0, 0.0)
                    .w_full()
                    .h_full()
                    .fill(k.c.text_accent.alpha(alpha)),
            );
        }
        chip = chip
            .child(
                col().w(10.0).min_w(10.0).items_center().child(
                    rune::icon(if above { &ABOVE } else { &BELOW }, 8.0)
                        .size(8.0, 8.0)
                        .color(k.c.text_faint),
                ),
            )
            .child(
                text(key.to_owned())
                    .grow(1.0)
                    .min_w(0.0)
                    .font(TextStyle::new(11.0, 600.0).mono())
                    .color(k.c.text_base)
                    .truncate(),
            );
        if count > 0 {
            let clicked = key.to_owned();
            chip = chip
                .role("button")
                .label(label)
                .expanded(expanded)
                .help(format!(
                    "{caption} - {}",
                    crate::i18n::t(if expanded {
                        "i18n.collapse"
                    } else {
                        "i18n.expand"
                    })
                ))
                .focusable(true)
                .hover_fill(k.c.hover)
                .on_press(move |s: &mut AppState| s.toggle_extension_widget(&clicked));
        } else {
            chip = chip.role("group").label(label).help(caption);
        }
        chips = chips.child(chip);
    }
    Some(chips)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn item(key: &str, lines: usize) -> Value {
        json!({"key":key,"lines":vec!["line";lines],"placement":"aboveEditor"})
    }
    fn ready(s: &mut AppState, default: Value, todo: Value) {
        s.widgets.display =
            json!({"widgets":s.widgets.items,"defaultKey":default,"todoDefaultKey":todo});
    }
    #[test]
    fn widgets_preserve_empty_arrays_hide_fleet_and_update_order_like_the_original() {
        let mut s = AppState::new();
        s.receive_extension_widget(&json!({"widgetKey":"fleet","widgetLines":["hidden"]}));
        s.receive_extension_widget(&json!({"widgetKey":"empty","widgetLines":[]}));
        s.receive_extension_widget(&json!({"widgetKey":"one","widgetLines":["a"]}));
        assert_eq!(s.widgets.items.len(), 2);
        s.receive_extension_widget(
            &json!({"widgetKey":"empty","widgetLines":["b"],"widgetPlacement":"belowEditor"}),
        );
        assert_eq!(s.widgets.items.last().unwrap()["key"], "empty");
        assert_eq!(s.widgets.items.last().unwrap()["placement"], "belowEditor");
        s.receive_extension_widget(&json!({"widgetKey":"one"}));
        assert_eq!(s.widgets.items.len(), 1);
        s.receive_extension_widget(&json!({"widgetKey":"empty","widgetLines":null}));
        assert!(s.widgets.items.is_empty());
    }
    #[test]
    fn manual_collapse_and_selection_win_over_todo_updates() {
        let mut s = AppState::new();
        s.sync_extension_widgets(&json!([
            item("short", 2),
            item("long", 8),
            item("rpiv-todos", 4)
        ]));
        ready(&mut s, json!("short"), json!("rpiv-todos"));
        assert_eq!(s.widgets.expanded(), Some("short"));
        s.toggle_extension_widget("long");
        assert_eq!(s.widgets.expanded(), Some("long"));
        s.toggle_extension_widget("long");
        s.widgets.expand_todo = true;
        assert_eq!(s.widgets.expanded(), None);
        s.widgets.selection = None;
        assert_eq!(s.widgets.expanded(), Some("rpiv-todos"));
        s.toggle_extension_widget("short");
        s.sync_extension_widgets(&json!([item("rpiv-todos", 4)]));
        assert_eq!(s.widgets.selection, None);
        assert_eq!(s.widgets.expanded(), Some("rpiv-todos"));
    }
    #[test]
    fn removed_todo_and_empty_snapshot_clear_stale_selection_and_running_view_flag() {
        let mut s = AppState::new();
        s.sync_extension_widgets(&json!([item("rpiv-todos", 3)]));
        s.widgets.expand_todo = true;
        s.widgets.selection = Some(None);
        s.sync_extension_widgets(&json!([]));
        assert!(!s.widgets.expand_todo);
        assert_eq!(s.widgets.selection, None);
        assert!(s.widgets.display.is_null());
    }
    #[test]
    fn stale_formatter_results_cannot_overwrite_new_widgets_or_clear_new_work() {
        let mut s = AppState::new();
        s.sync_extension_widgets(&json!([item("one", 1)]));
        s.widgets.request = 3;
        s.widgets.working = Some(3);
        for (revision, request) in [(s.revision + 1, 3), (s.revision, 2)] {
            s.extension_widgets_done(Done {
                revision,
                request,
                result: Ok(json!({"defaultKey":"stale"})),
            });
            assert_eq!(s.widgets.working, Some(3));
            assert!(s.widgets.display.is_null());
        }
        s.widgets.request = 4;
        s.extension_widgets_done(Done {
            revision: s.revision,
            request: 3,
            result: Ok(json!({"defaultKey":"stale"})),
        });
        assert_eq!(s.widgets.working, None);
        assert!(s.widgets.display.is_null());
    }
    #[test]
    fn pulse_respects_idle_deadline_fade_and_reduced_motion() {
        let t = Instant::now();
        let mut w = Widgets::default();
        w.updated.insert("a".into(), t);
        for (ms, expected) in [(0, 0.12), (1000, 0.12), (1100, 0.0)] {
            w.paint_at = Some(t + Duration::from_millis(ms));
            assert_eq!(w.pulse("a", true), expected);
        }
        w.paint_at = Some(t);
        assert!((w.pulse("a", false) - 0.18).abs() < 0.001);
        w.paint_at = Some(t + Duration::from_millis(1280));
        assert_eq!(w.pulse("a", false), 0.0);
    }
    #[test]
    fn long_panels_and_shared_status_keep_their_width_caps_at_both_window_sizes() {
        for width in [900.0, 1100.0] {
            let mut s = AppState::new();
            s.phase = crate::state::Phase::Idle;
            s.selected = "fixture".into();
            s.workspace.viewport = [width, 650.0];
            let items: Vec<Value> = (0..8).map(|i| item(&format!("widget-{i}"), 80)).collect();
            s.sync_extension_widgets(&Value::Array(items));
            let compiled:Vec<Value>=s.widgets.items.iter().map(|item|{let mut item=item.clone();item["display"]=json!({"text":"Wrapped content 中文🙂 ".repeat(70)+"\n"+&"next line\n".repeat(80),"runs":[]});item}).collect();
            s.widgets.display =
                json!({"widgets":compiled,"defaultKey":"widget-0","todoDefaultKey":"widget-0"});
            s.extension_status.display =
                json!({"present":true,"text":"wide status ".repeat(100),"runs":[]});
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
            let shelf = rt.presented("extension-status-shelf").unwrap().0;
            let chips = rt.presented("extension-widget-triggers").unwrap().0;
            let status = rt.presented("extension-status-scroll").unwrap().0;
            let panel = rt.presented("extension-widget-panels").unwrap().0;
            let body = rt.presented("extension-widget-text-widget-0").unwrap().0;
            assert!(chips[2] <= shelf[2] * 0.7 + 0.1, "{chips:?} {shelf:?}");
            assert!(status[2] >= shelf[2] * 0.3 - 0.1, "{status:?} {shelf:?}");
            assert!(panel[3] <= 117.1, "{panel:?}");
            assert!(body[2] <= panel[2] + 0.1, "{body:?} {panel:?}");
            assert_eq!(
                rt.presented("extension-widget-trigger-widget-0").unwrap().0[2],
                108.0
            );
        }
    }
    #[test]
    fn clearing_a_not_yet_arrived_todo_resets_the_current_view_flag() {
        let mut s = AppState::new();
        s.widgets.expand_todo = true;
        s.receive_extension_widget(&json!({"widgetKey":"rpiv-todos"}));
        assert!(!s.widgets.expand_todo);
    }
    #[test]
    fn todo_flag_requires_successful_current_view_execution_and_survives_updates() {
        let mut s = AppState::new();
        s.agent(json!({"type":"tool_execution_end","toolName":"todo","isError":true}));
        assert!(!s.widgets.expand_todo);
        s.agent(json!({"type":"tool_execution_end","toolName":"todo"}));
        assert!(s.widgets.expand_todo);
        s.new_session();
        assert!(!s.widgets.expand_todo);
    }
}
