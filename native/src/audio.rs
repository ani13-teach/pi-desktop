use crate::{
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, Tx, icon, row};
use rune_kit::Kit;
use std::{
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};
pub const RATE: u32 = 48_000;
pub fn pcm() -> &'static [u8] {
    static PCM: OnceLock<Vec<u8>> = OnceLock::new();
    PCM.get_or_init(|| {
        let samples = (f64::from(RATE) * 0.63).round() as usize;
        let mut bytes = Vec::with_capacity(samples * 2);
        for index in 0..samples {
            let time = index as f64 / f64::from(RATE);
            let mut value = 0.0;
            for (tone, freq) in [523.25, 659.25].iter().enumerate() {
                let age = time - tone as f64 * 0.18;
                if !(0.0..0.45).contains(&age) {
                    continue;
                }
                let gain = if age < 0.02 {
                    0.18 * age / 0.02
                } else {
                    0.18 * (0.001_f64 / 0.18).powf((age - 0.02) / 0.43)
                };
                value += (2.0 * std::f64::consts::PI * freq * age).sin() * gain;
            }
            bytes.extend_from_slice(
                &((value.clamp(-1.0, 1.0) * f64::from(i16::MAX)).round() as i16).to_le_bytes(),
            );
        }
        bytes
    })
}
pub struct Audio {
    pub enabled: bool,
    pub notifications: u64,
    pub dialog: Option<(String, String)>,
    dirty: bool,
    saving: bool,
    revision: u64,
    due: Option<Instant>,
    written: Arc<Mutex<u64>>,
}
impl Default for Audio {
    fn default() -> Self {
        Self {
            enabled: true,
            notifications: 0,
            dialog: None,
            dirty: false,
            saving: false,
            revision: 0,
            due: None,
            written: Arc::default(),
        }
    }
}
fn persist(
    path: &std::path::Path,
    written: &Mutex<u64>,
    revision: u64,
    enabled: bool,
) -> Result<(), String> {
    let mut last = written.lock().map_err(|e| e.to_string())?;
    if revision >= *last {
        crate::preferences::save_sound_enabled(path, enabled)?;
        *last = revision
    }
    Ok(())
}
impl Audio {
    pub fn dirty_before_boot(&self) -> bool {
        self.dirty
    }
}
impl AppState {
    pub fn toggle_sound(&mut self) {
        self.audio.enabled = !self.audio.enabled;
        self.audio.revision += 1;
        self.audio.dirty = true;
        self.audio.due = Some(Instant::now() + Duration::from_millis(250));
    }
    pub fn foreground_sound_allowed(&self) -> bool {
        !self.sessions.iter().any(|session| {
            session["id"] == self.selected && session["relation"]["kind"] == "subagent"
        })
    }
    pub fn notify_sound(&mut self, eligible: bool) {
        if !eligible || !self.audio.enabled {
            return;
        }
        self.audio.notifications += 1;
        #[cfg(not(test))]
        std::thread::spawn(|| {
            let result = crate::platform::play_pcm(pcm(), RATE);
            if std::env::args().any(|arg| arg == "--window-script") {
                if let Ok(path) = std::env::var("PI_NATIVE_AUDIO_PROBE") {
                    use std::io::Write;
                    if let Ok(mut file) = std::fs::OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(path)
                    {
                        let value = serde_json::json!({"ok":result.is_ok(),"error":result.as_ref().err(),"bytes":pcm().len(),"rate":RATE});
                        let _ = writeln!(file, "{value}");
                    }
                }
            }
            if let Err(error) = result {
                eprintln!("[audio] {error}");
            }
        });
    }
    pub fn notify_dialog_sound(&mut self, id: &str) {
        let key = (self.selected.clone(), id.to_owned());
        if self.audio.dialog.as_ref() == Some(&key) {
            return;
        }
        self.audio.dialog = Some(key);
        self.notify_sound(self.foreground_sound_allowed());
    }
    pub fn sound_saved(&mut self, revision: u64, result: Result<(), String>) {
        self.audio.saving = false;
        if result.is_ok() && revision == self.audio.revision {
            self.audio.dirty = false;
            self.audio.due = None;
        } else if self.audio.dirty {
            self.audio.due = Some(
                Instant::now()
                    + if result.is_err() {
                        Duration::from_secs(5)
                    } else {
                        Duration::ZERO
                    },
            );
        }
        if let Err(error) = result {
            self.notice = error;
        }
    }
    pub fn sound_tick(&mut self, tx: &mut Tx) {
        if !self.audio.dirty || self.audio.saving {
            return;
        }
        let Some(due) = self.audio.due else { return };
        if Instant::now() < due {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return;
        }
        let Some(path) = self.preferences_path.clone() else {
            return;
        };
        let Some(emitter) = self.emitter.clone() else {
            return;
        };
        self.audio.saving = true;
        let revision = self.audio.revision;
        let enabled = self.audio.enabled;
        let written = self.audio.written.clone();
        std::thread::spawn(move || {
            emitter.send(Event::SoundSaved(
                revision,
                persist(&path, &written, revision, enabled),
            ))
        });
    }
    pub fn flush_sound(&mut self) {
        if !self.audio.dirty {
            return;
        }
        if let Some(path) = self.preferences_path.as_ref() {
            if persist(
                path,
                &self.audio.written,
                self.audio.revision,
                self.audio.enabled,
            )
            .is_ok()
            {
                self.audio.dirty = false;
            }
        }
    }
}
static ON: rune::Icon = rune::Icon {
    name: "sound-on",
    view: 24.0,
    body: r#"<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></g>"#,
};
static OFF: rune::Icon = rune::Icon {
    name: "sound-off",
    view: 24.0,
    body: r#"<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></g>"#,
};
pub fn view(s: &AppState, k: &Kit) -> El {
    row()
        .w(32.0)
        .h(32.0)
        .radius(9.0)
        .center()
        .role("button")
        .label(tr(if s.audio.enabled {
            "chat.disableSound"
        } else {
            "chat.enableSound"
        }))
        .focusable(true)
        .hover_fill(k.c.hover)
        .hit()
        .on_press(|s: &mut AppState| s.toggle_sound())
        .child(
            icon(if s.audio.enabled { &ON } else { &OFF }, 12.0).color(if s.audio.enabled {
                k.c.text_muted
            } else {
                k.c.text_faint.alpha(0.55)
            }),
        )
        .key(if s.audio.enabled {
            "sound-enabled"
        } else {
            "sound-disabled"
        })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tones_match_original_envelope_and_durations() {
        let data = pcm();
        assert_eq!(data.len(), (f64::from(RATE) * 0.63).round() as usize * 2);
        let sample = |index: usize| {
            f64::from(i16::from_le_bytes([data[index * 2], data[index * 2 + 1]]))
                / f64::from(i16::MAX)
        };
        for index in [0, 480, 2400, 9600, 20000, 28000] {
            let time = index as f64 / f64::from(RATE);
            let expected = [523.25, 659.25]
                .iter()
                .enumerate()
                .map(|(tone, freq)| {
                    let age = time - tone as f64 * 0.18;
                    if !(0.0..0.45).contains(&age) {
                        0.0
                    } else {
                        let gain = if age < 0.02 {
                            age * 9.0
                        } else {
                            0.18 * (0.001_f64 / 0.18).powf((age - 0.02) / 0.43)
                        };
                        (std::f64::consts::TAU * freq * age).sin() * gain
                    }
                })
                .sum::<f64>();
            assert!((sample(index) - expected).abs() < 1.0 / f64::from(i16::MAX));
        }
        assert!(std::ptr::eq(data.as_ptr(), pcm().as_ptr()));
    }
    #[test]
    fn muted_subagent_and_repeated_dialogs_do_not_notify() {
        let mut s = AppState::new();
        s.selected = "normal".into();
        s.notify_sound(true);
        assert_eq!(s.audio.notifications, 1);
        s.toggle_sound();
        s.notify_sound(true);
        s.notify_dialog_sound("q");
        assert_eq!(s.audio.notifications, 1);
        s.toggle_sound();
        s.notify_dialog_sound("q");
        assert_eq!(s.audio.notifications, 1);
        s.notify_dialog_sound("next");
        assert_eq!(s.audio.notifications, 2);
        s.sessions
            .push(serde_json::json!({"id":"normal","relation":{"kind":"subagent"}}));
        s.notify_dialog_sound("child");
        assert_eq!(s.audio.notifications, 2);
        s.notify_sound(false);
        assert_eq!(s.audio.notifications, 2);
    }
    #[test]
    fn foreground_inspection_suppression_does_not_override_chat_window_rule() {
        let mut s = AppState::new();
        s.selected = "normal".into();
        s.activity_changed(crate::session_activity::Changed::Snapshot(Ok(serde_json::json!({"sessionListVersion":1,"runningSessionIds":[],"completionNotificationSuppressedSessionIds":["normal"]}))));
        assert!(s.foreground_sound_allowed());
        s.notify_dialog_sound("foreground");
        assert_eq!(s.audio.notifications, 1);
    }
    #[test]
    fn sound_writes_preserve_unknown_fields_and_ignore_older_workers() {
        let root =
            std::env::temp_dir().join(format!("pi-native-audio-pref-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("native-ui.json");
        std::fs::write(&path, br#"{"unknown":{"keep":true}}"#).unwrap();
        let written = Mutex::new(0);
        persist(&path, &written, 2, false).unwrap();
        persist(&path, &written, 1, true).unwrap();
        crate::preferences::save(&path, &Default::default()).unwrap();
        assert!(!crate::preferences::load(root.to_str().unwrap()).sound_enabled);
        let value: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(value["unknown"]["keep"], true);
        std::fs::remove_file(path).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
