use crate::state::{AppState, Event, Phase};
use rune::Tx;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    time::{Duration, Instant},
};
pub static TOKEN_ARROW: rune::Icon = rune::Icon {
    name: "MESSAGE_TOKEN_ARROW",
    view: 10.0,
    body: r#"<g fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="1.5" x2="5" y2="8.5"/><polyline points="2 6 5 8.5 8 6"/></g>"#,
};
#[derive(Default)]
pub struct Metadata {
    pub dirty: bool,
    context: (u64, String),
    request: u64,
    working: Option<u64>,
    due: Option<Instant>,
    source: Value,
    rows: HashMap<usize, (Value, Value)>,
    pub compactions_open: HashSet<String>,
}
pub struct Done {
    revision: u64,
    session: String,
    request: u64,
    source: Value,
    result: Result<Value, String>,
}
pub fn live(s: &AppState, index: usize) -> bool {
    s.phase == Phase::Running
        && s.stream.assistant_live
        && index + 1 == s.messages.len()
        && s.messages
            .get(index)
            .is_some_and(|message| message["role"] == "assistant")
}
fn projection(s: &AppState, index: usize) -> Value {
    let value = &s.messages[index];
    if value["role"] == "custom" && value["customType"] == "compaction" {
        return json!({"index":index,"summary":crate::state::message_text(value)});
    }
    let mut message = json!({"role":"assistant","model":value["model"].as_str().unwrap_or(""),"provider":value["provider"].as_str().unwrap_or("")});
    for key in [
        "usage",
        "generationMetrics",
        "generationSummary",
        "stopReason",
        "errorMessage",
    ] {
        if !value[key].is_null() {
            message[key] = value[key].clone();
        }
    }
    json!({"index":index,"streaming":live(s,index),"message":message})
}
fn source(s: &AppState) -> Value {
    let mut models = json!({});
    let mut providers = json!({});
    for model in &s.models {
        if let (Some(provider), Some(id), Some(name)) = (
            model["provider"].as_str(),
            model["id"].as_str(),
            model["name"].as_str(),
        ) {
            models[format!("{provider}:{id}")] = name.into();
            if let Some(label) = model["providerLabel"].as_str() {
                providers[provider] = label.into();
            }
        }
    }
    let messages: Vec<_> = s
        .messages
        .iter()
        .enumerate()
        .filter(|(_, message)| message["role"] == "assistant")
        .map(|(index, _)| projection(s, index))
        .collect();
    let compactions: Vec<_> = s
        .messages
        .iter()
        .enumerate()
        .filter(|(_, message)| {
            message["role"] == "custom"
                && message["customType"] == "compaction"
                && message["display"] != false
        })
        .map(|(index, _)| projection(s, index))
        .collect();
    json!({"operation":"message-metadata","messages":messages,"compactions":compactions,"modelNames":models,"providerNames":providers})
}
impl AppState {
    pub fn metadata_tick(&mut self, tx: &mut Tx) -> bool {
        let context = (self.revision, self.selected.clone());
        let mut changed = false;
        if self.metadata.context != context {
            let request = self.metadata.request + 1;
            self.metadata = Metadata {
                context,
                request,
                dirty: true,
                ..Default::default()
            };
            changed = true;
        }
        if !self.metadata.dirty || self.client.is_none() || self.metadata.working.is_some() {
            return changed;
        }
        let due = *self
            .metadata
            .due
            .get_or_insert_with(|| Instant::now() + Duration::from_millis(40));
        if due > Instant::now() {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return changed;
        }
        self.metadata.due = None;
        self.metadata.dirty = false;
        let next = source(self);
        if self.metadata.source == next {
            return changed;
        }
        self.metadata.source = next.clone();
        self.metadata.request += 1;
        let request = self.metadata.request;
        self.metadata.working = Some(request);
        let revision = self.revision;
        let session = self.selected.clone();
        self.worker(move |client, emitter| {
            let result = client.call("native.composer-ui", next.clone());
            emitter.send(Event::MessageMetadata(Done {
                revision,
                session,
                request,
                source: next,
                result,
            }));
        });
        changed
    }
    pub fn metadata_done(&mut self, done: Done) {
        if done.revision != self.revision
            || done.session != self.selected
            || self.metadata.working != Some(done.request)
        {
            return;
        }
        self.metadata.working = None;
        if done.source != source(self) {
            self.metadata.dirty = true;
            return;
        }
        if done.result.is_err() {
            self.metadata.source = Value::Null;
            self.metadata.dirty = true;
            self.metadata.due = Some(Instant::now() + Duration::from_secs(5));
            return;
        }
        if let Ok(result) = done.result {
            let inputs: Vec<_> = done.source["messages"]
                .as_array()
                .into_iter()
                .flatten()
                .chain(done.source["compactions"].as_array().into_iter().flatten())
                .collect();
            self.metadata.rows.clear();
            for row in result["messages"].as_array().into_iter().flatten() {
                let Some(index) = row["index"].as_u64().map(|index| index as usize) else {
                    continue;
                };
                if let Some(input) = inputs.iter().find(|input| input["index"] == index) {
                    self.metadata
                        .rows
                        .insert(index, ((**input).clone(), row.clone()));
                }
            }
        }
    }
    pub fn message_metadata(&self, index: usize) -> Option<&Value> {
        if self.metadata.context != (self.revision, self.selected.clone())
            || index >= self.messages.len()
        {
            return None;
        }
        self.metadata
            .rows
            .get(&index)
            .filter(|(input, _)| *input == projection(self, index))
            .map(|(_, display)| display)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn state() -> AppState {
        let mut s = AppState::new();
        s.selected = "fixture".into();
        s.messages = vec![
            json!({"role":"assistant","provider":"p","model":"m","usage":{"input":10,"output":20,"cacheRead":30,"cacheWrite":40},"generationSummary":{"durationMs":2400,"outputTokens":20,"estimated":false}}),
        ];
        s.metadata.context = (s.revision, s.selected.clone());
        s
    }
    #[test]
    fn assistant_stream_ends_before_tools_and_keeps_sdk_progress() {
        let mut s = state();
        s.messages.clear();
        s.phase = Phase::Running;
        s.agent(json!({"type":"message_start","message":{"role":"assistant","content":[],"model":"m","provider":"p"}}));
        assert!(live(&s, 0));
        s.agent(json!({"type":"message_update","assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"中文","generationMetrics":{"estimatedTokens":2}}}));
        assert_eq!(s.messages[0]["generationMetrics"]["estimatedTokens"], 2);
        s.agent(json!({"type":"message_end","message":{"role":"assistant","model":"m","provider":"p","content":[{"type":"text","text":"中文"}],"generationSummary":{"durationMs":2400,"outputTokens":2,"estimated":false}}}));
        assert!(!live(&s, 0));
        assert!(s.phase == Phase::Running);
        assert_eq!(s.messages[0]["generationSummary"]["durationMs"], 2400);
    }
    #[test]
    fn metadata_projection_omits_full_transcript_and_keeps_sdk_summary() {
        let mut s = state();
        s.messages[0]["content"] =
            json!([{"type":"thinking","thinking":"private"},{"type":"text","text":"正文"}]);
        let value = source(&s);
        assert!(value["messages"][0]["message"]["content"].is_null());
        assert_eq!(
            value["messages"][0]["message"]["generationSummary"],
            s.messages[0]["generationSummary"]
        );
    }
    #[test]
    fn shifted_or_changed_messages_never_borrow_other_cached_metadata() {
        let mut s = state();
        s.metadata
            .rows
            .insert(0, (projection(&s, 0), json!({"modelLabel":"Name"})));
        assert_eq!(s.message_metadata(0).unwrap()["modelLabel"], "Name");
        s.messages[0]["usage"]["output"] = 21.into();
        assert!(s.message_metadata(0).is_none());
        s.revision += 1;
        assert!(s.message_metadata(0).is_none());
    }
    #[test]
    fn compaction_projection_and_file_lists_keep_scope_and_original_limits() {
        for width in [900.0, 1100.0] {
            let mut s = state();
            s.phase = Phase::Idle;
            s.messages = vec![
                json!({"role":"custom","customType":"compaction","content":"summary","timestamp":12}),
            ];
            s.entry_ids = vec!["summary-entry".into()];
            let input = projection(&s, 0);
            assert_eq!(input["summary"], "summary");
            assert!(source(&s)["messages"].as_array().unwrap().is_empty());
            assert_eq!(source(&s)["compactions"][0], input);
            let parsed = json!({"index":0,"body":"### 中文摘要\n\nOnly trailing metadata removed.","readFiles":(0..50).map(|n|format!("C:/中文/{n}/{}","very-long-path/".repeat(8))).collect::<Vec<_>>(),"modifiedFiles":["C:/修改.ts"]});
            s.metadata.working = Some(7);
            s.metadata_done(Done {
                revision: s.revision,
                session: s.selected.clone(),
                request: 7,
                source: source(&s),
                result: Ok(json!({"messages":[parsed]})),
            });
            assert!(s.message_metadata(0).is_some());
            let mut rt = rune::Runtime::new(
                s,
                crate::view::view,
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..4 {
                rt.frame(1.0 / 60.0);
            }
            assert!(rt.find("generate-title").is_none());
            assert!(rt.find("full-history").is_none());
            assert!(rt.find("system-info").is_some());
            assert!(rt.find("tools-info").is_some());
            assert!(rt.presented("compaction-card-0").is_some());
            assert!(rt.find("compaction-files-toggle-0").is_some());
            assert!(rt.find("compaction-files-0-read").is_none());
            rt.update(|_, tx| {
                tx.focus("compaction-files-toggle-0", true);
            });
            rt.frame(0.0);
            rt.key(rune::KeyEvent {
                key: rune::Key::Enter,
                mods: rune::Mods::default(),
            });
            for _ in 0..4 {
                rt.frame(1.0 / 60.0);
            }
            let list = rt.presented("compaction-files-0-read").unwrap().0;
            assert!(list[3] <= 180.1, "{width}: {list:?}");
            let card = rt.presented("compaction-card-0").unwrap().0;
            assert!(
                card[1] + card[3] >= list[1] + list[3],
                "card {card:?} list {list:?}"
            );
            rt.update(|s, _| {
                s.messages[0]["content"] = "changed".into();
                assert!(s.message_metadata(0).is_none());
                s.selected = "other".into();
                assert!(s.message_metadata(0).is_none());
            });
        }
    }
    #[test]
    fn stale_replies_never_reset_current_worker_or_apply_old_labels() {
        let mut s = state();
        s.metadata.working = Some(7);
        let old = source(&s);
        s.metadata_done(Done {
            revision: s.revision,
            session: s.selected.clone(),
            request: 6,
            source: old.clone(),
            result: Ok(json!({"messages":[{"index":0,"modelLabel":"Old"}]})),
        });
        assert_eq!(s.metadata.working, Some(7));
        s.messages[0]["model"] = "new".into();
        s.metadata_done(Done {
            revision: s.revision,
            session: s.selected.clone(),
            request: 7,
            source: old,
            result: Ok(json!({"messages":[{"index":0,"modelLabel":"Old"}]})),
        });
        assert!(s.metadata.rows.is_empty());
        assert!(s.metadata.dirty);
        assert_eq!(s.metadata.working, None);
    }
}
