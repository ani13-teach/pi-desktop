use crate::{
    i18n::{self, t as tr},
    preferences,
    state::{AppState, Event},
};
use rune::{El, Tx, col, text};
use rune_kit::Kit;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::PathBuf,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const DAY_MS: u64 = 24 * 60 * 60 * 1000;
const CHECK_INTERVAL: Duration = Duration::from_secs(60 * 60);
#[derive(Default)]
pub struct Maintenance {
    pub cleaning: bool,
    pub automatic: bool,
    pub exporting: bool,
    clean_request: u64,
    export_request: u64,
    pub last: HashMap<String, u64>,
    signature: Option<(bool, String)>,
    next: Option<Instant>,
    pub cleanup_result: Option<Result<Value, String>>,
    pub export_result: Option<Result<String, String>>,
}
impl Maintenance {
    pub fn manual_busy(&self) -> bool {
        self.cleaning && !self.automatic
    }
}
pub enum MaintenanceEvent {
    Cleaned {
        request: u64,
        cwd: String,
        automatic: bool,
        result: Result<Value, String>,
        timestamp: Option<u64>,
    },
    Exported {
        request: u64,
        settings_request: u64,
        path: String,
        result: Result<Value, String>,
    },
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .try_into()
        .unwrap_or(u64::MAX)
}
fn due(previous: Option<u64>, current: u64) -> bool {
    previous.is_none_or(|previous| current.saturating_sub(previous) >= DAY_MS)
}
fn protected_paths(preferences_path: &std::path::Path) -> Result<Vec<String>, String> {
    let (node, backend) = crate::bridge::runtime_paths()?;
    let here = backend.parent().ok_or("Missing backend directory")?;
    let dist = here.parent().ok_or("Missing runtime resources")?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut paths = vec![
        exe.clone(),
        node.clone(),
        here.into(),
        dist.join("renderer"),
    ];
    if let Some(parent) = exe.parent() {
        paths.push(parent.join("WebView2Loader.dll"));
    }
    if let Some(parent) = node.parent() {
        paths.push(parent.join("node_modules"));
    }
    if let Some(parent) = preferences_path.parent() {
        paths.push(parent.into());
    }
    Ok(paths
        .into_iter()
        .map(|path| path.to_string_lossy().into_owned())
        .collect())
}
impl AppState {
    pub fn begin_cleanup(&mut self, automatic: bool) {
        if self.client.is_none()
            || self.maintenance.cleaning
            || self.cwd.text.is_empty()
            || self.settings.busy
        {
            return;
        }
        let Some(path) = self.preferences_path.clone() else {
            return;
        };
        self.maintenance.clean_request += 1;
        let request = self.maintenance.clean_request;
        self.maintenance.cleaning = true;
        self.maintenance.automatic = automatic;
        if !automatic {
            self.maintenance.cleanup_result = None;
        }
        let cwd = self.cwd.text.clone();
        self.worker(move |client, emitter| {
            let mut timestamp = None;
            let result = (|| -> Result<Value, String> {
                let protected = protected_paths(&path)?;
                client.http("/api/cwd/validate", Some(json!({"cwd":cwd})))?;
                if automatic {
                    for _ in 0..20 {
                        if client.call("runtime.status", json!({}))?["busy"] == false {
                            break;
                        }
                        std::thread::sleep(Duration::from_millis(100));
                    }
                }
                let result =
                    client.call("cleanup.run", json!({"cwd":cwd,"protectedPaths":protected}))?;
                for key in ["removed", "bytes", "skipped"] {
                    if result[key].as_u64().is_none() {
                        return Err("清理响应格式错误".into());
                    }
                }
                if automatic {
                    let time = now();
                    preferences::mark_cleaned(&path, &cwd, time)?;
                    timestamp = Some(time);
                }
                Ok(result)
            })();
            emitter.send(Event::Maintenance(MaintenanceEvent::Cleaned {
                request,
                cwd,
                automatic,
                result,
                timestamp,
            }));
        });
    }
    pub fn maintenance_tick(&mut self, tx: &mut Tx) -> bool {
        let signature = (self.preferences.cleanup_enabled, self.cwd.text.clone());
        if self.maintenance.signature.as_ref() != Some(&signature) {
            self.maintenance.signature = Some(signature);
            self.maintenance.next = None;
        }
        if !self.preferences.cleanup_enabled || self.client.is_none() || self.cwd.text.is_empty() {
            return false;
        }
        let current = Instant::now();
        if let Some(next) = self.maintenance.next {
            if let Some(remaining) = next.checked_duration_since(current) {
                tx.wake_after(remaining);
                return false;
            }
        }
        self.maintenance.next = Some(current + CHECK_INTERVAL);
        tx.wake_after(CHECK_INTERVAL);
        if self.phase == crate::state::Phase::Running
            || self.settings.busy
            || self.maintenance.cleaning
            || !due(self.maintenance.last.get(&self.cwd.text).copied(), now())
        {
            return false;
        }
        self.begin_cleanup(true);
        self.maintenance.cleaning
    }
    pub fn export_cache_log(&mut self, tx: &mut Tx) {
        if self.client.is_none() || self.maintenance.exporting || self.settings.busy {
            return;
        }
        self.maintenance.exporting = true;
        self.maintenance.export_result = None;
        tx.save_file(
            rune::FileDialogOptions {
                title: i18n::translate(&self.preferences.locale, "settingsUi.cacheLogExport"),
                file_name: Some(format!("pi-cache-{}.jsonl", crate::platform::utc_stamp())),
                ..Default::default()
            }
            .filter(
                i18n::translate(&self.preferences.locale, "settingsUi.cacheLogTitle"),
                &["jsonl"],
            ),
            |s: &mut AppState, selected, _| match selected {
                Ok(Some(path)) => s.begin_cache_export(path),
                Ok(None) => s.maintenance.exporting = false,
                Err(error) => {
                    s.maintenance.exporting = false;
                    s.maintenance.export_result = Some(Err(error.to_string()));
                }
            },
        );
    }
    fn begin_cache_export(&mut self, path: PathBuf) {
        if self.client.is_none() {
            self.maintenance.exporting = false;
            return;
        }
        self.maintenance.export_request += 1;
        let request = self.maintenance.export_request;
        let settings_request = self.settings.request;
        let path = path.to_string_lossy().into_owned();
        self.worker(move |client, emitter| {
            let result = client
                .call("cache.export", json!({"filePath":path}))
                .and_then(|value| {
                    if value["events"].as_u64().is_none() || value["bytes"].as_u64().is_none() {
                        return Err("导出响应格式错误".into());
                    }
                    Ok(value)
                });
            emitter.send(Event::Maintenance(MaintenanceEvent::Exported {
                request,
                settings_request,
                path,
                result,
            }));
        });
    }
    pub fn accept_maintenance(&mut self, event: MaintenanceEvent) {
        match event {
            MaintenanceEvent::Cleaned {
                request,
                cwd,
                automatic,
                result,
                timestamp,
            } if request == self.maintenance.clean_request => {
                self.maintenance.cleaning = false;
                if let Some(timestamp) = timestamp {
                    self.maintenance.last.insert(cwd.clone(), timestamp);
                }
                if automatic {
                    if let Err(error) = &result {
                        eprintln!("native-cleanup-error {error}");
                    }
                }
                if !automatic && cwd == self.cwd.text {
                    self.maintenance.cleanup_result = Some(result);
                }
            }
            MaintenanceEvent::Exported {
                request,
                settings_request,
                path,
                result,
            } if request == self.maintenance.export_request => {
                self.maintenance.exporting = false;
                if self.settings_open && self.settings.request == settings_request {
                    self.maintenance.export_result = Some(result.map(|_| path));
                }
            }
            _ => {}
        }
    }
}
fn bytes(value: u64) -> String {
    if value >= 1024 * 1024 * 1024 {
        format!("{:.1} GB", value as f64 / (1024.0 * 1024.0 * 1024.0))
    } else if value >= 1024 * 1024 {
        format!("{:.1} MB", value as f64 / (1024.0 * 1024.0))
    } else if value >= 1024 {
        format!("{:.0} KB", value as f64 / 1024.0)
    } else {
        format!("{value} B")
    }
}
fn feedback(message: String, error: bool, k: &Kit) -> El {
    text(message)
        .font(rune::TextStyle::new(13.0, 400.0).lh(19.5))
        .role(if error { "alert" } else { "status" })
        .color(if error { k.c.danger.fg } else { k.c.text_muted })
        .wrap()
        .w_full()
}
fn action(label: &str, s: &AppState, k: &Kit) -> El {
    rune::row()
        .h(40.0)
        .px(18.0)
        .radius(7.0)
        .border(1.0, k.c.border_weak)
        .fill(crate::general::surface(s, k))
        .hover_fill(k.c.hover)
        .center_y()
        .role("button")
        .label(tr(label))
        .focusable(true)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .focus_ring_radius(7.0)
        .hit()
        .child(
            text(tr(label))
                .font(rune::TextStyle::new(14.0, 400.0).lh(21.0))
                .color(k.c.text_muted),
        )
}
pub fn view(s: &AppState, k: &Kit, padding: f32) -> El {
    let state = &s.maintenance;
    let mut cleanup = col()
        .w_full()
        .gap(12.0)
        .child(crate::general::setting(
            "settingsUi.cleanupEnabled",
            "",
            crate::general::switch(
                s.general.draft.cleanup_enabled,
                "settingsUi.cleanupEnabled",
                k,
            )
            .on_press(|s: &mut AppState| {
                s.general.draft.cleanup_enabled = !s.general.draft.cleanup_enabled;
                s.general_changed();
            })
            .disabled(s.settings.busy || state.manual_busy())
            .key("general-cleanup-enabled"),
            k,
        ))
        .child(crate::general::setting(
            "settingsUi.cleanupNow",
            "",
            action(
                if state.manual_busy() {
                    "settingsUi.cleanupWorking"
                } else {
                    "settingsUi.cleanupNow"
                },
                s,
                k,
            )
            .disabled(s.cwd.text.is_empty() || state.cleaning || s.settings.busy)
            .on_press(|s: &mut AppState| s.begin_cleanup(false))
            .h(40.0)
            .key("general-cleanup-now")
            .px(18.0)
            .radius(7.0)
            .fill(crate::general::surface(s, k))
            .border(1.0, k.c.border_weak)
            .hover_fill(k.c.hover),
            k,
        ));
    if let Some(result) = &state.cleanup_result {
        cleanup = cleanup.child(match result {
            Ok(value) => {
                let count = value["removed"].to_string();
                let size = bytes(value["bytes"].as_u64().unwrap_or(0));
                let skipped = value["skipped"].to_string();
                feedback(
                    i18n::format(
                        "settingsUi.cleanupComplete",
                        &[("count", &count), ("size", &size), ("skipped", &skipped)],
                    ),
                    false,
                    k,
                )
            }
            Err(error) => feedback(
                format!("{} {}", tr("settingsUi.cleanupFailed"), tr(error)),
                true,
                k,
            ),
        });
    }
    let mut export = col().w_full().child(crate::general::setting(
        "settingsUi.cacheLogExport",
        "",
        action(
            if state.exporting {
                "settingsUi.cacheLogExporting"
            } else {
                "settingsUi.cacheLogExport"
            },
            s,
            k,
        )
        .disabled(state.exporting || s.settings.busy)
        .on_press_tx(AppState::export_cache_log)
        .h(40.0)
        .key("general-cache-export")
        .px(18.0)
        .radius(7.0)
        .fill(crate::general::surface(s, k))
        .border(1.0, k.c.border_weak)
        .hover_fill(k.c.hover),
        k,
    ));
    if let Some(result) = &state.export_result {
        export = export.child(match result {
            Ok(path) => feedback(
                i18n::format("settingsUi.cacheLogExported", &[("path", path)]),
                false,
                k,
            ),
            Err(error) => feedback(
                format!("{} {}", tr("settingsUi.cacheLogFailed"), tr(error)),
                true,
                k,
            ),
        });
    }
    col()
        .w_full()
        .gap(20.0)
        .child(crate::general::card(
            "settingsUi.cleanupTitle",
            "settingsUi.cleanupHint",
            &crate::icons::FILE,
            cleanup,
            padding,
            s,
            k,
        ))
        .child(crate::general::card(
            "settingsUi.cacheLogTitle",
            "settingsUi.cacheLogHint",
            &crate::icons::FILE,
            export,
            padding,
            s,
            k,
        ))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn daily_cleanup_skips_recent_and_future_timestamps() {
        assert!(due(None, DAY_MS));
        assert!(due(Some(100), DAY_MS + 100));
        assert!(!due(Some(100), DAY_MS + 99));
        assert!(!due(Some(DAY_MS), 0));
    }
    #[test]
    fn stale_operations_do_not_clear_current_work_or_overwrite_status() {
        let mut state = AppState::new();
        state.maintenance.clean_request = 3;
        state.maintenance.cleaning = true;
        state.accept_maintenance(MaintenanceEvent::Cleaned {
            request: 2,
            cwd: state.cwd.text.clone(),
            automatic: false,
            result: Ok(json!({})),
            timestamp: None,
        });
        assert!(state.maintenance.cleaning);
        state.accept_maintenance(MaintenanceEvent::Cleaned {
            request: 3,
            cwd: state.cwd.text.clone(),
            automatic: false,
            result: Ok(json!({"removed":1})),
            timestamp: None,
        });
        assert!(!state.maintenance.cleaning);
        assert_eq!(
            state
                .maintenance
                .cleanup_result
                .as_ref()
                .unwrap()
                .as_ref()
                .unwrap()["removed"],
            1
        );
    }
    #[test]
    fn cancelling_or_leaving_export_keeps_stale_result_out_of_current_settings() {
        let mut state = AppState::new();
        state.settings_open = true;
        state.settings.request = 7;
        state.maintenance.exporting = true;
        state.maintenance.export_request = 2;
        state.accept_maintenance(MaintenanceEvent::Exported {
            request: 2,
            settings_request: 6,
            path: "old.jsonl".into(),
            result: Ok(json!({})),
        });
        assert!(!state.maintenance.exporting);
        assert!(state.maintenance.export_result.is_none());
    }
}
