use crate::{
    mcp_config::{Draft, Intent, string, valid_name},
    settings::Section,
    state::{AppState, Event},
};
use rune::Tx;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
pub enum Kind {
    Poll,
    Refresh,
    Save(String, bool),
    Delete,
    Action(String),
}
pub struct Done {
    pub request: u64,
    pub epoch: u64,
    pub context: String,
    pub kind: Kind,
    pub result: Result<Value, &'static str>,
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn untrusted_project_and_conflict_reject_new_draft() {
        let mut s = AppState::new();
        s.mcp.scope = "project".into();
        s.mcp.data = json!({"config":{"project":{"editable":false,"servers":[]}}});
        s.mcp_intent(Intent::Select(None, false));
        assert!(s.mcp.draft.is_none());
        s.mcp.data["config"]["project"]["editable"] = true.into();
        s.mcp.error = "conflict".into();
        s.mcp_intent(Intent::Select(None, false));
        assert!(s.mcp.draft.is_none());
        s.mcp.error.clear();
        s.mcp_intent(Intent::Select(None, false));
        assert!(s.mcp.draft.is_some());
    }
    #[test]
    fn late_mcp_response_does_not_change_current_project_or_draft() {
        let mut s = AppState::new();
        s.settings_open = true;
        s.settings.section = Section::Mcp;
        s.settings.request = 4;
        s.mcp.pending = Some(7);
        s.mcp.draft = Some(Draft::from(None));
        s.mcp.draft.as_mut().unwrap().name = rune::TextEdit::new("draft");
        let before = s.mcp.draft.as_ref().unwrap().fingerprint();
        s.mcp_done(Done {
            request: 4,
            epoch: 7,
            context: "other-project".into(),
            kind: Kind::Refresh,
            result: Ok(json!({"config":{"global":{"servers":[]}}})),
        });
        assert_eq!(s.mcp.pending, Some(7));
        assert_eq!(s.mcp.draft.as_ref().unwrap().fingerprint(), before);
    }
}
fn context(s: &AppState) -> String {
    json!([s.cwd.text, s.selected]).to_string()
}
impl AppState {
    pub fn mcp_opened(&mut self, value: Value) {
        let remembered = self
            .navigation
            .selection(Section::Mcp, &self.cwd.text)
            .map(str::to_owned);
        self.mcp.opened(value, remembered.as_deref());
        self.mcp.context = context(self);
        self.mcp.deadline = Some(Instant::now() + Duration::from_secs(2));
    }
    pub fn mcp_intent(&mut self, intent: Intent) {
        if matches!(&intent,Intent::Scope(scope) if scope==&self.mcp.scope) {
            return;
        }
        if self.mcp.working {
            return;
        }
        if matches!(
            &intent,
            Intent::Select(None, false) | Intent::Delete | Intent::SaveApply
        ) && !self.mcp.editable()
        {
            return;
        }
        if matches!(&intent,Intent::Scope(scope) if scope=="project"&&self.mcp.data["config"]["project"].is_null())
        {
            return;
        }
        let confirm = matches!(
            intent,
            Intent::Delete | Intent::Apply(_) | Intent::SaveApply | Intent::Retry(..)
        ) || self.mcp.dirty();
        if confirm {
            self.mcp.confirmation = Some(intent);
            self.mcp.confirm_focus = true;
        } else {
            self.mcp_execute(intent);
        }
    }
    pub fn mcp_confirm(&mut self) {
        if let Some(intent) = self.mcp.confirmation.take() {
            self.mcp_execute(intent);
        }
    }
    fn mcp_execute(&mut self, intent: Intent) {
        match intent {
            Intent::Select(name, runtime) => self.mcp.choose(name.as_deref(), runtime),
            Intent::Scope(scope) => {
                self.mcp.scope = scope;
                self.mcp.search = rune::TextEdit::new("");
                let first = self.mcp.view()["servers"]
                    .as_array()
                    .and_then(|items| items.first())
                    .map(|item| string(item, "name").to_owned());
                if let Some(name) = first {
                    self.mcp.choose(Some(&name), false);
                } else {
                    self.mcp.draft = None;
                    self.mcp.runtime.clear();
                    self.mcp.confirmation = None;
                    self.mcp.revision = string(self.mcp.view(), "revision").into();
                    self.mcp.saved = false;
                    self.mcp.scroll_reset = true;
                    self.mcp.error.clear();
                }
            }
            Intent::Refresh => {
                self.mcp.confirmation = None;
                self.mcp.error.clear();
                self.mcp.saved = false;
                self.mcp_request("GET", None, Kind::Refresh, None);
            }
            Intent::Delete => {
                let Some(draft) = self.mcp.draft.as_ref() else {
                    return;
                };
                let Some(name) = draft.original_name() else {
                    return;
                };
                let body = json!({"scope":self.mcp.scope,"revision":self.mcp.revision,"name":name,"operation":"delete"});
                self.mcp_request("PUT", Some(body), Kind::Delete, None);
            }
            Intent::Apply(target) => self.mcp_send_action("apply", target, None),
            Intent::SaveApply => self.mcp_save(true),
            Intent::Retry(target, name) => self.mcp_send_action("retry", target, Some(name)),
        }
    }
    pub fn mcp_save(&mut self, apply: bool) {
        if !self.mcp.editable() {
            return;
        }
        let Some(draft) = self.mcp.draft.as_ref() else {
            return;
        };
        if !draft.complete() {
            return;
        }
        let name = draft.name.text.trim().to_owned();
        if !valid_name(&name) {
            self.mcp.error = "nameInvalid".into();
            return;
        }
        let exists = |scope: &str| {
            self.mcp.data["config"][scope]["servers"]
                .as_array()
                .is_some_and(|items| items.iter().any(|item| item["name"] == name))
        };
        if draft.original.is_none() && exists(&self.mcp.scope) {
            self.mcp.error = "duplicateName".into();
            return;
        }
        let inherited = draft.original.is_none()
            && self.mcp.scope == "project"
            && draft.endpoint.text.trim().is_empty()
            && exists("global");
        let config = match draft.build(inherited) {
            Ok(value) => value,
            Err(error) => {
                self.mcp.error = error.into();
                return;
            }
        };
        let body = json!({"scope":self.mcp.scope,"revision":self.mcp.revision,"name":draft.original_name().unwrap_or(&name),"operation":"upsert","config":config});
        self.mcp_request("PUT", Some(body), Kind::Save(name, apply), None);
    }
    pub fn mcp_send_action(&mut self, action: &'static str, target: String, name: Option<String>) {
        if target.is_empty() {
            return;
        }
        let mut body = json!({"action":action,"sessionId":target});
        if let Some(name) = name {
            body["name"] = name.into();
        }
        self.mcp_request(
            "POST",
            Some(body),
            Kind::Action(target.clone()),
            Some(target),
        );
    }
    fn mcp_request(
        &mut self,
        method: &'static str,
        body: Option<Value>,
        kind: Kind,
        target: Option<String>,
    ) {
        if self.client.is_none()
            || self.mcp.working
            || !self.settings_open
            || self.settings.section != Section::Mcp
        {
            return;
        }
        self.mcp.epoch += 1;
        let epoch = self.mcp.epoch;
        self.mcp.pending = Some(epoch);
        if !matches!(kind, Kind::Poll) {
            self.settings.busy = true;
            self.mcp.working = true;
            self.mcp.error.clear();
        }
        let request = self.settings.request;
        let context = context(self);
        let url = Section::Mcp.url(&self.cwd.text, target.as_deref().unwrap_or(&self.selected));
        self.worker(move |client, emitter| {
            let result = client
                .http_method_response(method, &url, body)
                .map_err(|_| "requestFailed")
                .and_then(|(status, value)| {
                    if status == 409 {
                        return Err("conflict");
                    }
                    if status >= 400
                        || !value["config"]["global"].is_object()
                        || !value["affectedSessions"].is_array()
                    {
                        return Err("requestFailed");
                    }
                    Ok(value)
                });
            emitter.send(Event::Mcp(Done {
                request,
                epoch,
                context,
                kind,
                result,
            }));
        });
    }
    pub fn mcp_done(&mut self, done: Done) {
        if !self.settings_open
            || self.settings.section != Section::Mcp
            || done.request != self.settings.request
            || self.mcp.pending != Some(done.epoch)
            || done.context != context(self)
        {
            return;
        }
        self.mcp.pending = None;
        self.settings.busy = false;
        self.mcp.working = false;
        self.mcp.deadline = Some(Instant::now() + Duration::from_secs(2));
        match done.result {
            Err(error) => self.mcp.error = error.into(),
            Ok(value) => {
                let current_target = match &done.kind {
                    Kind::Action(target) => target == &self.selected,
                    _ => true,
                };
                if current_target && self.mcp.accept_overview(value) {
                    self.reload_models();
                }
                match done.kind {
                    Kind::Save(name, apply) => {
                        self.mcp.choose(Some(&name), false);
                        self.mcp.saved = true;
                        if apply {
                            self.mcp_send_action("apply", self.selected.clone(), None);
                        }
                    }
                    Kind::Delete => {
                        self.mcp.draft = None;
                        self.mcp.runtime.clear();
                        self.mcp.revision.clear();
                        self.mcp.confirmation = None;
                        self.mcp.saved = true;
                    }
                    Kind::Refresh => {
                        let name = self
                            .mcp
                            .draft
                            .as_ref()
                            .and_then(Draft::original_name)
                            .map(str::to_owned);
                        let next = self.mcp.view()["servers"]
                            .as_array()
                            .and_then(|items| {
                                name.as_ref()
                                    .and_then(|name| {
                                        items.iter().find(|item| item["name"] == *name)
                                    })
                                    .or_else(|| items.first())
                            })
                            .map(|item| string(item, "name").to_owned());
                        if let Some(name) = next {
                            self.mcp.choose(Some(&name), false);
                        } else {
                            self.mcp.draft = None;
                            self.mcp.runtime.clear();
                            self.mcp.confirmation = None;
                            self.mcp.revision.clear();
                            self.mcp.error.clear();
                        }
                    }
                    _ => {}
                }
            }
        }
    }
    pub fn mcp_tick(&mut self, tx: &mut Tx) -> bool {
        if !self.settings_open
            || self.settings.section != Section::Mcp
            || self.settings.loading
            || self.mcp.data.is_null()
        {
            return false;
        }
        if self.mcp.context != context(self) {
            self.show_settings(Section::Mcp);
            return true;
        }
        let mut changed = false;
        if self.mcp.scroll_reset {
            self.mcp.scroll_reset = false;
            tx.scroll_to_instant("mcp-detail-scroll", 0.0, 0.0);
            changed = true;
        }
        if self.mcp.confirm_focus {
            self.mcp.confirm_focus = false;
            tx.scroll_into_view_in("mcp-detail-scroll", "mcp-confirmation");
            tx.focus("mcp-confirmation", false);
            changed = true;
        }
        let fingerprint = self
            .mcp
            .draft
            .as_ref()
            .map(Draft::fingerprint)
            .unwrap_or_default();
        if fingerprint != self.mcp.fingerprint {
            self.mcp.fingerprint = fingerprint;
            self.mcp.confirmation = None;
            self.mcp.saved = false;
            changed = true;
        }
        if self.mcp.pending.is_none() {
            if let Some(delay) = self
                .mcp
                .deadline
                .and_then(|d| d.checked_duration_since(Instant::now()))
            {
                tx.wake_after(delay);
            } else {
                self.mcp_request("GET", None, Kind::Poll, None);
            }
        }
        changed
    }
}
