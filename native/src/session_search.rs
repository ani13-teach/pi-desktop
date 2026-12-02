use crate::{
    bridge::encode_path,
    state::{AppState, Event, Phase},
};
use rune::Tx;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[derive(Default)]
pub struct Search {
    pub value: Value,
    pub loading: bool,
    pub failed: bool,
    signature: (bool, String, u64, String),
    request: u64,
    due: Option<Instant>,
    focus: bool,
    target: Option<Target>,
    pub highlight: Option<Highlight>,
}
struct Target {
    revision: u64,
    session: String,
    entry: String,
    block: usize,
    page: bool,
    waiting: bool,
    located: bool,
}
pub struct Highlight {
    pub revision: u64,
    pub entry: String,
    pub block: usize,
    pub start: Instant,
}
pub enum Done {
    Results {
        request: u64,
        query: String,
        locale: String,
        result: Result<Value, String>,
    },
}
impl AppState {
    pub fn toggle_session_search(&mut self) {
        self.search_open = !self.search_open;
        self.worktrees.open = false;
        self.session_search.focus = self.search_open;
    }
    pub fn session_search_done(&mut self, done: Done) {
        match done {
            Done::Results {
                request,
                query,
                locale,
                result,
            } if request == self.session_search.request
                && self.search_open
                && query == crate::composer::js_trim(&self.search.text)
                && locale == self.preferences.locale =>
            {
                self.session_search.loading = false;
                match result {
                    Ok(value) => {
                        self.session_search.value = value;
                        self.session_search.failed = false;
                    }
                    Err(_) => {
                        self.session_search.value = Value::Null;
                        self.session_search.failed = true;
                    }
                }
            }
            _ => {}
        }
    }
    pub(crate) fn cancel_search_position(&mut self) {
        self.session_search.target = None;
        self.session_search.highlight = None;
    }
    pub fn select_search_result(&mut self, index: usize) {
        let Some(row) = self.session_search.value["results"]
            .as_array()
            .and_then(|v| v.get(index))
            .cloned()
        else {
            return;
        };
        let session = &row["session"];
        let Some(id) = session["id"].as_str() else {
            return;
        };
        let cwd = session["cwd"].as_str().unwrap_or("");
        let root = session["projectRoot"].as_str().unwrap_or(cwd);
        let key = session["projectKey"].as_str().unwrap_or(root);
        if self.actions.busy.is_some()
            || self.quote.busy
            || self.settings.busy
            || self.maintenance.manual_busy()
        {
            return;
        }
        self.apply_project(cwd.into(), root.into(), key.into());
        if self.selected != id {
            self.select(id.into());
        }
        if self.selected != id {
            return;
        }
        self.session_search.target = row["entryId"].as_str().map(|entry| Target {
            revision: self.revision,
            session: id.into(),
            entry: entry.into(),
            block: row["blockIndex"].as_u64().unwrap_or(0) as usize,
            page: false,
            waiting: false,
            located: false,
        });
        self.session_search.highlight = None;
    }
    pub fn session_search_tick(&mut self, tx: &mut Tx) -> bool {
        if self.session_search.focus {
            self.session_search.focus = false;
            tx.focus("session-search-input", false);
            self.search.focused = true;
        }
        let mut changed = false;
        let query = crate::composer::js_trim(&self.search.text).to_owned();
        let sig = (
            self.search_open,
            query.clone(),
            self.sessions_version,
            self.preferences.locale.clone(),
        );
        if sig != self.session_search.signature {
            self.session_search.signature = sig;
            self.session_search.request += 1;
            self.session_search.value = Value::Null;
            self.session_search.failed = false;
            self.session_search.loading = self.search_open && !query.is_empty();
            self.session_search.due = self
                .session_search
                .loading
                .then(|| Instant::now() + Duration::from_millis(300));
            changed = true;
        }
        if let Some(due) = self.session_search.due {
            if due > Instant::now() {
                tx.wake_after(due.saturating_duration_since(Instant::now()));
            } else if self.client.is_some() {
                self.session_search.due = None;
                let request = self.session_search.request;
                let locale = self.preferences.locale.clone();
                self.worker(move|client,e|{let result=client.http(&format!("/api/sessions/search?q={}",encode_path(&query)),None).and_then(|response|client.call("native.composer-ui",json!({"operation":"session-search","response":response,"locale":locale})));e.send(Event::SessionSearch(Done::Results{request,query,locale,result}));});
            }
        }
        if self.session_search.highlight.as_ref().is_some_and(|h| {
            h.revision != self.revision || h.start.elapsed() >= Duration::from_millis(2500)
        }) {
            self.session_search.highlight = None;
            changed = true;
        } else if self.session_search.highlight.is_some() {
            tx.wake_after(Duration::from_millis(40));
            changed = true;
        }
        if let Some(mut target) = self.session_search.target.take() {
            if target.revision != self.revision || target.session != self.selected {
                return changed;
            }
            if self.phase == Phase::Loading {
                self.session_search.target = Some(target);
                return changed;
            }
            if let Some(index) = self.entry_ids.iter().position(|id| id == &target.entry) {
                let rows = crate::message_groups::project(self);
                let mut row_key = format!("message-{}", target.entry);
                for row in rows {
                    if let crate::message_groups::Row::Process { anchor, parts, .. } = row {
                        if parts.iter().any(|p| {
                            p.index == index
                                && p.blocks.as_ref().is_none_or(|r| r.contains(&target.block))
                        }) {
                            row_key =
                                format!("process-{}", crate::message_groups::key(self, anchor));
                            self.process_open
                                .insert(crate::message_groups::key(self, anchor), true);
                        }
                    }
                }
                self.history.wheel_up = false;
                self.history.hold = None;
                tx.stop_scroll("chat-scroll");
                if !target.located && self.messages[index]["role"] != "user" {
                    target.located = true;
                    tx.scroll_key_to(row_key, 0.0);
                    self.session_search.target = Some(target);
                    tx.wake_after(Duration::from_millis(16));
                    return true;
                }
                let key = if self.messages[index]["role"] == "user" {
                    format!("message-{}", target.entry)
                } else if self.messages[index]["content"].is_array() {
                    format!("message-text-{index}-{}", target.block)
                } else {
                    format!("message-text-{index}")
                };
                tx.scroll_key_to(key, 0.0);
                self.session_search.highlight = Some(Highlight {
                    revision: self.revision,
                    entry: target.entry,
                    block: target.block,
                    start: Instant::now(),
                });
                tx.wake_after(Duration::from_millis(40));
                changed = true;
            } else if self.history.busy.is_some() {
                self.session_search.target = Some(target);
            } else if !target.page
                && self.phase != Phase::Running
                && self.has_more
                && self.history.busy.is_none()
            {
                target.page = true;
                target.waiting = self.fetch_search_history();
                if target.waiting {
                    self.session_search.target = Some(target);
                    changed = true;
                }
            }
        }
        changed
    }
}
#[cfg(test)]
#[path = "session_search_tests.rs"]
mod tests;
pub fn highlight(s: &AppState, index: usize, block: Option<usize>) -> f32 {
    s.session_search
        .highlight
        .as_ref()
        .filter(|h| {
            h.revision == s.revision
                && s.entry_ids.get(index) == Some(&h.entry)
                && block.is_none_or(|b| b == h.block)
        })
        .map(|h| (1.0 - h.start.elapsed().as_secs_f32() / 2.5).clamp(0.0, 1.0))
        .unwrap_or(0.0)
}
pub fn view(s: &AppState, k: &rune_kit::Kit) -> Option<rune::El> {
    use rune::{ScrollSpec, Span, TextStyle, col, row, text};
    if !s.search_open || crate::composer::js_trim(&s.search.text).is_empty() {
        return None;
    }
    let search = &s.session_search;
    let rows = search.value["results"].as_array();
    let count = rows.map_or(0, Vec::len);
    let label = if search.failed {
        crate::i18n::t("sidebar.sessionSearchFailed")
    } else if search.loading {
        crate::i18n::t("sidebar.sessionSearching")
    } else if count == 0 {
        crate::i18n::t("sidebar.sessionSearchEmpty")
    } else {
        crate::i18n::t("sidebar.sessionSearchCount").replace("{count}", &count.to_string())
    };
    let mut list = col().w_full().child(
        text(label)
            .font(TextStyle::new(12.0, 400.0))
            .color(k.c.text_muted)
            .px(12.0)
            .py(8.0)
            .role("status"),
    );
    if search.value["truncated"] == true {
        list = list.child(
            text(crate::i18n::t("sidebar.sessionSearchPartial"))
                .font(TextStyle::new(12.0, 400.0))
                .color(k.c.text_muted)
                .px(12.0)
                .pb(8.0)
                .role("status"),
        );
    }
    if let Some(rows) = rows {
        for (i, v) in rows.iter().enumerate() {
            let snippet = format!(
                "{}{}{}",
                v["before"].as_str().unwrap_or(""),
                v["match"].as_str().unwrap_or(""),
                v["after"].as_str().unwrap_or("")
            );
            let start = v["before"].as_str().unwrap_or("").len();
            let end = start + v["match"].as_str().unwrap_or("").len();
            let spans = vec![
                Span::new(start, end)
                    .color(k.c.text_base)
                    .bg(k.c.text_accent.alpha(0.2), 2.0),
            ];
            list = list.child(
                col()
                    .w_full()
                    .px(12.0)
                    .py(8.0)
                    .gap(4.0)
                    .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
                    .fill(if v["session"]["id"] == s.selected {
                        k.c.text_accent.alpha(0.1)
                    } else {
                        rune::Color::TRANSPARENT
                    })
                    .role("button")
                    .label(format!(
                        "{} · {}",
                        v["title"].as_str().unwrap_or(""),
                        snippet
                    ))
                    .focusable(true)
                    .press_on_return()
                    .hover_fill(k.c.hover)
                    .hit()
                    .on_press(move |s: &mut AppState| s.select_search_result(i))
                    .child(
                        text(v["title"].as_str().unwrap_or("").to_owned())
                            .font(TextStyle::new(12.0, 500.0))
                            .color(k.c.text_base)
                            .nowrap()
                            .max_lines(1)
                            .truncate()
                            .w_full(),
                    )
                    .child(
                        row()
                            .w_full()
                            .gap(8.0)
                            .child(
                                text(v["session"]["cwd"].as_str().unwrap_or("").to_owned())
                                    .font(TextStyle::new(10.0, 400.0))
                                    .color(k.c.text_faint)
                                    .nowrap()
                                    .max_lines(1)
                                    .truncate()
                                    .grow(1.0)
                                    .min_w(0.0),
                            )
                            .child(
                                text(v["age"].as_str().unwrap_or("").to_owned())
                                    .font(TextStyle::new(10.0, 400.0))
                                    .color(k.c.text_faint),
                            ),
                    )
                    .child(
                        text(snippet)
                            .font(TextStyle::new(12.0, 400.0).lh(19.5))
                            .color(k.c.text_muted)
                            .spans(spans)
                            .wrap()
                            .w_full(),
                    )
                    .key(format!(
                        "session-search-result-{}",
                        v["session"]["id"].as_str().unwrap_or("")
                    )),
            );
        }
    }
    Some(
        col()
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .scroll(ScrollSpec::default())
            .child(list)
            .key("session-search-results"),
    )
}
