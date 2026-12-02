use crate::state::{AppState, Event};
use rune::{Color, El, Link, Span, TextStyle, Tx, col, text};
use rune_kit::Kit;
use serde_json::{Value, json};
use std::{
    thread,
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct StatusLine {
    pub items: Vec<Value>,
    pub display: Value,
    pub request: u64,
    working: Option<u64>,
    due: Option<Instant>,
}
pub struct Done {
    pub revision: u64,
    pub request: u64,
    pub result: Result<Value, String>,
}
impl AppState {
    pub(crate) fn sync_extension_statuses(&mut self, items: &Value) {
        let Some(items) = items.as_array() else {
            return;
        };
        if self.extension_status.items == *items {
            return;
        }
        self.extension_status.items = items.clone();
        self.extension_status_changed();
    }
    pub(crate) fn receive_extension_status(&mut self, event: &Value) {
        let Some(key) = event["statusKey"].as_str() else {
            return;
        };
        let mut items = self.extension_status.items.clone();
        items.retain(|item| item["key"] != key);
        if let Some(value) = event["statusText"].as_str() {
            items.push(json!({"key":key,"text":value}));
        }
        self.sync_extension_statuses(&Value::Array(items));
    }
    fn extension_status_changed(&mut self) {
        self.extension_status.request += 1;
        self.extension_status.due = Some(Instant::now() + Duration::from_millis(40));
        if self.extension_status.items.is_empty() {
            self.extension_status.display = Value::Null;
            self.extension_status.due = None;
        }
    }
    pub fn extension_status_done(&mut self, done: Done) {
        if done.revision != self.revision || self.extension_status.working != Some(done.request) {
            return;
        }
        self.extension_status.working = None;
        if done.request != self.extension_status.request {
            return;
        }
        match done.result {
            Ok(value) => self.extension_status.display = value,
            Err(_) => self.extension_status.due = Some(Instant::now() + Duration::from_secs(1)),
        }
    }
    pub fn extension_status_tick(&mut self, tx: &mut Tx) -> bool {
        let Some(due) = self.extension_status.due else {
            return false;
        };
        if self.extension_status.working.is_some() {
            return false;
        }
        let now = Instant::now();
        if now < due {
            tx.wake_after(due - now);
            return false;
        }
        let (Some(client), Some(emitter)) = (self.client.clone(), self.emitter.clone()) else {
            return false;
        };
        if !client.is_alive() {
            return false;
        }
        let revision = self.revision;
        let request = self.extension_status.request;
        let items = self.extension_status.items.clone();
        self.extension_status.working = Some(request);
        self.extension_status.due = None;
        thread::spawn(move || {
            let result = client.call(
                "native.composer-ui",
                json!({"operation":"extension-status","statuses":items}),
            );
            emitter.send(Event::ExtensionStatus(Done {
                revision,
                request,
                result,
            }));
        });
        false
    }
}
fn ink(value: &Value) -> Option<Color> {
    value.as_str().and_then(rune::color::hex)
}
pub(crate) fn ansi_text(value: &Value, k: &Kit, key: String, font: TextStyle) -> El {
    let content = value["text"].as_str().unwrap_or("");
    let mut spans = Vec::new();
    let mut links = Vec::new();
    if let Some(runs) = value["runs"].as_array() {
        for run in runs {
            let (Some(start), Some(end)) = (run["start"].as_u64(), run["end"].as_u64()) else {
                continue;
            };
            let (start, end) = (start as usize, end as usize);
            if start >= end
                || end > content.len()
                || !content.is_char_boundary(start)
                || !content.is_char_boundary(end)
            {
                continue;
            }
            let mut color = ink(&run["color"]).unwrap_or(k.c.text_muted);
            if let Some(alpha) = run["opacity"].as_f64() {
                color = color.alpha(alpha.clamp(0.0, 1.0) as f32);
            }
            let mut span = Span::new(start, end).color(color);
            if run["bold"] == true {
                span = span.weight(700.0);
            }
            if run["italic"] == true {
                span = span.italic();
            }
            if run["underline"] == true {
                span = span.underline(color);
            }
            if let Some(mut color) = ink(&run["background"]) {
                if let Some(alpha) = run["opacity"].as_f64() {
                    color = color.alpha(alpha.clamp(0.0, 1.0) as f32);
                }
                span = span.bg(color, 0.0);
            }
            if let Some(href) = run["href"]
                .as_str()
                .filter(|href| href.starts_with("https:") || href.starts_with("http:"))
            {
                span = span.color(k.c.text_accent).underline(k.c.text_accent);
                links.push(Link::new(start..end, href.to_owned()));
            }
            spans.push(span);
        }
    }
    let mut el = text(content.to_owned())
        .font(font)
        .color(k.c.text_muted)
        .spans(spans)
        .selectable(true)
        .key(key);
    for link in links {
        el = el.link(link);
    }
    el.on_link(|_: &mut AppState, href, tx| {
        let _ = tx.open_url(href);
    })
}
pub fn view(s: &AppState, k: &Kit, reduced: bool) -> Option<El> {
    let value = &s.extension_status.display;
    let has_status = value["present"] == true;
    if !has_status && s.widgets.items.is_empty() {
        return None;
    }
    let mut shelf = col()
        .w_full()
        .min_h(0.0)
        .key("extension-status-shelf")
        .instant_changes()
        .transition_motion(rune::Anim::INSTANT, rune::Anim::INSTANT)
        .on_layout_tx(|s: &mut AppState, rect, tx| {
            let changed = (s.widgets.shelf_width - rect[2]).abs() > 0.1;
            s.widgets.shelf_width = rect[2];
            if !changed {
                tx.live_only();
            }
        })
        .child(col().w_full().h(1.0).fill(k.c.border_weak));
    if let Some(panel) = crate::extension_widgets::panel(s, k) {
        shelf = shelf.child(panel);
    }
    let mut bottom = rune::row().w_full().min_w(0.0).min_h(35.0);
    if let Some(chips) = crate::extension_widgets::triggers(s, k, has_status, reduced) {
        bottom = bottom.child(chips);
    }
    if has_status {
        let size = 11.0;
        bottom = bottom.child(
            col()
                .w(0.0)
                .grow(1.0)
                .shrink()
                .min_w(0.0)
                .min_h(35.0)
                .max_h((s.workspace.viewport[1] * 0.18).min(144.0).max(35.0))
                .scroll_xy()
                .key("extension-status-scroll")
                .px(12.0)
                .py(8.0)
                .role("status")
                .label(value["text"].as_str().unwrap_or(""))
                .help(value["text"].as_str().unwrap_or(""))
                .child(ansi_text(
                    value,
                    k,
                    "extension-status-text".into(),
                    TextStyle::new(size, 400.0).mono().lh(size * 1.45),
                )),
        );
    }
    Some(shelf.child(bottom))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn status_updates_replace_keys_and_undefined_removes_without_stale_redisplay() {
        let mut s = AppState::new();
        s.receive_extension_status(&json!({"statusKey":"a","statusText":"one"}));
        s.receive_extension_status(&json!({"statusKey":"a","statusText":"two"}));
        assert_eq!(
            s.extension_status.items,
            vec![json!({"key":"a","text":"two"})]
        );
        let request = s.extension_status.request;
        s.extension_status.working = Some(request);
        s.receive_extension_status(&json!({"statusKey":"a"}));
        s.extension_status_done(Done {
            revision: s.revision,
            request,
            result: Ok(json!({"present":true,"text":"obsolete"})),
        });
        assert!(s.extension_status.items.is_empty());
        assert!(s.extension_status.display.is_null());
    }
    #[test]
    fn old_status_results_cannot_clear_new_work_or_replace_other_views() {
        let mut s = AppState::new();
        s.extension_status.working = Some(2);
        s.extension_status.request = 2;
        s.extension_status_done(Done {
            revision: s.revision,
            request: 1,
            result: Ok(json!({"present":true})),
        });
        assert_eq!(s.extension_status.working, Some(2));
        s.extension_status_done(Done {
            revision: s.revision + 1,
            request: 2,
            result: Ok(json!({"present":true})),
        });
        assert_eq!(s.extension_status.working, Some(2));
        assert!(s.extension_status.display.is_null());
    }
    #[test]
    fn empty_status_is_visible_and_explicit_lines_scroll_under_viewport_cap() {
        let mut s = AppState::new();
        s.phase = crate::state::Phase::Idle;
        s.extension_status.display =
            json!({"present":true,"text":"first\nsecond\n".repeat(50),"runs":[]});
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (900.0, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..10 {
            rt.frame(1.0 / 60.0);
        }
        let (rect, _) = rt.presented("extension-status-shelf").unwrap();
        assert!(rect[3] <= 118.1, "{}", rect[3]);
        rt.update(|s, _| s.new_session());
        for _ in 0..8 {
            rt.frame(1.0 / 60.0);
        }
        assert!(rt.state.extension_status.items.is_empty());
        assert!(rt.state.extension_status.display.is_null());
    }
}
