use crate::state::{AppState, Event};
use rune::Tx;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    time::{Duration, Instant},
};
#[derive(Default)]
pub struct Tools {
    context: (u64, String),
    request: u64,
    working: Option<u64>,
    due: Option<Instant>,
    source: Value,
    rows: HashMap<(usize, usize), (Value, Value)>,
    written: HashMap<usize,(String,Vec<Value>)>,
    pub expanded: HashSet<String>,
    pub partial: HashMap<String, Value>,
    pub dirty: bool,
    pub media: crate::tool_media::Media,
}
pub struct Done {
    revision: u64,
    session: String,
    request: u64,
    source: Value,
    result: Result<Value, String>,
}
pub fn key(s: &AppState, index: usize, block: usize) -> String {
    format!(
        "{}:{}:{block}",
        s.selected,
        crate::message_groups::key(s, index)
    )
}
fn results(s: &AppState) -> HashMap<&str, &Value> {
    let mut values: HashMap<_, _> = s
        .tool_cards
        .partial
        .iter()
        .map(|(id, value)| (id.as_str(), value))
        .collect();
    for message in &s.messages {
        if message["role"] == "toolResult" {
            if let Some(id) = message["toolCallId"].as_str() {
                values.insert(id, message);
            }
        }
    }
    values
}
fn input(s: &AppState, index: usize, block_index: usize, result: Option<&Value>) -> Value {
    let original = &s.messages[index]["content"][block_index];
    let expanded = s.tool_cards.expanded.contains(&key(s, index, block_index));
    let mut block = if expanded {
        original.clone()
    } else {
        let mut value = json!({"type":"toolCall"});
        for name in ["id", "name", "toolCallId", "toolName", "displayOrigin"] {
            if !original[name].is_null() {
                value[name] = original[name].clone();
            }
        }
        value
    };
    let mut value = json!({"index":index,"blockIndex":block_index,"timestamp":s.messages[index]["timestamp"],"streaming":crate::message_metadata::live(s,index),"expanded":expanded});
    if !expanded {
        for name in ["rawInput", "partialJson", "partialArgs"] {
            if original[name].is_string() {
                block[name] = "".into();
            }
        }
        if original["customInput"]["property"]
            .as_str()
            .is_some_and(|name| original["arguments"][name].is_string())
        {
            block["rawInput"] = "".into();
        }
        let field = if original["input"].is_object() {
            "input"
        } else {
            "arguments"
        };
        if let Some(args) = original[field].as_object() {
            let picked = ["command", "path", "file_path", "pattern", "query"]
                .into_iter()
                .find(|name| args.contains_key(*name))
                .map(str::to_owned)
                .or_else(|| args.keys().next().cloned());
            let mut slim = json!({});
            if let Some(name) = picked {
                slim[&name] = args[&name].clone();
            }
            for name in ["path","file_path"]{if let Some(path)=args.get(name){slim[name]=path.clone();}}
            block[field] = slim;
        }
    }
    value["block"] = block;
    if let Some(result) = result {
        value["result"] = if expanded {
            result.clone()
        } else {
            json!({"content":[],"isError":result["isError"]==true,"timestamp":result["timestamp"],"details":{"kind":result["details"]["kind"],"sessionId":result["details"]["sessionId"]}})
        };
    }
    value
}
fn source(s: &AppState) -> Value {
    let results = results(s);
    let mut items = vec![];
    for (index, message) in s.messages.iter().enumerate() {
        if message["role"] == "bashExecution" {items.push(crate::chat_shell::item(s,index));continue;}
        if message["role"] != "assistant" {
            continue;
        }
        for (block_index, block) in message["content"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
        {
            if block["type"] != "toolCall" {
                continue;
            }
            let id = block["id"]
                .as_str()
                .or_else(|| block["toolCallId"].as_str())
                .unwrap_or("");
            items.push(input(s, index, block_index, results.get(id).copied()));
        }
    }
    let written_turns=crate::message_groups::project(s).into_iter().filter_map(|row|{
        let crate::message_groups::Row::Message(part)=row else{return None;};
        if part.blocks.is_none()||!part.usage||s.messages[part.index]["role"]!="assistant"{return None;}
        let start=(0..part.index).rev().find(|index|s.messages[*index]["role"]=="user"||(s.messages[*index]["role"]=="custom"&&s.messages[*index]["customType"]=="compaction"))?;
        let tools=items.iter().filter(|item|item["message"]["role"]!="bashExecution"&&item["index"].as_u64().is_some_and(|index|index>start as u64&&index<=part.index as u64)).map(|item|json!({"index":item["index"],"blockIndex":item["blockIndex"]})).collect::<Vec<_>>();
        if tools.is_empty(){return None;}Some(json!({"index":part.index,"tools":tools}))
    }).collect::<Vec<_>>();
    json!({"operation":"tool-display","items":items,"writtenTurns":written_turns,"cwd":s.loaded_session_cwd().unwrap_or(&s.cwd.text)})
}
#[cfg(test)]
#[path = "tool_calls_tests.rs"]
mod tests;
impl AppState {
    pub fn written_files(&self,index:usize)->&[Value]{if self.tool_cards.context!=(self.revision,self.selected.clone()){return &[];}self.tool_cards.written.get(&index).filter(|(key,_)|*key==crate::message_groups::key(self,index)).map(|(_,files)|files.as_slice()).unwrap_or(&[])}
    pub fn tool_scope(&mut self) -> bool {
        let context = (self.revision, self.selected.clone());
        if self.tool_cards.context == context {
            return false;
        }
        let request = self.tool_cards.request + 1;
        self.shell.outputs.clear();
        self.tool_cards = Tools {
            context,
            request,
            dirty: true,
            ..Default::default()
        };
        true
    }
    pub fn tool_tick(&mut self, tx: &mut Tx) -> bool {
        let changed = self.tool_scope();
        self.tool_media_tick();
        if !self.tool_cards.dirty || self.client.is_none() || self.tool_cards.working.is_some() {
            return changed;
        }
        let due = *self
            .tool_cards
            .due
            .get_or_insert_with(|| Instant::now() + Duration::from_millis(40));
        if due > Instant::now() {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return changed;
        }
        self.tool_cards.due = None;
        self.tool_cards.dirty = false;
        let next = source(self);
        if self.tool_cards.source == next {
            return changed;
        }
        self.tool_cards.source = next.clone();
        self.tool_cards.request += 1;
        let request = self.tool_cards.request;
        self.tool_cards.working = Some(request);
        let revision = self.revision;
        let session = self.selected.clone();
        self.worker(move |client, emitter| {
            let result = client.call("native.composer-ui", next.clone());
            emitter.send(Event::ToolDisplay(Done {
                revision,
                session,
                request,
                source: next,
                result,
            }));
        });
        changed
    }
    pub fn tool_done(&mut self, done: Done) {
        if done.revision != self.revision
            || done.session != self.selected
            || self.tool_cards.working != Some(done.request)
        {
            return;
        }
        self.tool_cards.working = None;
        if done.source != source(self) {
            self.tool_cards.dirty = true;
            return;
        }
        match done.result {
            Ok(value) => {
                let mut rows = HashMap::new();
                for row in value["items"].as_array().into_iter().flatten() {
                    let index = row["index"].as_u64().unwrap_or(u64::MAX) as usize;
                    let block = row["blockIndex"].as_u64().unwrap_or(u64::MAX) as usize;
                    if let Some(input) = done.source["items"].as_array().and_then(|items| {
                        items.iter().find(|input| {
                            input["index"] == row["index"]
                                && input["blockIndex"] == row["blockIndex"]
                        })
                    }) {
                        rows.insert((index, block), (input.clone(), row.clone()));
                    }
                }
                self.tool_cards.rows = rows;
                self.tool_cards.written=value["written"].as_array().into_iter().flatten().filter_map(|turn|{
                    let index=usize::try_from(turn["index"].as_u64()?).ok()?;
                    let files=turn["files"].as_array()?.iter().filter(|file|file["filePath"].is_string()&&file["name"].is_string()).cloned().collect::<Vec<_>>();
                    Some((index,(crate::message_groups::key(self,index),files)))
                }).collect();
            }
            Err(_) => {
                self.tool_cards.source = Value::Null;
                self.tool_cards.dirty = true;
                self.tool_cards.due = Some(Instant::now() + Duration::from_secs(5));
            }
        }
    }
    pub fn tool_display(&self, index: usize, block: usize) -> Option<&Value> {
        if self.tool_cards.context != (self.revision, self.selected.clone()) {
            return None;
        }
        let (old, row) = self.tool_cards.rows.get(&(index, block))?;
        if self.messages.get(index)?["role"]=="bashExecution" {return (old==&crate::chat_shell::item(self,index)).then_some(row);}
        let value = self.messages.get(index)?.get("content")?.get(block)?;
        let id = value["id"]
            .as_str()
            .or_else(|| value["toolCallId"].as_str())
            .unwrap_or("");
        let result = self
            .messages
            .iter()
            .rev()
            .find(|message| message["role"] == "toolResult" && message["toolCallId"] == id)
            .or_else(|| self.tool_cards.partial.get(id));
        if self.tool_cards.expanded.contains(&key(self, index, block)) {
            let valid = old["block"] == *value
                && result
                    .map(|result| &old["result"] == result)
                    .unwrap_or_else(|| old["result"].is_null())
                && old["timestamp"] == self.messages[index]["timestamp"]
                && old["streaming"] == crate::message_metadata::live(self, index)
                && old["expanded"] == true;
            valid.then_some(row)
        } else {
            (old == &input(self, index, block, result)).then_some(row)
        }
    }
    pub fn tool_event(&mut self, event: &Value) {
        self.tool_scope();
        let kind = event["type"].as_str().unwrap_or("");
        let Some(id) = event["toolCallId"].as_str() else {
            return;
        };
        if kind == "tool_execution_end" {
            self.tool_cards.partial.remove(id);
        } else if kind == "tool_execution_update"
            && matches!(event["toolName"].as_str(), Some("bash" | "powershell"))
            && event["partialResult"]["content"].is_array()
        {
            let mut result = event["partialResult"].clone();
            result["role"] = "toolResult".into();
            result["toolCallId"] = id.into();
            result["toolName"] = event["toolName"].clone();
            self.tool_cards.partial.insert(id.into(), result);
        }
    }
    pub fn tool_delta(&mut self, delta: &Value) {
        self.tool_scope();
        let kind = delta["type"].as_str().unwrap_or("");
        if !matches!(kind, "toolcall_start" | "toolcall_delta" | "toolcall_end") {
            return;
        }
        let index = delta["contentIndex"].as_u64().unwrap_or(u64::MAX) as usize;
        if index > 1000 {
            return;
        }
        let Some(message) = self
            .messages
            .last_mut()
            .filter(|message| message["role"] == "assistant")
        else {
            return;
        };
        let Some(blocks) = message["content"].as_array_mut() else {
            return;
        };
        while blocks.len() <= index {
            blocks.push(json!({"type":"text","text":""}));
        }
        if kind == "toolcall_end" {
            blocks[index] = json!({"type":"toolCall","id":delta["toolCall"]["id"],"name":delta["toolCall"]["name"],"arguments":delta["toolCall"]["arguments"]});
        } else {
            if blocks[index]["type"] != "toolCall" {
                if !delta["toolName"].is_string() {
                    return;
                }
                blocks[index] =
                    json!({"type":"toolCall","id":"","name":"","arguments":{},"rawInput":""});
            }
            for (field, source) in [("id", "id"), ("name", "toolName")] {
                if let Some(value) = delta[source].as_str() {
                    if kind == "toolcall_start" || !value.is_empty() {
                        blocks[index][field] = value.into();
                    }
                }
            }
            if kind == "toolcall_delta" {
                let old = blocks[index]["rawInput"].as_str().unwrap_or("");
                let added = delta["delta"].as_str().unwrap_or("");
                if old.len() + added.len() <= 4 * 1024 * 1024 {
                    blocks[index]["rawInput"] = format!("{old}{added}").into();
                }
            }
        }
        if delta["displayOrigin"].is_string() {
            blocks[index]["displayOrigin"] = delta["displayOrigin"].clone();
        }
    }
}
