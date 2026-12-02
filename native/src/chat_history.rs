use crate::state::{AppState, Event};
use serde_json::{Value, json};
use std::{collections::HashSet, ops::Range};

#[derive(Default)]
pub struct History {
    pub cursor: Option<String>,
    pub visible: Range<usize>,
    pub wheel_up: bool,
    pub expanded: bool,
    pub standalone: HashSet<String>,
    pub busy: Option<u64>,
    pub ticket: u64,
    pub failed: bool,
    pub hold: Option<String>,
}
pub struct Page {
    pub context: (u64, String, Option<String>),
    pub ticket: u64,
    pub before: String,
    pub result: Result<Value, String>,
}
impl AppState {
    fn history_context(&self) -> (u64, String, Option<String>) {
        (
            self.revision,
            self.selected.clone(),
            self.active_leaf.clone(),
        )
    }
    pub fn history_visible(&mut self, range: Range<usize>) -> bool {
        let changed = self.minimap_visible(range.start);
        self.history.visible = range;
        if self.history.wheel_up && self.history.visible.start <= 2 && !self.history.failed {
            return self.fetch_older_history() || changed;
        }
        changed
    }
    pub fn pin_partial_history(&mut self) {
        for (index, _) in self
            .messages
            .iter()
            .enumerate()
            .take_while(|(_, message)| message["role"] != "user")
        {
            if let Some(id) = self.entry_ids.get(index).filter(|id| !id.is_empty()) {
                self.history.standalone.insert(id.clone());
            }
        }
    }
    pub fn fetch_older_history(&mut self) -> bool {self.fetch_history_page(50)}
    pub(crate) fn fetch_search_history(&mut self)->bool{self.fetch_history_page(200)}
    fn fetch_history_page(&mut self,limit:usize)->bool {
        if self.history.busy.is_some() || !self.has_more || self.selected.is_empty() {
            return false;
        }
        let Some(before) = self.history.cursor.clone() else {
            return false;
        };
        if self.client.is_none() || self.emitter.is_none() {
            return false;
        }
        self.pin_partial_history();
        self.history.ticket += 1;
        let ticket = self.history.ticket;
        self.history.busy = Some(ticket);
        self.history.failed = false;
        let context = self.history_context();
        self.worker(move |client, emitter| {
            let leaf = context.2.as_ref().map(|id| format!("&leafId={}", crate::bridge::encode_path(id))).unwrap_or_default();
            let result = client.http(&format!("/api/sessions/{}/context?tail={limit}&before={}&deferThinking=1&deferMedia=1{leaf}", crate::bridge::encode_path(&context.1), crate::bridge::encode_path(&before)), None)
                .map(|mut value| {
                    let mut images = Vec::new();
                    if let Some(messages) = value["context"]["messages"].as_array_mut() {
                        for message in messages {crate::attachments::prepare_message_images(message, &mut images);}
                    }
                    emitter.send(Event::Attachment(crate::attachments::AttachmentEvent::History(context.0, images)));
                    value
                });
            emitter.send(Event::HistoryPage(Page {context, ticket, before, result}));
        });
        true
    }
    pub fn history_page(&mut self, page: Page) {
        if page.context != self.history_context() || self.history.busy != Some(page.ticket) {
            return;
        }
        self.history.busy = None;
        let value = match page.result {
            Ok(value) => value,
            Err(error) => {
                self.history.failed = true;
                self.notice = error;
                return;
            }
        };
        self.history.hold = crate::message_groups::project(self)
            .get(self.history.visible.start)
            .map(|row| crate::message_groups::row_key(self, row));
        let context = &value["context"];
        let mut seen = self
            .entry_ids
            .iter()
            .filter(|id| !id.is_empty())
            .cloned()
            .collect::<HashSet<_>>();
        let mut older = Vec::new();
        let mut ids = Vec::new();
        for (index, message) in context["messages"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
        {
            let id = context["entryIds"][index].as_str().unwrap_or("");
            if matches!(message["role"].as_str(), Some("system" | "developer"))
                || id.is_empty()
                || !seen.insert(id.to_owned())
            {
                continue;
            }
            older.push(message.clone());
            ids.push(id.to_owned());
        }
        // A leading partial turn was already displayed as individual rows. Keep those rows
        // until explicit navigation, so finding its user entry cannot fold the reader away.
        self.pin_partial_history();
        self.entry_ids.resize(self.messages.len(), String::new());
        older.append(&mut self.messages);
        ids.append(&mut self.entry_ids);
        self.messages = older;
        self.entry_ids = ids;
        self.history.expanded = true;
        self.history.cursor = context["oldestEntryId"].as_str().map(str::to_owned);
        self.has_more =
            context["hasMore"] == true && self.history.cursor.as_deref() != Some(&page.before);
        self.tail = self.messages.len().clamp(50, 1000);
        self.images.retain_messages(&self.messages);
    }
    pub fn keep_older_history(&self, context: &Value) -> Value {
        if !self.history.expanded && !self.history.wheel_up {
            return context.clone();
        }
        let incoming = context["entryIds"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect::<HashSet<_>>();
        let mut messages = Vec::new();
        let mut ids = Vec::new();
        for (index, message) in self.messages.iter().enumerate() {
            let Some(id) = self
                .entry_ids
                .get(index)
                .filter(|id| !id.is_empty() && !incoming.contains(id.as_str()))
            else {
                continue;
            };
            messages.push(message.clone());
            ids.push(Value::String(id.clone()));
        }
        messages.extend(
            context["messages"]
                .as_array()
                .into_iter()
                .flatten()
                .cloned(),
        );
        ids.extend(
            context["entryIds"]
                .as_array()
                .into_iter()
                .flatten()
                .cloned(),
        );
        let mut value = context.clone();
        value["messages"] = messages.into();
        value["entryIds"] = ids.into();
        value["oldestEntryId"] = self.history.cursor.clone().into();
        value["hasMore"] = self.has_more.into();
        value
    }
    pub fn sync_user_entry_ids(&mut self, context: &Value) {
        self.entry_ids.resize(self.messages.len(), String::new());
        let mut before = self.messages.len();
        for (source, message) in context["messages"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or(&[])
            .iter()
            .enumerate()
            .rev()
        {
            if message["role"] != "user" || message["timestamp"].is_null() {
                continue;
            }
            let Some(id) = context["entryIds"][source]
                .as_str()
                .filter(|id| !id.is_empty())
            else {
                continue;
            };
            if let Some(index) = self.entry_ids.iter().position(|entry| entry == id) {
                before = before.min(index);
                continue;
            }
            let body = crate::message_actions::content(message, None);
            if let Some(index) = (0..before).rev().find(|&index| {
                let current = &self.messages[index];
                self.entry_ids[index].is_empty()
                    && current["role"] == "user"
                    && current["nativePendingEcho"] != true
                    && current["timestamp"] == message["timestamp"]
                    && crate::message_actions::content(current, None) == body
            }) {
                self.entry_ids[index] = id.to_owned();
                before = index;
            }
        }
    }
    pub fn history_tick(&mut self, tx: &mut rune::Tx) {
        if let Some(key) = self.history.hold.take() {
            tx.stop_scroll("chat-scroll");
            tx.keep_on_screen(key);
        }
    }
    pub fn history_loaded(&mut self, context: &Value, preserve: bool) {
        if !preserve {
            self.history = Default::default();
        } else {
            self.history.busy = None;
            self.history.ticket += 1;
        }
        self.history.cursor = context["oldestEntryId"].as_str().map(str::to_owned);
        self.has_more = context["hasMore"] == true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn real_scroll_structure_holds_top_reader_when_a_page_arrives() {
        let mut s = AppState::new();
        s.phase = crate::state::Phase::Idle;
        s.selected = "history".into();
        s.has_more = true;
        s.history.cursor = Some("entry-110".into());
        s.messages=(110..160).map(|i|json!({"role":if i%2==0 {"user"}else{"assistant"},"content":format!("Memory comparison history {i}.\n\nRepeated historical content.")})).collect();
        s.entry_ids = (110..160).map(|i| format!("entry-{i}")).collect();
        s.minimap.items = (0..80)
            .map(|i| json!({"entryId":format!("entry-{}",i*2),"preview":format!("Question {i}")}))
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
        for _ in 0..30 {
            rt.frame(1.0 / 60.0);
        }
        rt.update(|s, tx| s.jump_question("entry-110".into(), tx));
        for _ in 0..30 {
            rt.frame(1.0 / 60.0);
        }
        let viewport = rt.presented("chat-scroll").unwrap().0;
        assert!(viewport[3] < 650.0, "viewport {viewport:?}");
        let before = rt.presented("message-entry-110").unwrap().0[1];
        rt.set_wheel_glide(true);
        rt.wheel_event(
            rune::WheelEvent::new(0.0, 60.0)
                .at(viewport[0] + 80.0, viewport[1] + 100.0)
                .notch(true),
        );
        for _ in 0..2 {
            rt.frame(1.0 / 60.0);
        }
        let after = rt
            .presented("message-entry-110")
            .expect("wheel must stay near top")
            .0[1];
        assert!(
            after >= before && after - before <= 100.0,
            "wheel {before} -> {after}"
        );
        rt.update(|s,tx|{s.history.busy=Some(1);s.history_page(Page{context:s.history_context(),ticket:1,before:"entry-110".into(),result:Ok(json!({"context":{"messages":(60..110).map(|i|json!({"role":if i%2==0 {"user"}else{"assistant"},"content":format!("Earlier {i}")})).collect::<Vec<_>>(),"entryIds":(60..110).map(|i|format!("entry-{i}")).collect::<Vec<_>>(),"oldestEntryId":"entry-60","hasMore":true}}))});s.history_tick(tx);});
        for _ in 0..30 {
            rt.frame(1.0 / 60.0);
            let y = rt
                .presented("message-entry-110")
                .expect("same reader row")
                .0[1];
            assert!((y - after).abs() <= 1.0, "page {after} -> {y}");
        }
    }
    #[test]
    fn pages_deduplicate_keep_later_live_messages_and_do_not_change_running_or_draft() {
        let mut s = AppState::new();
        s.selected = "one".into();
        s.phase = crate::state::Phase::Running;
        s.messages = vec![
            json!({"role":"assistant","content":"kept"}),
            json!({"role":"user","content":"live"}),
        ];
        s.entry_ids = vec!["b".into(), String::new()];
        s.history.busy = Some(1);
        s.history_page(Page {context:s.history_context(),ticket:1,before:"b".into(),result:Ok(json!({"context":{"messages":[{"role":"user","content":"older"},{"role":"assistant","content":"duplicate"}],"entryIds":["a","b"],"oldestEntryId":"a","hasMore":true}}))});
        assert_eq!(s.entry_ids, vec!["a", "b", ""]);
        assert_eq!(s.messages[1]["content"], "kept");
        assert!(s.history.standalone.contains("b"));
        assert!(s.phase == crate::state::Phase::Running);
        assert!(s.has_more);
        let merged=s.keep_older_history(&json!({"messages":[{"role":"assistant","content":"new"}],"entryIds":["c"],"oldestEntryId":"c","hasMore":true}));
        assert_eq!(merged["entryIds"], json!(["a", "b", "c"]));
        assert_eq!(merged["oldestEntryId"], "a");
    }
    #[test]
    fn completing_a_leading_partial_turn_does_not_fold_its_already_displayed_process_rows() {
        let mut s = AppState::new();
        s.phase = crate::state::Phase::Idle;
        s.selected = "history".into();
        s.messages = vec![
            json!({"role":"assistant","content":[{"type":"thinking","thinking":"already reading this"},{"type":"toolCall","id":"t","name":"read","arguments":{}}]}),
            json!({"role":"toolResult","toolCallId":"t","content":[]}),
            json!({"role":"assistant","content":[{"type":"text","text":"answer"}]}),
        ];
        s.entry_ids = vec!["b".into(), "c".into(), "d".into()];
        s.history.busy = Some(1);
        s.history_page(Page{context:s.history_context(),ticket:1,before:"b".into(),result:Ok(json!({"context":{"messages":[{"role":"user","content":"older question"}],"entryIds":["a"],"oldestEntryId":"a","hasMore":false}}))});
        let keys = crate::message_groups::project(&s)
            .iter()
            .map(|row| crate::message_groups::row_key(&s, row))
            .collect::<Vec<_>>();
        assert!(keys.contains(&"message-b".into()));
        assert!(!keys.contains(&"message-c".into()));
        assert_eq!(s.messages[2]["role"],"toolResult");
        assert_eq!(s.messages[2]["toolCallId"],"t");
        s.history.standalone.clear();
        assert!(
            crate::message_groups::project(&s)
                .iter()
                .any(|row| matches!(row, crate::message_groups::Row::Process { .. }))
        );
    }
    #[test]
    fn live_user_identity_pairs_in_reverse_order_without_collapsing_equal_sends_or_promoting_placeholders()
     {
        let mut s = AppState::new();
        s.messages = vec![
            json!({"role":"user","content":"same","timestamp":42}),
            json!({"role":"user","content":"same","timestamp":42}),
            json!({"role":"user","content":"pending","timestamp":43,"nativePendingEcho":true}),
        ];
        s.sync_user_entry_ids(&json!({"messages":[{"role":"user","content":"same","timestamp":42},{"role":"user","content":"same","timestamp":42},{"role":"user","content":"pending","timestamp":43}],"entryIds":["first","second","pending"]}));
        assert_eq!(s.entry_ids, vec!["first", "second", ""]);
        assert_eq!(s.messages.len(), 3);
        assert!(s.messages[2]["nativePendingEcho"] == true);
    }
    #[test]
    fn stale_page_and_repeated_cursor_do_not_replace_other_branch_or_loop() {
        let mut s = AppState::new();
        s.selected = "one".into();
        s.history.busy = Some(1);
        s.history_page(Page {
            context: (s.revision, "other".into(), None),
            ticket: 1,
            before: "a".into(),
            result: Ok(json!({})),
        });
        assert_eq!(s.history.busy, Some(1));
        s.history_page(Page {
            context: s.history_context(),
            ticket: 1,
            before: "a".into(),
            result: Ok(json!({"context":{"oldestEntryId":"a","hasMore":true}})),
        });
        assert!(!s.has_more);
        assert!(s.history.busy.is_none());
    }
}
