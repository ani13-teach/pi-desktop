use rune::TextEdit;
use serde_json::{Value, json};
use std::{collections::HashMap, time::Instant};
pub const NUMBERS: [(&str, &str); 4] = [
    ("classifierTimeoutMs", "automode.timeout"),
    ("fastClassifierMaxTokens", "automode.maxTokens"),
    ("maxUserTranscriptTokens", "automode.transcriptUser"),
    ("maxToolTranscriptTokens", "automode.transcriptTool"),
];
pub const BOOLS: [(&str, &str); 4] = [
    ("classifyReadOnlyTools", "automode.classifyReadOnly"),
    ("allowInsideWorkingDirectory", "automode.allowInside"),
    ("logEnabled", "automode.logEnabled"),
    ("logClassifierIo", "automode.logIo"),
];
pub fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or("")
}
pub fn unavailable_model_label(spec: &str) -> String {
    let spec = spec
        .trim()
        .strip_prefix("desktop-v1:")
        .unwrap_or(spec.trim());
    let label = match spec.split_once('/') {
        Some((provider, id)) if !provider.is_empty() && !id.is_empty() => {
            format!("{id} ({provider})")
        }
        _ => spec.into(),
    };
    crate::i18n::t("automode.modelUnavailable").replace("{model}", &label)
}
pub struct ModelRow {
    pub id: u64,
    pub revision: u64,
    pub spec: TextEdit,
    pub confirmed: bool,
    pub result: Option<(bool, String)>,
}
pub struct AutoMode {
    pub data: Value,
    pub baseline: Value,
    pub flags: Value,
    pub fields: HashMap<String, TextEdit>,
    pub models: Vec<ModelRow>,
    pub options: Vec<Value>,
    pub next_row: u64,
    pub context: String,
    pub runtime: Value,
    pub status: Value,
    pub runtime_error: String,
    pub runtime_pending: Option<u64>,
    pub runtime_session: String,
    pub runtime_request: u64,
    pub epoch: u64,
    pub runtime_deadline: Option<Instant>,
    pub scope: String,
    pub select: Option<String>,
    pub scope_highlight: usize,
    pub advanced: bool,
    pub rules: bool,
    pub error: String,
    pub saved: bool,
    pub working: bool,
    pub testing: Option<(u64, u64)>,
    pub test_request: Option<(u64, u64)>,
    pub confirm_scope: Option<String>,
    pub confirm_close: bool,
    pub focus_reset: bool,
}
impl Default for AutoMode {
    fn default() -> Self {
        Self {
            data: Value::Null,
            baseline: Value::Null,
            flags: json!({}),
            fields: HashMap::new(),
            models: Vec::new(),
            options: Vec::new(),
            next_row: 0,
            context: String::new(),
            runtime: Value::Null,
            status: json!({"kind":"loading"}),
            runtime_error: String::new(),
            runtime_pending: None,
            runtime_session: String::new(),
            runtime_request: 0,
            epoch: 0,
            runtime_deadline: None,
            scope: "global".into(),
            select: None,
            scope_highlight: 0,
            advanced: false,
            rules: false,
            error: String::new(),
            saved: false,
            working: false,
            testing: None,
            test_request: None,
            confirm_scope: None,
            confirm_close: false,
            focus_reset: false,
        }
    }
}
impl AutoMode {
    pub fn set_draft(&mut self, value: Value) {
        self.baseline = value.clone();
        self.flags = value.clone();
        self.fields.clear();
        for (key, value) in value.as_object().into_iter().flatten() {
            if key != "deniedPaths" && !NUMBERS.iter().any(|(field, _)| field == key) {
                continue;
            }
            if let Some(value) = value.as_str() {
                self.fields.insert(key.clone(), TextEdit::new(value));
            }
        }
        self.models.clear();
        let models = std::iter::once(string(&value, "classifierModel").to_owned()).chain(
            value["classifierFallbackModels"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(str::to_owned),
        );
        for spec in models {
            self.next_row += 1;
            self.models.push(ModelRow {
                id: self.next_row,
                revision: 0,
                spec: TextEdit::new(spec),
                confirmed: false,
                result: None,
            });
        }
        self.saved = false;
        self.error.clear();
        self.testing = None;
        self.test_request = None;
        self.select = None;
    }
    pub fn loaded(&mut self, value: &Value, cwd: &str) {
        self.data = value["config"].clone();
        self.context = cwd.into();
        self.scope = "global".into();
        self.options = value["options"].as_array().cloned().unwrap_or_default();
        self.runtime = Value::Null;
        self.status = json!({"kind":"loading"});
        self.runtime_error.clear();
        self.runtime_pending = None;
        self.runtime_deadline = None;
        self.set_draft(value["draft"].clone());
    }
    pub fn draft(&self) -> Value {
        let mut value = self.flags.clone();
        for (key, field) in &self.fields {
            value[key] = field.text.clone().into();
        }
        value["classifierModel"] = self
            .models
            .first()
            .map(|row| row.spec.text.clone())
            .unwrap_or_default()
            .into();
        value["classifierFallbackModels"] = self
            .models
            .iter()
            .skip(1)
            .map(|row| Value::String(row.spec.text.clone()))
            .collect::<Vec<_>>()
            .into();
        value
    }
    pub fn dirty_count(&self) -> usize {
        let draft = self.draft();
        self.baseline.as_object().map_or(0, |map| {
            map.iter()
                .filter(|(key, value)| draft[*key] != **value)
                .count()
        })
    }
    pub fn dirty(&self) -> bool {
        self.dirty_count() > 0
    }
    pub fn available(&self) -> bool {
        self.data["plugin"]["installed"] == true
            && self.data["plugin"]["enabled"] == true
            && self.data["plugin"]["error"].is_null()
            && self.status["kind"] != "error"
    }
    pub fn add_model(&mut self) {
        if self.working {
            return;
        }
        self.next_row += 1;
        self.models.push(ModelRow {
            id: self.next_row,
            revision: 0,
            spec: TextEdit::new(""),
            confirmed: false,
            result: None,
        });
        self.saved = false;
        self.error.clear();
    }
    pub fn choose_model(&mut self, id: u64, provider: &str, model: &str) {
        if self.working {
            return;
        }
        if let Some(row) = self.models.iter_mut().find(|row| row.id == id) {
            row.spec = TextEdit::new(if model.is_empty() {
                String::new()
            } else {
                format!("{provider}/{model}")
            });
            row.revision += 1;
            row.confirmed = true;
            row.result = None;
        }
        self.saved = false;
        self.error.clear();
    }
    pub fn move_model(&mut self, id: u64, delta: isize) {
        if self.working {
            return;
        }
        let Some(index) = self.models.iter().position(|row| row.id == id) else {
            return;
        };
        let target = index as isize + delta;
        if target >= 0 && (target as usize) < self.models.len() {
            self.models.swap(index, target as usize);
        }
        self.saved = false;
        self.error.clear();
    }
    pub fn remove_model(&mut self, id: u64) {
        if self.working {
            return;
        }
        self.models.retain(|row| row.id != id);
        self.saved = false;
        self.error.clear();
    }
    pub fn model(&self, id: u64) -> Option<&str> {
        self.models
            .iter()
            .find(|row| row.id == id)
            .map(|row| row.spec.text.as_str())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn draft() -> Value {
        json!({"enabled":true,"classifierModel":"one/main","classifierFallbackModels":["two/backup"],"classifierTimeoutMs":"10000","deniedPaths":"private/**"})
    }
    #[test]
    fn auto_unavailable_model_label_keeps_exact_provider_and_nested_model_id() {
        let value = crate::i18n::scoped("en", || {
            unavailable_model_label("desktop-v1:custom/nested/model")
        });
        assert!(value.contains("nested/model (custom)"));
        assert!(!value.contains("desktop-v1:"));
    }
    #[test]
    fn auto_model_rows_keep_stable_identity_when_moving_and_clear_only_target_result() {
        let mut s = AutoMode::default();
        s.set_draft(draft());
        let first = s.models[0].id;
        let second = s.models[1].id;
        s.models[1].result = Some((true, "ok".into()));
        s.move_model(second, -1);
        assert_eq!(s.models[0].id, second);
        assert!(s.models[0].result.is_some());
        s.choose_model(first, "nested", "model/path");
        assert_eq!(s.models[1].revision, 1);
        assert_eq!(s.draft()["classifierModel"], "two/backup");
        assert_eq!(
            s.draft()["classifierFallbackModels"],
            json!(["nested/model/path"])
        );
    }
    #[test]
    fn auto_draft_keeps_blank_rows_and_numeric_text_until_original_patch_validation() {
        let mut s = AutoMode::default();
        s.set_draft(draft());
        assert!(!s.dirty());
        s.fields.get_mut("classifierTimeoutMs").unwrap().text = "bad".into();
        s.add_model();
        assert!(s.dirty());
        assert_eq!(s.draft()["classifierTimeoutMs"], "bad");
        assert_eq!(
            s.draft()["classifierFallbackModels"],
            json!(["two/backup", ""])
        );
        s.set_draft(s.baseline.clone());
        assert!(!s.dirty());
    }
}
