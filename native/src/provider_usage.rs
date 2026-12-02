use crate::{
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    time::{Duration, Instant},
};
const IDS: [&str; 8] = [
    "openai-codex",
    "deepseek",
    "openrouter",
    "moonshotai",
    "moonshotai-cn",
    "minimax",
    "minimax-cn",
    "vercel-ai-gateway",
];
#[derive(Default)]
pub struct Usage {
    pub snapshots: HashMap<String, Value>,
    displays: HashMap<String, Value>,
    errors: HashMap<String, String>,
    pending: HashSet<String>,
    formatted: HashSet<String>,
    done: HashMap<String, Instant>,
}
pub struct Done {
    pub provider: String,
    pub queried: bool,
    pub result: Result<(Value, Value), String>,
    pub save_error: Option<String>,
}
pub fn valid(value: &Value) -> bool {
    value["status"] == "ready"
        && value["report"]["buckets"]
            .as_array()
            .is_some_and(|list| list.len() <= 2000)
        && value["report"]["metrics"]
            .as_array()
            .is_some_and(|list| list.len() <= 2000)
        && value["report"]["capturedAt"]
            .as_f64()
            .is_some_and(|number| number.is_finite())
}
pub fn parse(value: &Value) -> HashMap<String, Value> {
    value
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(id, value)| IDS.contains(&id.as_str()) && valid(value))
        .map(|(id, value)| (id.clone(), value.clone()))
        .collect()
}
impl AppState {
    pub fn usage_feedback_tick(&mut self, tx: &mut rune::Tx) -> bool {
        let before = self.usage.done.len();
        self.usage
            .done
            .retain(|_, time| time.elapsed() < Duration::from_secs(2));
        for time in self.usage.done.values() {
            if let Some(delay) = Duration::from_secs(2).checked_sub(time.elapsed()) {
                tx.wake_after(delay);
            }
        }
        before != self.usage.done.len()
    }
    pub fn usage_tick(&mut self) {
        if self.client.is_none()
            || !self.settings_open
            || self.settings.section != crate::settings::Section::Models
        {
            return;
        }
        let provider = self.models_config.selection["providerId"]
            .as_str()
            .unwrap_or("")
            .to_owned();
        if !IDS.contains(&provider.as_str())
            || self.usage.formatted.contains(&provider)
            || self.usage.pending.contains(&provider)
        {
            return;
        }
        if let Some(snapshot) = self.usage.snapshots.get(&provider).cloned() {
            self.usage.formatted.insert(provider.clone());
            self.usage.pending.insert(provider.clone());
            let locale = crate::platform::ui_locale();
            let available = tr("providerUsage.available");
            self.worker(move|client,emitter|{let result=client.call("native.provider-usage-format",json!({"providerId":provider,"snapshot":snapshot,"locale":locale,"availableLabel":available})).map(|display|(snapshot,display));emitter.send(Event::ProviderUsage(Done{provider,queried:false,result,save_error:None}));});
        }
    }
    pub fn query_usage(&mut self) {
        if self.settings.busy {
            return;
        }
        let provider = self.models_config.selection["providerId"]
            .as_str()
            .unwrap_or("")
            .to_owned();
        if !IDS.contains(&provider.as_str()) || self.usage.pending.contains(&provider) {
            return;
        }
        let kind = if self.models_config.selection["type"] == "oauth" {
            "oauthProviders"
        } else {
            "apiKeyProviders"
        };
        let allowed = self.models_config.providers[kind]
            .as_array()
            .into_iter()
            .flatten()
            .any(|entry| {
                entry["id"] == provider
                    && (entry["configured"] == true || entry["loggedIn"] == true)
            });
        if !allowed {
            return;
        }
        self.usage.pending.insert(provider.clone());
        self.usage.errors.remove(&provider);
        self.usage.done.remove(&provider);
        let path = self.preferences_path.clone();
        let locale = crate::platform::ui_locale();
        let available = tr("providerUsage.available");
        self.worker(move|client,emitter|{let mut save_error=None;let result=(||->Result<(Value,Value),String>{let snapshot=client.http("/api/provider-usage/query",Some(json!({"providerId":provider})))?;if !valid(&snapshot){return Err(snapshot["message"].as_str().unwrap_or("providerUsage.queryFailed").into());}let display=client.call("native.provider-usage-format",json!({"providerId":provider,"snapshot":snapshot,"locale":locale,"availableLabel":available}))?;if let Some(path)=path{if let Err(error)=crate::preferences::save_provider_usage(&path,&provider,&snapshot){save_error=Some(error);}}Ok((snapshot,display))})();emitter.send(Event::ProviderUsage(Done{provider,queried:true,result,save_error}));});
    }
    pub fn usage_done(&mut self, event: Done) {
        self.usage.pending.remove(&event.provider);
        self.usage.formatted.insert(event.provider.clone());
        match event.result {
            Ok((snapshot, display)) => {
                self.usage
                    .snapshots
                    .insert(event.provider.clone(), snapshot);
                self.usage.displays.insert(event.provider.clone(), display);
                self.usage.errors.remove(&event.provider);
                if event.queried {
                    self.usage
                        .done
                        .insert(event.provider.clone(), Instant::now());
                }
                if let Some(error) = event.save_error {
                    self.usage.errors.insert(event.provider, error);
                }
            }
            Err(error) => {
                self.usage.errors.insert(event.provider, error);
            }
        }
    }
}
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value)
        .font(rune::TextStyle::new(12.0, 400.0))
        .color(k.c.text_muted)
        .wrap()
}
pub fn view(s: &AppState, k: &Kit, enabled: bool) -> El {
    let provider = s.models_config.selection["providerId"]
        .as_str()
        .unwrap_or("");
    if !IDS.contains(&provider) {
        return row();
    }
    let busy = s.usage.pending.contains(provider);
    let done = s
        .usage
        .done
        .get(provider)
        .is_some_and(|time| time.elapsed() < Duration::from_secs(2));
    let display = s.usage.displays.get(provider);
    let mut body = col().w_full().gap(16.0);
    let mut header = row()
        .w_full()
        .gap(8.0)
        .center_y()
        .child(
            label(tr("providerUsage.usage"), k)
                .font(rune::TextStyle::new(13.0, 600.0))
                .color(k.c.text_base),
        )
        .child(
            Button::new(tr(if busy {
                "providerUsage.refreshing"
            } else {
                "providerUsage.refresh"
            }))
            .label_with(move |_, ink| {
                rune::icon(
                    if done {
                        &crate::icons::CHECK
                    } else {
                        &crate::icons::REFRESH
                    },
                    14.0,
                )
                .color(ink)
            })
            .variant(ButtonVariant::GhostMuted)
            .on_press(AppState::query_usage)
            .disabled(!enabled || busy || s.settings.busy)
            .build(k)
            .w(32.0)
            .h(30.0)
            .key("provider-usage-refresh"),
        );
    if let Some(display) = display {
        header = header.child(
            label(
                tr("providerUsage.updated")
                    .replace("{time}", display["updated"].as_str().unwrap_or("")),
                k,
            )
            .font(rune::TextStyle::new(14.0, 400.0)),
        );
    }
    body = body.child(header);
    if let Some(error) = s.usage.errors.get(provider) {
        let translated = tr(error);
        let shown = if translated == *error {
            tr("providerUsage.queryFailed")
        } else {
            translated
        };
        body = body.child(label(shown, k).color(k.c.danger.fg));
    } else if display.is_none() {
        body = body.child(label(tr("providerUsage.notQueried"), k));
    }
    if let Some(display) = display {
        let mut rows = col().w_full().gap(8.0);
        for entry in display["rows"].as_array().into_iter().flatten() {
            rows = rows.child(
                row()
                    .w_full()
                    .gap(14.0)
                    .center_y()
                    .child(
                        label(entry["label"].as_str().unwrap_or(""), k)
                            .font(rune::TextStyle::new(14.0, 400.0).mono())
                            .grow(1.0)
                            .min_w(0.0)
                            .truncate(),
                    )
                    .child(
                        label(entry["value"].as_str().unwrap_or(""), k)
                            .font(rune::TextStyle::new(14.0, 400.0).mono())
                            .color(k.c.text_base)
                            .grow(1.0)
                            .min_w(0.0)
                            .truncate(),
                    ),
            );
        }
        body = body.child(rows);
    }
    body
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn supported_provider_ids_match_original_and_cache_rejects_malformed_entries() {
        let original = include_str!("../../lib/provider-usage-ids.ts");
        let listed = original.split("as const;").next().unwrap();
        let ids = listed
            .lines()
            .filter_map(|line| line.trim().strip_prefix('"'))
            .map(|line| line.split('"').next().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(ids, IDS);
        let report =
            json!({"status":"ready","report":{"capturedAt":100,"buckets":[],"metrics":[]}});
        let cached =
            json!({"deepseek":report,"unsupported":report,"openrouter":{"status":"query-failed"}});
        let parsed = parse(&cached);
        assert_eq!(parsed.len(), 1);
        assert!(parsed.contains_key("deepseek"));
    }
}
