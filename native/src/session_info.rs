use crate::{
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, TextStyle, Tx, col, icon, row, text};
use rune_kit::{Button, ButtonVariant, Kit};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[derive(Default)]
pub struct SessionInfo {
    pub open: bool,
    pub rect: [f32; 4],
    raw: Value,
    workspace: Value,
    pub display: Value,
    source: String,
    request: u64,
    revision: u64,
    pending: bool,
    error: bool,
    copied: Option<(String, Instant)>,
}
pub struct Done {
    request: u64,
    revision: u64,
    locale: String,
    result: Result<Value, String>,
}
impl AppState {
    pub(crate) fn loaded_session_cwd(&self)->Option<&str>{self.session_info.workspace["cwd"].as_str()}
    pub fn session_info_loaded(&mut self, value: &Value) {
        let open = self.session_info.open;
        let rect = self.session_info.rect;
        let request = self.session_info.request + 1;
        self.session_info = SessionInfo {
            open,
            rect,
            request,
            revision: self.revision,
            workspace: value["info"].clone(),
            ..Default::default()
        };
        let mut stats = value["stats"].clone();
        if !stats.is_object() {
            return;
        }
        stats["sessionId"] = self.selected.clone().into();
        if let Some(path) = value["filePath"].as_str() {
            stats["sessionFile"] = path.into();
        }
        if let Some(name) = value["info"]["name"].as_str() {
            stats["sessionName"] = name.into();
        }
        if let Some(duration) = value["totalActiveMs"].as_u64() {
            stats["totalActiveMs"] = duration.into();
        }
        self.session_info.raw = stats;
    }
    pub fn open_session_info(&mut self, mut stats: Value) {
        self.session_info.revision = self.revision;
        if let Some(duration) = self.session_info.raw.get("totalActiveMs") {
            stats["totalActiveMs"] = duration.clone();
        }
        self.session_info.raw = stats;
        self.session_info.open = true;
        self.branches.open=false;
        self.family.open=false;
        self.inspection.active = None;
        self.session_info.source.clear();
    }
    pub fn session_info_done(&mut self, done: Done) {
        if done.request != self.session_info.request
            || done.revision != self.revision
            || done.locale != self.preferences.locale
        {
            return;
        }
        self.session_info.pending = false;
        match done.result {
            Ok(display) => {
                self.session_info.display = display;
                self.session_info.error = false;
            }
            Err(_) => self.session_info.error = true,
        }
    }
    pub fn session_info_tick(&mut self, tx: &mut Tx) -> bool {
        let mut changed = false;
        if self.session_info.revision != self.revision {
            let open = self.session_info.open;
            let rect = self.session_info.rect;
            let request = self.session_info.request + 1;
            self.session_info = SessionInfo {
                open,
                rect,
                request,
                revision: self.revision,
                ..Default::default()
            };
            changed = true;
        }
        if let Some((_, at)) = &self.session_info.copied {
            let left = Duration::from_millis(1400).checked_sub(at.elapsed());
            if let Some(left) = left {
                tx.wake_after(left);
            } else {
                self.session_info.copied = None;
                changed = true;
            }
        }
        if self.client.is_none() || !self.session_info.raw.is_object() {
            return changed;
        }
        let locale = self.preferences.locale.clone();
        let stats = self.session_info.raw.clone();
        let workspace = self.session_info.workspace.clone();
        let source = json!([locale, stats, workspace]).to_string();
        if self.session_info.source == source {
            return changed;
        }
        self.session_info.source = source;
        self.session_info.request += 1;
        self.session_info.pending = true;
        let request = self.session_info.request;
        let revision = self.revision;
        self.worker(move|client,emitter|{let result=client.call("native.composer-ui",json!({"operation":"session-info","locale":locale,"stats":stats,"workspace":workspace}));emitter.send(Event::SessionInfo(Done{request,revision,locale,result}));});
        true
    }
}
fn plain(value: impl Into<String>, weight: f32) -> El {
    text(value.into()).font(TextStyle::new(12.0, weight).mono().lh(18.0))
}
fn title(key: &str, k: &Kit) -> El {
    text(tr(key))
        .font(TextStyle::new(11.0, 700.0).mono().lh(16.5))
        .color(k.c.text_base)
}
fn copy_button(s: &AppState, k: &Kit, field: String, value: String) -> El {
    let copied = s
        .session_info
        .copied
        .as_ref()
        .is_some_and(|(current, _)| current == &field);
    let label = if copied {
        tr("session.copied")
    } else {
        s.session_info.display["copyTitles"][&field]
            .as_str()
            .unwrap_or("")
            .into()
    };
    row()
        .size(22.0, 22.0)
        .center()
        .radius(4.0)
        .border(1.0, k.c.border_weak)
        .hover_fill(k.c.hover)
        .role("button")
        .label(label)
        .focusable(true)
        .hit()
        .key(format!("session-copy-{field}"))
        .on_press_tx(move |s: &mut AppState, tx| {
            let revision = s.revision;
            let field = field.clone();
            tx.copy_then(
                crate::platform::clipboard_text(&value),
                move |s: &mut AppState, result, tx| {
                    if s.revision == revision && result.is_ok() {
                        s.session_info.copied = Some((field, Instant::now()));
                        tx.wake_after(Duration::from_millis(1400));
                    }
                },
            );
        })
        .child(
            icon(
                if copied {
                    &crate::icons::CHECK
                } else {
                    &crate::icons::COPY
                },
                12.0,
            )
            .color(if copied {
                k.c.text_accent
            } else {
                k.c.text_faint
            }),
        )
}
fn info_group(s: &AppState, k: &Kit, key: &str, rows: &Value) -> El {
    let list = rows.as_array().cloned().unwrap_or_default();
    let label_width = list
        .iter()
        .map(|value| {
            value["label"]
                .as_str()
                .unwrap_or("")
                .chars()
                .map(|ch| if ch.is_ascii() { 7.2 } else { 12.0 })
                .sum::<f32>()
        })
        .fold(0.0, f32::max);
    let mut group = col().w_full().gap(8.0);
    for item in list {
        let value = item["value"].as_str().unwrap_or("").to_owned();
        let field = item["copyField"].as_str();
        group = group.child(
            row()
                .w_full()
                .items_start()
                .gap(12.0)
                .child(
                    plain(item["label"].as_str().unwrap_or(""), 400.0)
                        .w(label_width)
                        .color(k.c.text_faint),
                )
                .child(
                    plain(value.clone(), 400.0)
                        .color(k.c.text_muted)
                        .grow(1.0)
                        .min_w(0.0)
                        .wrap(),
                )
                .child(if let Some(field) = field {
                    copy_button(s, k, field.into(), value)
                } else {
                    col().w(22.0)
                }),
        );
    }
    col().w_full().gap(6.0).child(title(key, k)).child(group)
}
fn number_group(k: &Kit, key: &str, rows: &[Value], right: bool) -> El {
    let width = rows
        .iter()
        .map(|value| {
            value[0]
                .as_str()
                .unwrap_or("")
                .chars()
                .map(|ch| if ch.is_ascii() { 7.2 } else { 12.0 })
                .sum::<f32>()
        })
        .fold(0.0, f32::max);
    let value_width = rows
        .iter()
        .map(|value| {
            value[1]
                .as_str()
                .unwrap_or("")
                .chars()
                .map(|ch| if ch.is_ascii() { 7.2 } else { 12.0 })
                .sum::<f32>()
        })
        .fold(0.0, f32::max);
    let mut list = col().w_full().gap(4.0);
    for item in rows {
        let value = plain(item[1].as_str().unwrap_or(""), 400.0).color(k.c.text_muted);
        list = list.child(
            row()
                .w_full()
                .items_start()
                .gap(if right { 14.0 } else { 12.0 })
                .child(
                    plain(item[0].as_str().unwrap_or(""), 400.0)
                        .w(width)
                        .color(k.c.text_faint),
                )
                .child(if right {
                    row().w(value_width).justify_end().child(value)
                } else {
                    value
                }),
        );
    }
    col().w_full().gap(6.0).child(title(key, k)).child(list)
}
fn widths(width: f32) -> [f32; 3] {
    if width <= 770.0 {
        return [360.0, 140.0, 190.0];
    }
    let target = (width - 80.0).max(690.0);
    let mut low = 0.0;
    let mut high = target / 0.55;
    for _ in 0..30 {
        let mid = (low + high) * 0.5;
        let sum = (mid * 1.7).max(360.0) + (mid * 0.55).max(140.0) + (mid * 0.75).max(190.0);
        if sum > target {
            high = mid;
        } else {
            low = mid;
        }
    }
    [
        (low * 1.7).max(360.0),
        (low * 0.55).max(140.0),
        (low * 0.75).max(190.0),
    ]
}
pub fn toolbar(s: &AppState, k: &Kit) -> El {
    if s.selected.is_empty() {
        return row();
    }
    let tokens = &s.session_info.raw["tokens"];
    let label = if s.session_info.display.is_object()
        && (tokens["input"].as_f64().unwrap_or(0.0) > 0.0
            || tokens["output"].as_f64().unwrap_or(0.0) > 0.0)
    {
        format!(
            "↑ {}  ↓ {}",
            s.session_info.display["tokenRows"][0][1]
                .as_str()
                .unwrap_or("0"),
            s.session_info.display["tokenRows"][1][1]
                .as_str()
                .unwrap_or("0")
        )
    } else {
        tr("session.title")
    };
    row()
        .h(crate::theme::TOOLBAR_HEIGHT)
        .px(12.0)
        .center_y()
        .role("button")
        .label(tr("session.title"))
        .focusable(true)
        .checked(s.session_info.open)
        .fill(if s.session_info.open {
            k.c.layer_03
        } else {
            rune::Color::TRANSPARENT
        })
        .hover_fill(k.c.hover)
        .hit()
        .on_press(|s: &mut AppState| {
            s.session_info.open = !s.session_info.open;
            if s.session_info.open {
                s.inspection.active = None;
            }
        })
        .key("session-stats-toggle")
        .child(
            text(label)
                .font(TextStyle::new(11.0, 400.0).mono())
                .color(k.c.text_muted),
        )
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if !s.session_info.open {
        return;
    }
    let width = s.session_info.rect[2].max(200.0);
    let columns = widths(width);
    let data = &s.session_info.display;
    let mut first = col().w(columns[0]).min_w(0.0).gap(20.0).child(info_group(
        s,
        k,
        "session.infoSection",
        &data["sessionRows"],
    ));
    if data["projectRows"]
        .as_array()
        .is_some_and(|rows| !rows.is_empty())
    {
        first = first.child(info_group(
            s,
            k,
            "session.projectSection",
            &data["projectRows"],
        ));
    }
    let mut tokens = data["tokenRows"].as_array().cloned().unwrap_or_default();
    tokens.extend(
        data["extraTokenRows"]
            .as_array()
            .into_iter()
            .flatten()
            .cloned(),
    );
    let surface = col()
        .w(width)
        .clip_rounded(0.0)
        .fill(k.c.layer_01)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .shadow(10.0, 28.0, rune::Color::BLACK.alpha(0.10))
        .py(12.0)
        .px(16.0)
        .child(if s.session_info.error {
            col()
                .gap(8.0)
                .child(plain(tr("message.operationFailed"), 400.0).color(k.c.text_muted))
                .child(
                    Button::new(tr("agents.runtime.retry"))
                        .variant(ButtonVariant::Ghost)
                        .on_press(|s: &mut AppState| s.session_info.source.clear())
                        .build(k),
                )
        } else if data.is_object() {
            row()
                .items_start()
                .gap(24.0)
                .child(first)
                .child(
                    number_group(
                        k,
                        "session.messages",
                        data["messageRows"]
                            .as_array()
                            .map(Vec::as_slice)
                            .unwrap_or(&[]),
                        false,
                    )
                    .w(columns[1]),
                )
                .child(number_group(k, "session.tokens", &tokens, true).w(columns[2]))
        } else {
            col().child(plain(tr("session.load"), 400.0).color(k.c.text_muted))
        })
        .key("session-info-panel");
    let rect = s.session_info.rect;
    layers.push(surface.absolute(rect[0], rect[1] + rect[3]));
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn desktop_columns_preserve_original_minimums_and_track_fractions() {
        assert_eq!(widths(637.0), [360.0, 140.0, 190.0]);
        let value = widths(1100.0);
        assert!((value.iter().sum::<f32>() - 1020.0).abs() < 0.001);
        assert!(value[0] >= 360.0 && value[1] >= 140.0 && value[2] >= 190.0);
    }
    #[test]
    fn late_formatting_cannot_replace_another_session() {
        let mut state = AppState::new();
        state.session_info.request = 2;
        state.session_info_done(Done {
            request: 1,
            revision: state.revision,
            locale: state.preferences.locale.clone(),
            result: Ok(json!({"sessionRows":[]})),
        });
        assert!(state.session_info.display.is_null());
    }
}
