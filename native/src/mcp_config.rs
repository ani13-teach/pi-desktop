use rune::TextEdit;
use serde_json::{Value, json};
use std::time::Instant;
pub const REDACTED: &str = "__PI_DESKTOP_REDACTED__";
const SIMPLE: [&str; 5] = ["command", "url", "args", "enabled", "exposure"];
pub fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or("")
}
fn safe(value: &Value) -> bool {
    match value {
        Value::Object(map) => map.iter().all(|(key, value)| {
            !["__proto__", "constructor", "prototype"].contains(&key.as_str()) && safe(value)
        }),
        Value::Array(items) => items.iter().all(safe),
        _ => true,
    }
}
fn pretty(value: &Value) -> String {
    serde_json::to_string_pretty(value).unwrap_or_default()
}
pub struct Draft {
    pub name: TextEdit,
    pub endpoint: TextEdit,
    pub args: TextEdit,
    pub advanced: TextEdit,
    pub transport: String,
    pub exposure: String,
    pub enabled: bool,
    pub env: Vec<(String, TextEdit)>,
    pub env_valid: bool,
    pub env_name: TextEdit,
    pub env_value: TextEdit,
    pub original: Option<Value>,
    baseline: String,
}
impl Draft {
    pub fn from(entry: Option<Value>) -> Self {
        let config = entry
            .as_ref()
            .map(|entry| entry["config"].clone())
            .unwrap_or(json!({}));
        let transport = if config["url"].is_string() {
            "url"
        } else {
            "command"
        };
        let endpoint = string(&config, transport);
        let args = if config["args"] == REDACTED {
            String::new()
        } else {
            serde_json::to_string(config.get("args").unwrap_or(&json!([]))).unwrap()
        };
        let mut extra = config.as_object().cloned().unwrap_or_default();
        extra.retain(|key, _| !SIMPLE.contains(&key.as_str()) && key != "env");
        let env_valid = config.get("env").is_none_or(|value| {
            value
                .as_object()
                .is_some_and(|map| map.values().all(Value::is_string))
        });
        let env = config["env"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(key, value)| {
                (
                    key.clone(),
                    TextEdit::new(if value == REDACTED {
                        ""
                    } else {
                        value.as_str().unwrap_or("")
                    }),
                )
            })
            .collect();
        let mut draft = Self {
            name: TextEdit::new(entry.as_ref().map(|v| string(v, "name")).unwrap_or("")),
            endpoint: TextEdit::new(if endpoint == REDACTED { "" } else { endpoint }),
            args: TextEdit::new(args),
            advanced: TextEdit::new(pretty(&Value::Object(extra))),
            transport: transport.into(),
            exposure: if ["codemode", "deferred", "direct", "hidden"]
                .contains(&string(&config, "exposure"))
            {
                string(&config, "exposure").into()
            } else {
                "codemode".into()
            },
            enabled: config["enabled"] != false,
            env,
            env_valid,
            env_name: TextEdit::new(""),
            env_value: TextEdit::new(""),
            original: entry,
            baseline: String::new(),
        };
        draft.baseline = draft.fingerprint();
        draft
    }
    pub fn fingerprint(&self) -> String {
        json!([
            self.name.text,
            self.endpoint.text,
            self.args.text,
            self.advanced.text,
            self.transport,
            self.exposure,
            self.enabled,
            self.env
                .iter()
                .map(|(k, v)| json!([k, v.text]))
                .collect::<Vec<_>>(),
            self.env_name.text,
            self.env_value.text
        ])
        .to_string()
    }
    pub fn dirty(&self) -> bool {
        self.fingerprint() != self.baseline
    }
    pub fn complete(&self) -> bool {
        self.env_name.text.is_empty()
            && self.env_value.text.is_empty()
            && self.advanced_value().is_ok()
    }
    pub fn advanced_valid(&self) -> bool {
        self.advanced_value().is_ok()
    }
    pub fn original_name(&self) -> Option<&str> {
        self.original.as_ref().map(|v| string(v, "name"))
    }
    pub fn redacted(&self, key: &str) -> bool {
        self.original
            .as_ref()
            .is_some_and(|v| v["config"][key] == REDACTED)
    }
    fn advanced_value(&self) -> Result<Value, &'static str> {
        let value: Value =
            serde_json::from_str(&self.advanced.text).map_err(|_| "extraJsonInvalid")?;
        if !value.is_object() || !safe(&value) || value.get("env").is_some() {
            return Err("extraJsonInvalid");
        }
        Ok(value)
    }
    pub fn build(&self, inherited: bool) -> Result<Value, &'static str> {
        let original = self
            .original
            .as_ref()
            .map(|v| v["config"].clone())
            .unwrap_or(json!({}));
        let mut config = original.as_object().cloned().unwrap_or_default();
        let args = if self.args.text.trim().is_empty() && self.redacted("args") {
            Value::String(REDACTED.into())
        } else {
            serde_json::from_str(&self.args.text).map_err(|_| "jsonInvalid")?
        };
        if args != REDACTED
            && !args
                .as_array()
                .is_some_and(|items| items.iter().all(Value::is_string))
        {
            return Err("argsInvalid");
        }
        let advanced = self.advanced_value().map_err(|_| "advancedInvalid")?;
        let extra = advanced.as_object().unwrap();
        if extra.keys().any(|k| SIMPLE.contains(&k.as_str())) {
            return Err("advancedReserved");
        }
        if extra.get("headers").is_some_and(|value| {
            !value
                .as_object()
                .is_some_and(|map| map.values().all(Value::is_string))
        }) {
            return Err("advancedInvalid");
        }
        if !self.env_valid {
            return Err("advancedInvalid");
        }
        config.extend(extra.clone());
        if !self.env.is_empty() || original.get("env").is_some() {
            let mut env = serde_json::Map::new();
            for (key, value) in &self.env {
                env.insert(
                    key.clone(),
                    if value.text.is_empty() && original["env"][key] == REDACTED {
                        REDACTED.into()
                    } else {
                        value.text.clone().into()
                    },
                );
            }
            config.insert("env".into(), env.into());
        }
        config.insert("enabled".into(), self.enabled.into());
        config.insert("exposure".into(), self.exposure.clone().into());
        let endpoint = if self.endpoint.text.trim().is_empty() && self.redacted(&self.transport) {
            REDACTED
        } else {
            self.endpoint.text.trim()
        };
        let override_only = inherited
            || self
                .original
                .as_ref()
                .is_some_and(|value| value["overrideOnly"] == true);
        if !override_only || !endpoint.is_empty() {
            if endpoint.is_empty() {
                return Err("endpointRequired");
            }
            config.insert(self.transport.clone(), endpoint.into());
            if self.transport == "command" {
                config.insert("args".into(), args);
            }
        }
        if config.contains_key("command") && config.contains_key("url") {
            return Err("transportLocked");
        }
        Ok(Value::Object(config))
    }
    pub fn add_env(&mut self) -> bool {
        let name = self.env_name.text.as_str();
        if !valid_env(name) || self.env.iter().any(|(key, _)| key == name) {
            return false;
        }
        self.env
            .push((name.into(), TextEdit::new(&self.env_value.text)));
        self.env_name = TextEdit::new("");
        self.env_value = TextEdit::new("");
        true
    }
}
pub fn valid_name(value: &str) -> bool {
    !value.is_empty()
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}
pub fn valid_env(value: &str) -> bool {
    !value.is_empty()
        && !value.as_bytes()[0].is_ascii_digit()
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_')
        && !["__proto__", "constructor", "prototype"].contains(&value)
}
pub fn ready(server: &Value, session: &Value) -> bool {
    if session["runtimeActive"] != true
        || session["provider"] != "plugin"
        || server["enabled"] != true
        || server["state"] != "connected"
    {
        return false;
    }
    let active = |name: &str| {
        session["activeTools"]
            .as_array()
            .is_some_and(|items| items.iter().any(|value| value == name))
    };
    let indirect = active("codemode") || active("tool_search");
    server["tools"].as_array().is_some_and(|items| {
        items.iter().any(|tool| {
            tool["callable"] != false
                && match string(tool, "exposure") {
                    "direct" => active(
                        tool["registeredName"]
                            .as_str()
                            .unwrap_or(string(tool, "name")),
                    ),
                    "codemode" | "deferred" => indirect,
                    _ => false,
                }
        })
    }) || server["hasResources"] == true
        && server["resourcesCallable"] != false
        && server["exposure"] != "hidden"
        && if server["exposure"] == "direct" {
            active("read_mcp_resource") || active("list_mcp_resources")
        } else {
            indirect
        }
}
#[derive(Clone)]
pub enum Intent {
    Select(Option<String>, bool),
    Scope(String),
    Refresh,
    Delete,
    Apply(String),
    SaveApply,
    Retry(String, String),
}
pub struct Mcp {
    pub scope: String,
    pub draft: Option<Draft>,
    pub runtime: String,
    pub revision: String,
    pub tab: String,
    pub search: TextEdit,
    pub data: Value,
    pub error: String,
    pub saved: bool,
    pub confirmation: Option<Intent>,
    pub epoch: u64,
    pub pending: Option<u64>,
    pub working: bool,
    pub deadline: Option<Instant>,
    pub fingerprint: String,
    pub scroll_reset: bool,
    pub confirm_focus: bool,
    pub detail_open: bool,
    pub affected_open: bool,
    pub generation: Option<u64>,
    pub context: String,
    pub select: Option<String>,
}
impl Default for Mcp {
    fn default() -> Self {
        Self {
            scope: "global".into(),
            draft: None,
            runtime: String::new(),
            revision: String::new(),
            tab: "basic".into(),
            search: TextEdit::new(""),
            data: Value::Null,
            error: String::new(),
            saved: false,
            confirmation: None,
            epoch: 0,
            pending: None,
            working: false,
            deadline: None,
            fingerprint: String::new(),
            scroll_reset: false,
            confirm_focus: false,
            detail_open: false,
            affected_open: false,
            generation: None,
            context: String::new(),
            select: None,
        }
    }
}
impl Mcp {
    pub fn dirty(&self) -> bool {
        self.draft.as_ref().is_some_and(Draft::dirty)
    }
    pub fn view(&self) -> &Value {
        &self.data["config"][&self.scope]
    }
    pub fn editable(&self) -> bool {
        self.view()["editable"] == true && !self.working && self.error != "conflict"
    }
    pub fn selected(&self) -> &str {
        self.draft
            .as_ref()
            .and_then(Draft::original_name)
            .unwrap_or(&self.runtime)
    }
    pub fn server(&self) -> &Value {
        self.data["session"]["snapshot"]["servers"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|server| {
                string(server, "name")
                    == self
                        .draft
                        .as_ref()
                        .map(|d| d.name.text.as_str())
                        .unwrap_or(&self.runtime)
            })
            .unwrap_or(&Value::Null)
    }
    pub fn choose(&mut self, name: Option<&str>, runtime: bool) {
        self.confirmation = None;
        self.select = None;
        self.error.clear();
        self.saved = false;
        self.scroll_reset = true;
        self.tab = if runtime { "runtime" } else { "basic" }.into();
        self.runtime = if runtime { name.unwrap_or("") } else { "" }.into();
        self.revision = string(self.view(), "revision").into();
        self.draft = if runtime {
            None
        } else {
            Some(Draft::from(name.and_then(|name| {
                self.view()["servers"]
                    .as_array()
                    .and_then(|items| items.iter().find(|item| item["name"] == name))
                    .cloned()
            })))
        };
        self.fingerprint = self
            .draft
            .as_ref()
            .map(Draft::fingerprint)
            .unwrap_or_default();
    }
    pub fn opened(&mut self, value: Value, remembered: Option<&str>) {
        let epoch = self.epoch + 1;
        *self = Self {
            epoch,
            data: value,
            ..Default::default()
        };
        if let Some(value) = remembered.and_then(|v| serde_json::from_str::<Value>(v).ok()) {
            if value["scope"] == "project" && !self.data["config"]["project"].is_null() {
                self.scope = "project".into();
            }
            let name = string(&value, "name");
            let runtime = value["runtime"] == true;
            let list = if runtime {
                &self.data["session"]["snapshot"]["servers"]
            } else {
                &self.view()["servers"]
            };
            if list
                .as_array()
                .is_some_and(|items| items.iter().any(|item| item["name"] == name))
            {
                self.choose(Some(name), runtime);
                return;
            }
        }
        let first = self.view()["servers"]
            .as_array()
            .and_then(|items| items.first())
            .map(|item| string(item, "name").to_owned());
        if let Some(name) = first {
            self.choose(Some(&name), false);
        }
    }
    pub fn accept_overview(&mut self, value: Value) -> bool {
        let session = &value["session"];
        let generation = session["generation"].as_u64();
        let changed = session["applyState"] == "idle"
            && self.generation.is_some()
            && generation != self.generation;
        if session["applyState"] == "idle" || self.generation.is_none() {
            self.generation = generation;
        }
        self.data = value;
        changed
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mcp_draft_preserves_redacted_credentials_and_unknown_fields() {
        let mut d = Draft::from(Some(
            json!({"name":"safe","config":{"command":REDACTED,"args":REDACTED,"env":{"TOKEN":REDACTED},"future":{"keep":1},"enabled":false},"overrideOnly":false}),
        ));
        assert!(!d.dirty());
        d.enabled = true;
        let value = d.build(false).unwrap();
        assert_eq!(value["command"], REDACTED);
        assert_eq!(value["args"], REDACTED);
        assert_eq!(value["env"]["TOKEN"], REDACTED);
        assert_eq!(value["future"]["keep"], 1);
        assert!(d.dirty());
    }
    #[test]
    fn mcp_draft_blocks_invalid_arguments_and_extra_keys() {
        let mut d = Draft::from(None);
        d.endpoint = TextEdit::new("node");
        d.args = TextEdit::new("[1]");
        assert_eq!(d.build(false), Err("argsInvalid"));
        d.args = TextEdit::new("[]");
        for input in [
            r#"{"__proto__":{}}"#,
            r#"{"nested":{"constructor":1}}"#,
            r#"{"env":{}}"#,
        ] {
            d.advanced = TextEdit::new(input);
            assert_eq!(d.build(false), Err("advancedInvalid"));
        }
        d.advanced = TextEdit::new(r#"{"command":"oops"}"#);
        assert_eq!(d.build(false), Err("advancedReserved"));
        d.advanced = TextEdit::new(r#"{"headers":{"x":42}}"#);
        assert_eq!(d.build(false), Err("advancedInvalid"));
    }
    #[test]
    fn mcp_inherited_override_omits_transport_and_environment_is_explicit() {
        let mut d = Draft::from(None);
        d.name = TextEdit::new("global-service");
        assert_eq!(d.build(false), Err("endpointRequired"));
        let value = d.build(true).unwrap();
        assert!(value.get("command").is_none());
        d.env_name = TextEdit::new("TOKEN");
        d.env_value = TextEdit::new("value");
        assert!(!d.complete());
        assert!(d.add_env());
        assert!(d.complete());
        assert_eq!(d.build(true).unwrap()["env"]["TOKEN"], "value");
        assert!(!valid_env("1TOKEN"));
        assert!(!valid_env("constructor"));
    }
    #[test]
    fn mcp_ready_requires_real_exposure_and_active_tools() {
        let server = json!({"state":"connected","enabled":true,"tools":[{"name":"hello","exposure":"direct","registeredName":"mcp_hello"}]});
        let mut session =
            json!({"runtimeActive":true,"provider":"plugin","activeTools":["codemode"]});
        assert!(!ready(&server, &session));
        session["activeTools"] = json!(["mcp_hello"]);
        assert!(ready(&server, &session));
        session["provider"] = "external".into();
        assert!(!ready(&server, &session));
    }
    #[test]
    fn mcp_poll_updates_runtime_without_replacing_edited_draft() {
        let initial = json!({"config":{"global":{"revision":"one","editable":true,"servers":[{"name":"a","config":{"command":"node"}}]}},"session":{"generation":1,"applyState":"idle"}});
        let mut state = Mcp::default();
        state.opened(initial.clone(), None);
        state.draft.as_mut().unwrap().endpoint = TextEdit::new("changed");
        state.accept_overview(initial.clone());
        let mut changed = initial;
        changed["config"]["global"]["revision"] = "two".into();
        changed["session"]["generation"] = 2.into();
        assert!(state.accept_overview(changed));
        assert_eq!(state.revision, "one");
        assert_eq!(state.draft.as_ref().unwrap().endpoint.text, "changed");
    }
}
