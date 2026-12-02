use crate::{
    attachments::Attachment,
    bridge::{Client, decode, encode_path},
    state::{AppState, Event},
};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
#[derive(Default)]
pub struct Media {
    pub cache: HashMap<String, Result<Attachment, String>>,
    pending: HashSet<String>,
    wanted: HashSet<String>,
    sequence: u64,
}
pub struct Done {
    revision: u64,
    session: String,
    url: String,
    result: Result<Attachment, String>,
}
pub fn lazy_url<'a>(s: &AppState, image: &'a Value) -> Option<&'a str> {
    let url = image["source"]["url"].as_str()?;
    let rest = url.strip_prefix(&format!(
        "/api/sessions/{}/entries/",
        encode_path(&s.selected)
    ))?;
    let (entry, index) = rest.split_once("/tool-result-image?blockIndex=")?;
    if entry.is_empty()
        || entry.contains('/')
        || entry.contains("..")
        || index.parse::<u64>().is_err()
    {
        return None;
    }
    Some(url)
}
fn fetch(client: &Client, url: &str, id: &str) -> Result<Attachment, String> {
    let result = (|| {
        let response = client.call(
            "http.request",
            json!({"method":"GET","url":url,"streamId":id}),
        )?;
        if response["status"] != 200 {
            return Err(format!("Image HTTP {}", response["status"]));
        }
        let mut bytes = vec![];
        if response["streamed"] == true {
            loop {
                let part = client.call("http.pull", json!({"streamId":id}))?;
                let next = decode(&part["chunkBase64"])?;
                if bytes.len() + next.len() > 10 * 1024 * 1024 {
                    return Err("Image exceeds 10 MiB".into());
                }
                bytes.extend_from_slice(&next);
                if part["done"] == true {
                    break;
                }
            }
        } else {
            bytes = decode(&response["bodyBase64"])?;
        }
        if bytes.len() > 10 * 1024 * 1024 {
            return Err("Image exceeds 10 MiB".into());
        }
        let mime = response["headers"]
            .as_array()
            .and_then(|headers| {
                headers.iter().find(|header| {
                    header[0]
                        .as_str()
                        .is_some_and(|name| name.eq_ignore_ascii_case("content-type"))
                })
            })
            .and_then(|header| header[1].as_str())
            .unwrap_or("image/png")
            .split(';')
            .next()
            .unwrap_or("image/png");
        crate::attachments::stage(bytes, mime.into(), "图片".into(), false)
    })();
    client.cancel_stream(id);
    result
}
impl AppState {
    pub fn tool_media_tick(&mut self) {
        if self.client.is_none() {
            return;
        }
        let mut wanted = HashSet::new();
        for (index, message) in self.messages.iter().enumerate() {
            if message["role"] != "assistant" {
                continue;
            }
            for (block_index, block) in message["content"]
                .as_array()
                .into_iter()
                .flatten()
                .enumerate()
            {
                if block["type"] != "toolCall"
                    || !self.tool_cards.expanded.contains(&crate::tool_calls::key(
                        self,
                        index,
                        block_index,
                    ))
                {
                    continue;
                }
                let id = block["id"]
                    .as_str()
                    .or_else(|| block["toolCallId"].as_str())
                    .unwrap_or("");
                if let Some(result) =
                    self.messages.iter().rev().find(|message| {
                        message["role"] == "toolResult" && message["toolCallId"] == id
                    })
                {
                    for image in result["content"].as_array().into_iter().flatten() {
                        if let Some(url) = lazy_url(self, image) {
                            wanted.insert(url.to_owned());
                        }
                    }
                }
            }
        }
        self.tool_cards
            .media
            .cache
            .retain(|url, _| wanted.contains(url));
        self.tool_cards.media.wanted = wanted.clone();
        for url in wanted {
            if self.tool_cards.media.pending.len() >= 4 {
                break;
            }
            if self.tool_cards.media.cache.contains_key(&url)
                || self.tool_cards.media.pending.contains(&url)
            {
                continue;
            }
            self.tool_cards.media.pending.insert(url.clone());
            self.tool_cards.media.sequence += 1;
            let revision = self.revision;
            let session = self.selected.clone();
            let id = format!(
                "native-tool-media-{revision}-{}",
                self.tool_cards.media.sequence
            );
            self.worker(move |client, emitter| {
                let result = fetch(&client, &url, &id);
                emitter.send(Event::ToolMedia(Done {
                    revision,
                    session,
                    url,
                    result,
                }));
            });
        }
    }
    pub fn tool_media_done(&mut self, done: Done) {
        if done.revision != self.revision || done.session != self.selected {
            return;
        }
        if self.tool_cards.media.pending.remove(&done.url)
            && self.tool_cards.media.wanted.contains(&done.url)
        {
            self.tool_cards.media.cache.insert(done.url, done.result);
        }
    }
    pub fn show_tool_image(&mut self, url: &str) {
        let Some(Ok(image)) = self.tool_cards.media.cache.get(url) else {
            return;
        };
        let id = image.id.clone();
        self.images.sent.insert(id.clone(), image.clone());
        self.show_image(&id);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lazy_images_are_local_session_routes_only() {
        let mut s = AppState::new();
        s.selected = "session".into();
        for url in [
            "/api/sessions/session/entries/entry/tool-result-image?blockIndex=0",
            "/api/sessions/session/entries/a%20b/tool-result-image?blockIndex=2",
        ] {
            assert_eq!(lazy_url(&s, &json!({"source":{"url":url}})), Some(url));
        }
        for url in [
            "https://example.test/image.png",
            "/api/sessions/other/entries/entry/tool-result-image?blockIndex=0",
            "/api/sessions/session/entries/../tool-result-image?blockIndex=0",
            "/api/sessions/session/entries/a/b/tool-result-image?blockIndex=0",
            "/api/sessions/session/entries/a/tool-result-image?blockIndex=-1",
        ] {
            assert!(lazy_url(&s, &json!({"source":{"url":url}})).is_none());
        }
    }
    #[test]
    fn old_session_image_reply_never_touches_current_pending_or_error() {
        let mut s = AppState::new();
        s.revision = 3;
        s.selected = "current".into();
        s.tool_cards.media.pending.insert("image".into());
        s.tool_media_done(Done {
            revision: 2,
            session: "old".into(),
            url: "image".into(),
            result: Err("old".into()),
        });
        assert!(s.tool_cards.media.pending.contains("image"));
        assert!(s.tool_cards.media.cache.is_empty());
    }
}
