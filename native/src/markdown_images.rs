use crate::{
    bridge::decode,
    state::{AppState, Emitter, Event},
};
use serde_json::json;
use std::{
    collections::{HashMap, HashSet, VecDeque},
    sync::Arc,
};
#[derive(Default)]
pub struct Pictures {
    scope: (u64, String, String),
    sequence: u64,
    cache: HashMap<String, Result<rune::image::Image, String>>,
    pending: HashMap<String, u64>,
    queued: VecDeque<String>,
    decoder: Option<Arc<rune::image::ImageCache>>,
}
pub struct Wanted {
    scope: (u64, String, String),
    src: String,
}
pub struct Done {
    scope: (u64, String, String),
    request: u64,
    src: String,
    result: Result<rune::image::Image, String>,
}
impl Pictures {
    pub fn retain(&mut self, wanted: &HashSet<String>) {
        self.cache.retain(|src, _| wanted.contains(src));
        self.pending.retain(|src, _| wanted.contains(src));
        self.queued.retain(|src| wanted.contains(src));
    }
    pub fn setup(&mut self, waker: rune::Waker) {
        self.decoder = Some(Arc::new(rune::image::ImageCache::new(waker)));
    }
}
fn scope(s: &AppState) -> (u64, String, String) {
    (
        s.revision,
        s.selected.clone(),
        s.loaded_session_cwd().unwrap_or(&s.cwd.text).into(),
    )
}
impl AppState {
    pub fn markdown_image_wanted(&mut self, wanted: Wanted) {
        if wanted.scope != scope(self) {
            return;
        }
        if self.markdown_pictures.scope != wanted.scope {
            self.markdown_pictures.scope = wanted.scope.clone();
            self.markdown_pictures.cache.clear();
            self.markdown_pictures.pending.clear();
            self.markdown_pictures.queued.clear();
        }
        if !self.markdown_pictures.cache.contains_key(&wanted.src)
            && !self.markdown_pictures.pending.contains_key(&wanted.src)
            && !self.markdown_pictures.queued.contains(&wanted.src)
            && self.markdown_pictures.queued.len() < 128
        {
            self.markdown_pictures.queued.push_back(wanted.src);
        }
        self.markdown_images_tick();
    }
    pub fn markdown_images_tick(&mut self) {
        if self.markdown_pictures.scope != scope(self) {
            self.markdown_pictures.cache.clear();
            self.markdown_pictures.pending.clear();
            self.markdown_pictures.queued.clear();
            return;
        }
        while self.client.is_some() && self.markdown_pictures.pending.len() < 4 {
            let Some(src) = self.markdown_pictures.queued.pop_front() else {
                break;
            };
            let Some(decoder) = self.markdown_pictures.decoder.clone() else {
                return;
            };
            self.markdown_pictures.sequence += 1;
            let request = self.markdown_pictures.sequence;
            let scope = scope(self);
            self.markdown_pictures.pending.insert(src.clone(), request);
            self.worker(move |client, emitter| {
                let result = (|| {
                    let value =
                        client.call("native.markdown-image", json!({"src":src,"cwd":scope.2}))?;
                    let bytes = decode(&value["bodyBase64"])?;
                    let image = decoder.load(Arc::<[u8]>::from(bytes));
                    image.wait().map_err(|e| e.to_string())?;
                    Ok(image)
                })();
                emitter.send(Event::MarkdownImage(Done {
                    scope,
                    request,
                    src,
                    result,
                }));
            });
        }
    }
    pub fn markdown_image_done(&mut self, done: Done) {
        if done.scope != scope(self)
            || done.scope != self.markdown_pictures.scope
            || self.markdown_pictures.pending.get(&done.src) != Some(&done.request)
        {
            return;
        }
        self.markdown_pictures.pending.remove(&done.src);
        self.markdown_pictures.cache.insert(done.src, done.result);
        self.markdown_images_tick();
    }
}
pub fn decorate(s: &AppState, raw: &str, markdown: rune_kit::Markdown) -> rune_kit::Markdown {
    let allowed: HashSet<String> = s.markdown_image_sources(raw);
    let ready: HashMap<String, rune::image::Image> = s
        .markdown_pictures
        .cache
        .iter()
        .filter(|(src, _)| allowed.contains(*src))
        .filter_map(|(src, result)| {
            result
                .as_ref()
                .ok()
                .map(|image| (src.clone(), image.clone()))
        })
        .collect();
    let known: HashSet<String> = s
        .markdown_pictures
        .cache
        .keys()
        .cloned()
        .chain(s.markdown_pictures.pending.keys().cloned())
        .collect();
    let emitter: Option<Emitter> = s.emitter.clone();
    let scope = scope(s);
    markdown
        .images(move |src| {
            if let Some(image) = ready.get(src) {
                return Some(image.clone());
            }
            if allowed.contains(src) && !known.contains(src) {
                if let Some(emitter) = &emitter {
                    if emitter
                        .tx
                        .try_send(Event::MarkdownImageWanted(Wanted {
                            scope: scope.clone(),
                            src: src.into(),
                        }))
                        .is_ok()
                    {
                        (emitter.wake)();
                    }
                }
            }
            None
        })
        .image_frame(|el, frame| {
            let el = if let Some([width, _]) = frame.image.intrinsic_size() {
                el.max_w(width)
            } else {
                el
            };
            el.radius(6.0).cursor(rune::Cursor::Default)
        })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn image_queue_is_bounded_and_duplicate_sources_are_coalesced() {
        let mut s = AppState::new();
        s.selected = "s".into();
        let current = scope(&s);
        for i in 0..200 {
            for _ in 0..2 {
                s.markdown_image_wanted(Wanted {
                    scope: current.clone(),
                    src: format!("picture-{i}"),
                });
            }
        }
        assert_eq!(s.markdown_pictures.queued.len(), 128);
        assert!(s.markdown_pictures.pending.is_empty());
    }
    #[test]
    fn reply_must_match_request_and_failed_image_is_not_retried_each_frame() {
        let mut s = AppState::new();
        s.selected = "s".into();
        let current = scope(&s);
        s.markdown_pictures.scope = current.clone();
        s.markdown_pictures.pending.insert("picture".into(), 3);
        s.markdown_image_done(Done {
            scope: current.clone(),
            request: 2,
            src: "picture".into(),
            result: Err("old".into()),
        });
        assert!(s.markdown_pictures.cache.is_empty());
        s.markdown_image_done(Done {
            scope: current.clone(),
            request: 3,
            src: "picture".into(),
            result: Err("404".into()),
        });
        assert!(s.markdown_pictures.pending.is_empty());
        assert!(s.markdown_pictures.cache["picture"].is_err());
        s.markdown_image_wanted(Wanted {
            scope: current,
            src: "picture".into(),
        });
        assert!(s.markdown_pictures.queued.is_empty());
        s.selected = "other".into();
        s.markdown_images_tick();
        assert!(s.markdown_pictures.cache.is_empty());
    }
    #[test]
    fn old_image_wanted_and_results_never_mutate_new_scope() {
        let mut s = AppState::new();
        s.revision = 3;
        s.selected = "new".into();
        s.markdown_pictures.pending.insert("x".into(), 2);
        s.markdown_image_done(Done {
            scope: (2, "old".into(), String::new()),
            request: 2,
            src: "x".into(),
            result: Err("old".into()),
        });
        assert!(s.markdown_pictures.pending.contains_key("x"));
        assert!(s.markdown_pictures.cache.is_empty());
        s.markdown_image_wanted(Wanted {
            scope: (2, "old".into(), String::new()),
            src: "other".into(),
        });
        assert!(s.markdown_pictures.queued.is_empty());
    }
}
