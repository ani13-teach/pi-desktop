use crate::state::{AppState, Event};
use rune::Tx;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
#[derive(Clone)]
pub struct Action {
    request: u64,
    revision: u64,
    session: String,
    cwd: String,
    source: String,
    href: String,
    rect: Option<[f32; 4]>,
    at: Instant,
    keyboard: bool,
    system: bool,
    modified: bool,
}
#[derive(Default)]
pub struct ChatLinks {
    next: u64,
    current: Option<Action>,
    ready: Option<(Action, Result<Value, String>)>,
}
pub struct Done {
    action: Action,
    result: Result<Value, String>,
}
impl AppState {
    fn chat_link_source_exists(&self, action: &Action) -> bool {
        self.messages.iter().enumerate().any(|(index, _)| {
            action.source.starts_with(&format!(
                "{}:{}:",
                self.selected,
                crate::message_groups::key(self, index)
            ))
        })
    }
    fn chat_link_cwd(&self) -> String {
        self.loaded_session_cwd()
            .unwrap_or(&self.cwd.text)
            .to_owned()
    }
    pub fn cancel_chat_link(&mut self) {
        self.cancel_linked_preview();
        self.chat_links.current = None;
        self.chat_links.ready = None;
    }
    pub fn chat_link(&mut self, href: &str, source: &str, tx: &mut Tx) {
        let modified = tx.mods().shift || tx.mods().alt;
        let keyboard = tx.by_keys();
        let now = Instant::now();
        let rect = tx.link_rect();
        let system = !modified
            && !keyboard
            && self.chat_links.current.as_ref().is_some_and(|previous| {
                !previous.keyboard
                    && !previous.system
                    && previous.revision == self.revision
                    && previous.session == self.selected
                    && previous.source == source
                    && previous.href == href
                    && previous.rect == rect
                    && now.duration_since(previous.at) <= Duration::from_millis(500)
            });
        if std::env::var_os("PI_NATIVE_LINK_TRACE").is_some() {
            eprintln!(
                "[chat-link] keyboard={keyboard} system={system} source={source:?} href={href:?} rect={rect:?} previous={:?}",
                self.chat_links
                    .current
                    .as_ref()
                    .map(|a| (a.at.elapsed(), a.rect))
            );
        }
        self.cancel_linked_preview();
        self.chat_links.next += 1;
        let action = Action {
            request: self.chat_links.next,
            revision: self.revision,
            session: self.selected.clone(),
            cwd: self.chat_link_cwd(),
            source: source.into(),
            href: href.into(),
            rect,
            at: now,
            keyboard,
            system,
            modified,
        };
        self.chat_links.current = Some(action.clone());
        self.chat_links.ready = None;
        self.worker(move |client, emitter| {
            let result = client.call(
                "native.chat-link-ui",
                json!({"href":action.href,"cwd":action.cwd}),
            );
            emitter.send(Event::ChatLink(Done { action, result }));
        });
    }
    pub fn chat_link_done(&mut self, done: Done) {
        if self
            .chat_links
            .current
            .as_ref()
            .is_some_and(|current| current.request == done.action.request)
            && done.action.revision == self.revision
            && done.action.session == self.selected
            && done.action.cwd == self.chat_link_cwd()
            && self.chat_link_source_exists(&done.action)
        {
            self.chat_links.ready = Some((done.action, done.result));
        }
    }
    pub fn chat_links_tick(&mut self, tx: &mut Tx) -> bool {
        if self.chat_links.current.as_ref().is_some_and(|action| {
            action.revision != self.revision
                || action.session != self.selected
                || action.cwd != self.chat_link_cwd()
                || !self.chat_link_source_exists(action)
        }) {
            self.cancel_chat_link();
            return false;
        }
        let Some((action, result)) = self.chat_links.ready.take() else {
            return false;
        };
        match result {
            Ok(value) => match value["kind"].as_str() {
                Some("local") => {
                    if action.modified {
                        return false;
                    }
                    if let Some(path) = value["path"].as_str() {
                        if action.system {
                            self.linked_reveal(path.into(), action.session);
                        } else if action.keyboard {
                            self.open_linked_path(path.into(), action.session);
                        } else {
                            self.schedule_linked_preview(
                                action.revision,
                                action.session,
                                path.into(),
                                action.at + Duration::from_millis(500),
                            );
                            tx.wake_after(
                                Duration::from_millis(500).saturating_sub(action.at.elapsed()),
                            );
                        }
                    }
                }
                Some("external") => {
                    if let Some(href) = value["href"].as_str() {
                        let _ = tx.open_url(href);
                    }
                }
                _ => {}
            },
            Err(_) => self.notice = crate::i18n::t("message.operationFailed"),
        }
        true
    }
}
pub fn markdown(s: &AppState, index: usize, block: usize, value: &str,k:&rune_kit::Kit) -> rune_kit::Markdown {
    let source = format!(
        "{}:{}:{block}",
        s.selected,
        crate::message_groups::key(s, index)
    );
    let action_source=source.clone();
    let streaming=s.stream.assistant_live&&s.messages.get(index).is_some_and(|message|message["role"]=="assistant")&&s.messages.iter().rposition(|message|message["role"]=="assistant")==Some(index);
    crate::markdown_images::decorate(s,value,crate::markdown_display::decorate(s,k,&source,rune_kit::Markdown::new(s.prepared_markdown(value))
        .on_link_tx(move |s: &mut AppState, href, tx| s.chat_link(href, &action_source, tx)),streaming))
}
#[cfg(test)]
#[path = "chat_links_tests.rs"]
mod tests;
