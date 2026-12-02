use crate::{
    automode::string,
    bridge::{Client, encode_path},
    settings::Section,
    state::{AppState, Event},
};
use rune::Tx;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
fn message(client: &Client, error: &str, locale: &str, fallback: &str) -> String {
    client
        .call(
            "native.automode-ui",
            json!({"operation":"message","message":error,"locale":locale,"fallback":fallback}),
        )
        .ok()
        .and_then(|value| value["text"].as_str().map(str::to_owned))
        .unwrap_or_else(|| crate::i18n::translate(locale, fallback))
}
pub fn load(client: &Client, cwd: &str, locale: &str) -> Result<Value, String> {
    let mut state = client
        .http(&format!("/api/automode?cwd={}", encode_path(cwd)), None)
        .map_err(|error| message(client, &error, locale, "message.operationFailed"))?;
    if let Some(items) = state["diagnostics"].as_array().cloned() {
        state["diagnostics"] = items
            .iter()
            .filter_map(Value::as_str)
            .map(|line| Value::String(message(client, line, locale, "message.warning")))
            .collect::<Vec<_>>()
            .into();
    }
    let draft = client.call(
        "native.automode-ui",
        json!({"operation":"draft","state":state,"scope":"global"}),
    )?["draft"]
        .clone();
    let config = client
        .http("/api/models-config", None)
        .unwrap_or(Value::Null);
    let models = client
        .http(&format!("/api/models?cwd={}", encode_path(cwd)), None)
        .unwrap_or(Value::Null);
    let options=client.call("native.automode-ui",json!({"operation":"models","config":config,"models":models,"locale":crate::platform::ui_locale()}))?["options"].as_array().cloned().unwrap_or_default().into_iter().map(|mut value|{value["id"]=value["modelId"].clone();value}).collect::<Vec<_>>();
    Ok(json!({"config":state,"draft":draft,"options":options}))
}
pub enum Kind {
    Scope(String),
    Save,
    Runtime(String),
    Reload,
    Test(u64, u64),
}
pub struct Done {
    pub request: u64,
    pub ticket: u64,
    pub cwd: String,
    pub kind: Kind,
    pub result: Result<Value, String>,
}
fn state_command(client: &Client, session: &str) -> Result<Value, String> {
    let (status, value) = client.http_method_response(
        "POST",
        &format!("/api/agent/{}", encode_path(session)),
        Some(json!({"type":"get_state"})),
    )?;
    if status == 409 && value["code"] == "session_dormant" {
        return Ok(json!({"runtimeActive":false}));
    }
    if status >= 400 {
        return Err(value["error"]
            .as_str()
            .unwrap_or("message.operationFailed")
            .into());
    }
    Ok(value["data"].clone())
}
impl AppState {
    pub fn automode_loaded(&mut self, value: &Value) {
        if self.auto.context == self.cwd.text && !self.auto.data.is_null() {
            return;
        }
        self.auto.loaded(value, &self.cwd.text);
    }
    pub fn automode_choose_scope(&mut self, scope: String) {
        if self.auto.working
            || scope == self.auto.scope
            || scope == "project" && (self.cwd.text.is_empty() || self.auto.data["trusted"] != true)
        {
            return;
        }
        if self.auto.dirty() {
            self.auto.confirm_scope = Some(scope);
        } else {
            self.automode_scope(scope);
        }
    }
    pub fn automode_scope(&mut self, scope: String) {
        self.auto.confirm_scope = None;
        if self.auto.working {
            return;
        }
        self.auto.working = true;
        self.settings.busy = true;
        self.auto.epoch += 1;
        let ticket = self.auto.epoch;
        let request = self.settings.request;
        let cwd = self.cwd.text.clone();
        let state = self.auto.data.clone();
        self.worker(move |client, emitter| {
            let result = client.call(
                "native.automode-ui",
                json!({"operation":"draft","state":state,"scope":scope}),
            );
            emitter.send(Event::Automode(Done {
                request,
                ticket,
                cwd,
                kind: Kind::Scope(scope),
                result,
            }));
        });
    }
    pub fn automode_save(&mut self) {
        if self.auto.working
            || !self.auto.dirty()
            || self.auto.scope == "project" && self.auto.data["trusted"] != true
        {
            return;
        }
        self.auto.working = true;
        self.settings.busy = true;
        self.auto.error.clear();
        self.auto.saved = false;
        self.auto.epoch += 1;
        let ticket = self.auto.epoch;
        let request = self.settings.request;
        let cwd = self.cwd.text.clone();
        let scope = self.auto.scope.clone();
        let draft = self.auto.draft();
        let baseline = self.auto.baseline.clone();
        let locale = self.preferences.locale.clone();
        let state = self.auto.data.clone();
        self.worker(move |client, emitter| {
            let result = (|| -> Result<Value, String> {
                let prepared = client.call(
                    "native.automode-ui",
                    json!({"operation":"patch","draft":draft,"baseline":baseline,"locale":locale}),
                )?;
                if prepared["errors"]
                    .as_array()
                    .is_some_and(|errors| !errors.is_empty())
                {
                    return Ok(json!({"validation":prepared["errors"]}));
                }
                let body = client.http_method(
                    "PUT",
                    "/api/automode",
                    Some(json!({"scope":scope,"cwd":cwd,"patch":prepared["patch"]})),
                )?;
                let mut updated = state;
                for key in [
                    "global",
                    "project",
                    "effective",
                    "globalEffective",
                    "diagnostics",
                ] {
                    if let Some(value) = body.get(key) {
                        updated[key] = value.clone();
                    }
                }
                let next = client.call(
                    "native.automode-ui",
                    json!({"operation":"draft","state":updated,"scope":scope}),
                )?;
                Ok(json!({"config":updated,"draft":next["draft"]}))
            })();
            emitter.send(Event::Automode(Done {
                request,
                ticket,
                cwd,
                kind: Kind::Save,
                result: result
                    .map_err(|error| message(&client, &error, &locale, "message.operationFailed")),
            }));
        });
    }
    pub fn automode_discard(&mut self) {
        if self.auto.working {
            return;
        }
        let baseline = self.auto.baseline.clone();
        self.auto.set_draft(baseline);
        self.picker.target = None;
    }
    pub fn automode_test(&mut self, id: u64) {
        if self.auto.working || self.auto.testing.is_some() || !self.auto.available() {
            return;
        }
        let Some(row) = self
            .auto
            .models
            .iter_mut()
            .find(|row| row.id == id && !row.spec.text.trim().is_empty())
        else {
            return;
        };
        let revision = row.revision;
        let model = row.spec.text.trim().to_owned();
        let confirmed = row.confirmed;
        row.result = None;
        self.auto.testing = Some((id, revision));
        self.auto.epoch += 1;
        let ticket = self.auto.epoch;
        let request = self.settings.request;
        let cwd = self.cwd.text.clone();
        self.auto.test_request = Some((request, ticket));
        let timeout = self
            .auto
            .fields
            .get("classifierTimeoutMs")
            .and_then(|value| value.text.parse::<f64>().ok())
            .filter(|value| value.is_finite() && *value != 0.0);
        self.worker(move |client, emitter| {
            let mut body = json!({"model":model});
            if confirmed {
                body["modelIdentityVersion"] = 1.into();
            }
            if let Some(timeout) = timeout {
                body["timeoutMs"] = timeout.into();
            }
            let result = client
                .http_method_response("POST", "/api/automode/test", Some(body))
                .map(|(status, mut value)| {
                    value["httpOk"] = (status < 400).into();
                    value
                });
            emitter.send(Event::Automode(Done {
                request,
                ticket,
                cwd,
                kind: Kind::Test(id, revision),
                result,
            }));
        });
    }
    pub fn automode_reload(&mut self) {
        if self.auto.working
            || self.selected.is_empty()
            || self.auto.data["plugin"]["installed"] != true
            || self.auto.data["plugin"]["enabled"] != true
            || !self.auto.data["plugin"]["error"].is_null()
        {
            return;
        }
        self.auto.working = true;
        self.settings.busy = true;
        self.auto.error.clear();
        self.auto.epoch += 1;
        let ticket = self.auto.epoch;
        let request = self.settings.request;
        let cwd = self.cwd.text.clone();
        let session = self.selected.clone();
        let locale = self.preferences.locale.clone();
        self.worker(move|client,emitter|{let result=(||->Result<Value,String>{client.http(&format!("/api/agent/{}",encode_path(&session)),Some(json!({"type":"reload"})))?;let runtime=state_command(&client,&session)?;let state=client.http(&format!("/api/automode?cwd={}",encode_path(&cwd)),None)?;let status=client.call("native.automode-ui",json!({"operation":"status","plugin":state["plugin"],"runtime":runtime,"sessionId":session,"error":null,"locale":locale}))?;Ok(json!({"runtime":runtime,"plugin":state["plugin"],"status":status}))})();emitter.send(Event::Automode(Done{request,ticket,cwd,kind:Kind::Reload,result:result.map_err(|error|message(&client,&error,&locale,"message.operationFailed"))}));});
    }
    pub fn automode_done(&mut self, event: Done) {
        if event.cwd != self.cwd.text
            || (event.request != self.settings.request
                && !(matches!(event.kind, Kind::Test(_, _))
                    && self.auto.test_request == Some((event.request, event.ticket))))
            || !self.settings_open
        {
            return;
        }
        match event.kind {
            Kind::Runtime(session) => {
                if self.auto.runtime_pending != Some(event.ticket) || session != self.selected {
                    return;
                }
                self.auto.runtime_pending = None;
                self.auto.runtime_deadline = Some(Instant::now() + Duration::from_secs(5));
                match event.result {
                    Ok(value) => {
                        self.auto.runtime = value["runtime"].clone();
                        self.auto.status = value["status"].clone();
                        self.auto.runtime_error = string(&value, "error").into();
                    }
                    Err(error) => {
                        self.auto.runtime_error = error;
                        self.auto.status = json!({"kind":"error","error":self.auto.runtime_error});
                    }
                }
            }
            Kind::Test(id, revision) => {
                if self.auto.testing != Some((id, revision))
                    || self.auto.test_request != Some((event.request, event.ticket))
                {
                    return;
                }
                self.auto.testing = None;
                self.auto.test_request = None;
                if let Some(row) = self
                    .auto
                    .models
                    .iter_mut()
                    .find(|row| row.id == id && row.revision == revision)
                {
                    row.result = Some(match event.result {
                        Ok(value) if value["httpOk"] == true && value["ok"] == true => (
                            true,
                            crate::i18n::t("automode.testOk")
                                .replace("{ms}", &value["latencyMs"].to_string())
                                .replace("{text}", string(&value, "text")),
                        ),
                        Ok(value) => (
                            false,
                            crate::i18n::t("automode.testFailed")
                                .replace("{error}", string(&value, "error")),
                        ),
                        Err(error) => (
                            false,
                            crate::i18n::t("automode.testFailed").replace("{error}", &error),
                        ),
                    });
                }
            }
            kind => {
                if event.ticket != self.auto.epoch {
                    return;
                }
                self.auto.working = false;
                self.settings.busy = false;
                match event.result {
                    Err(error) => self.auto.error = error,
                    Ok(value) => match kind {
                        Kind::Scope(scope) => {
                            self.auto.scope = scope;
                            self.auto.set_draft(value["draft"].clone());
                            self.auto.focus_reset = true;
                        }
                        Kind::Save => {
                            if let Some(errors) = value["validation"].as_array() {
                                self.auto.error = errors
                                    .iter()
                                    .filter_map(Value::as_str)
                                    .collect::<Vec<_>>()
                                    .join("；");
                                self.auto.advanced = true;
                            } else {
                                self.auto.data = value["config"].clone();
                                self.auto.set_draft(value["draft"].clone());
                                self.auto.saved = true;
                            }
                        }
                        Kind::Reload => {
                            self.auto.runtime = value["runtime"].clone();
                            self.auto.data["plugin"] = value["plugin"].clone();
                            self.auto.status = value["status"].clone();
                            self.auto.runtime_deadline =
                                Some(Instant::now() + Duration::from_secs(5));
                            self.reload_models();
                        }
                        _ => {}
                    },
                }
            }
        }
    }
    pub fn automode_tick(&mut self, tx: &mut Tx) -> bool {
        if !self.auto.data.is_null() && self.auto.context != self.cwd.text {
            self.auto = Default::default();
            if self.settings_open && self.settings.section == Section::Automode {
                self.show_settings(Section::Automode);
            }
            return true;
        }
        if !self.settings_open
            || self.settings.section != Section::Automode
            || self.settings.loading
            || self.auto.data.is_null()
        {
            return false;
        }
        if self.auto.runtime_session != self.selected
            || self.auto.runtime_request != self.settings.request
        {
            self.auto.runtime_pending = None;
            self.auto.runtime_deadline = None;
            self.auto.runtime_session = self.selected.clone();
            self.auto.runtime_request = self.settings.request;
        }
        let mut changed = false;
        if self.auto.focus_reset {
            self.auto.focus_reset = false;
            tx.scroll_to_instant("automode-scroll", 0.0, 0.0);
            changed = true;
        }
        if self.auto.working || self.auto.runtime_pending.is_some() {
            return changed;
        }
        if let Some(delay) = self
            .auto
            .runtime_deadline
            .and_then(|deadline| deadline.checked_duration_since(Instant::now()))
        {
            tx.wake_after(delay);
            return changed;
        }
        self.auto.epoch += 1;
        let ticket = self.auto.epoch;
        self.auto.runtime_pending = Some(ticket);
        let request = self.settings.request;
        let cwd = self.cwd.text.clone();
        let session = self.selected.clone();
        let plugin = self.auto.data["plugin"].clone();
        let locale = self.preferences.locale.clone();
        self.worker(move|client,emitter|{let runtime=if session.is_empty(){Ok(Value::Null)}else{state_command(&client,&session)};let (runtime,error)=match runtime{Ok(value)=>(value,None),Err(error)=>(Value::Null,Some(error))};let result=client.call("native.automode-ui",json!({"operation":"status","plugin":plugin,"runtime":runtime,"error":error,"locale":locale,"sessionId":if session.is_empty(){Value::Null}else{session.clone().into()}})).map(|status|json!({"runtime":runtime,"error":error,"status":status}));emitter.send(Event::Automode(Done{request,ticket,cwd,kind:Kind::Runtime(session),result}));});
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn state() -> AppState {
        let mut s = AppState::new();
        s.settings_open = true;
        s.settings.section = Section::Automode;
        s.settings.request = 7;
        s.auto.epoch = 9;
        s.auto.set_draft(json!({"enabled":true,"classifierModel":"provider/model","classifierFallbackModels":[],"classifierReasoningLevel":"low"}));
        s
    }
    #[test]
    fn auto_reasoning_selection_survives_draft_serialization() {
        let mut s = state();
        s.auto.flags["classifierReasoningLevel"] = "high".into();
        assert_eq!(s.auto.draft()["classifierReasoningLevel"], "high");
        assert!(s.auto.dirty());
    }
    #[test]
    fn auto_scope_response_sets_project_and_preserves_scope_after_draft_reset() {
        let mut s = state();
        s.automode_done(Done{request:7,ticket:9,cwd:s.cwd.text.clone(),kind:Kind::Scope("project".into()),result:Ok(json!({"draft":{"enabled":false,"classifierModel":"provider/model","classifierFallbackModels":[]}}))});
        assert_eq!(s.auto.scope, "project");
        assert!(!s.auto.dirty());
    }
    #[test]
    fn auto_old_project_response_never_changes_current_draft() {
        let mut s = state();
        let before = s.auto.draft();
        s.automode_done(Done {
            request: 7,
            ticket: 9,
            cwd: format!("{}-old", s.cwd.text),
            kind: Kind::Save,
            result: Ok(json!({"draft":{}})),
        });
        assert_eq!(s.auto.draft(), before);
    }
    #[test]
    fn auto_delayed_test_ignores_edited_row_revision() {
        let mut s = state();
        let id = s.auto.models[0].id;
        s.auto.testing = Some((id, 0));
        s.auto.test_request = Some((7, 9));
        s.auto.choose_model(id, "other", "model");
        s.automode_done(Done {
            request: 7,
            ticket: 9,
            cwd: s.cwd.text.clone(),
            kind: Kind::Test(id, 0),
            result: Ok(json!({"httpOk":true,"ok":true,"text":"old result","latencyMs":1})),
        });
        assert!(s.auto.testing.is_none());
        assert!(s.auto.models[0].result.is_none());
    }
    #[test]
    fn auto_model_check_finishes_after_switching_settings_tab() {
        let mut s = state();
        let id = s.auto.models[0].id;
        s.auto.testing = Some((id, 0));
        s.auto.test_request = Some((7, 9));
        s.settings.request = 8;
        s.settings.section = Section::General;
        s.automode_done(Done {
            request: 7,
            ticket: 9,
            cwd: s.cwd.text.clone(),
            kind: Kind::Test(id, 0),
            result: Ok(json!({"httpOk":true,"ok":true,"text":"0","latencyMs":1})),
        });
        assert!(s.auto.testing.is_none());
        assert!(s.auto.models[0].result.as_ref().unwrap().0);
    }
    #[test]
    fn auto_validation_failure_keeps_raw_fields_and_baseline() {
        let mut s = state();
        let baseline = s.auto.baseline.clone();
        s.auto.flags["enabled"] = false.into();
        s.auto.working = true;
        s.settings.busy = true;
        s.automode_done(Done {
            request: 7,
            ticket: 9,
            cwd: s.cwd.text.clone(),
            kind: Kind::Save,
            result: Ok(json!({"validation":["invalid value"]})),
        });
        assert!(s.auto.advanced);
        assert_eq!(s.auto.baseline, baseline);
        assert_eq!(s.auto.draft()["enabled"], false);
        assert!(s.auto.dirty());
        assert!(!s.auto.working && !s.settings.busy);
    }
}
