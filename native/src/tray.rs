use crate::{
    i18n::translate,
    state::{AppState, Event},
};
use rune::{
    App, AppHandle, AppSpec, CloseResponse, Cx, El, WindowHandle, WindowOptions, WindowSpec,
    WindowsWindowOptions, col, row, text,
};
use std::time::{Duration, Instant};
#[cfg(windows)]
#[path = "tray_windows.rs"]
mod native;
#[derive(Default)]
pub struct Lifecycle {
    pub main: Option<AppHandle<AppState>>,
    pub popup: Option<AppHandle<Panel>>,
    pub window: Option<WindowHandle>,
    #[cfg(windows)]
    pub native: Option<native::Tray>,
    pub panel_open: bool,
    hidden: Option<Instant>,
    ticket: u64,
    checking: bool,
    pub sleeping: bool,
    style: (String, String),
}
pub struct SleepCheck {
    ticket: u64,
    result: Result<serde_json::Value, String>,
}
pub struct Panel {
    pub main: AppHandle<AppState>,
    pub window: Option<WindowHandle>,
    pub theme: String,
    pub locale: String,
    focused: bool,
    blur: Option<Instant>,
}
pub fn instance_id() -> String {
    use std::hash::{Hash, Hasher};
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    std::env::var_os("PI_CODING_AGENT_DIR")
        .unwrap_or_default()
        .to_string_lossy()
        .replace('\\', "/")
        .to_lowercase()
        .hash(&mut hash);
    format!("com.pi-desktop.native.{:x}", hash.finish())
}
pub fn enabled() -> bool {
    cfg!(windows)
        && !rune::is_headless()
        && std::env::var("PI_DESKTOP_SMOKE").ok().as_deref() != Some("1")
        && std::env::var_os("PI_DESKTOP_SCENARIO").is_none()
}
fn panel_view(s: &Panel, cx: &mut Cx<Panel>) -> El {
    let theme = crate::theme::build(&s.theme, cx.env().system_dark);
    let k = &theme.kit;
    let label = |key| translate(&s.locale, key);
    let main = s.main.clone();
    let quit = s.main.clone();
    let open = row()
        .grow(1.0)
        .min_w(0.0)
        .h(36.0)
        .center()
        .radius(8.0)
        .fill(k.c.bg_accent)
        .hover_fill(k.c.bg_accent.alpha(0.9))
        .role("button")
        .label(label("message.trayOpen"))
        .focusable(true)
        .press_on_return()
        .hit()
        .on_press(move |_: &mut Panel| {
            main.update(|s, _| s.tray_restore());
        })
        .key("tray-open")
        .child(
            text(label("message.trayOpen"))
                .font(rune::TextStyle::new(12.0, 500.0).lh(20.0))
                .color(k.c.text_contrast),
        );
    let exit = row()
        .grow(1.0)
        .min_w(0.0)
        .h(36.0)
        .center()
        .radius(8.0)
        .fill(k.c.bg_deep)
        .border(1.0, k.c.border_base)
        .hover_fill(k.c.hover)
        .role("button")
        .label(label("message.trayQuit"))
        .focusable(true)
        .press_on_return()
        .hit()
        .on_press(move |_: &mut Panel| quit.quit())
        .key("tray-quit")
        .child(
            text(label("message.trayQuit"))
                .font(rune::TextStyle::new(12.0, 500.0).lh(20.0))
                .color(k.c.text_base),
        );
    col()
        .w_full()
        .h_full()
        .px(18.0)
        .py(18.0)
        .border(1.0, k.c.border_base)
        .radius(12.0)
        .fill(k.c.bg_base)
        .clip_rounded(12.0)
        .child(
            row()
                .w_full()
                .center_y()
                .gap(10.0)
                .child(crate::icons::brand(36.0))
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(4.0)
                        .child(
                            text(crate::branding::NAME)
                                .font(rune::TextStyle::new(15.0, 600.0).lh(20.0))
                                .color(k.c.text_base),
                        )
                        .child(
                            text(label("message.trayRunning"))
                                .font(rune::TextStyle::new(12.0, 400.0).lh(18.0))
                                .color(k.c.text_muted)
                                .wrap(),
                        ),
                ),
        )
        .child(col().grow(1.0))
        .child(row().w_full().gap(8.0).child(open).child(exit))
        .on_key(|s: &mut Panel, event, tx| {
            if event.key == rune::Key::Escape {
                if let Some(window) = &s.window {
                    window.hide();
                }
                s.main.update(|s, _| s.tray.panel_open = false);
                tx.live_only();
                true
            } else {
                false
            }
        })
}
pub fn attach(app: &mut App<AppState>) {
    if !enabled() {
        return;
    }
    let main = app.handle();
    let state_main = main.clone();
    let panel = App::new(AppSpec {
        min_size: Some((0.0, 0.0)),
        poll: Some(|s: &mut Panel, _, tx| {
            if let Some(due) = s.blur {
                if !s.focused && due <= Instant::now() {
                    s.blur = None;
                    if let Some(window) = &s.window {
                        window.hide();
                    }
                    s.main.update(|s, _| s.tray.panel_open = false);
                    return true;
                }
                tx.wake_after(due.saturating_duration_since(Instant::now()));
            }
            false
        }),
        ..AppSpec::new(crate::branding::NAME, (300.0, 156.0), || unreachable!(), panel_view)
    })
    .init(move || Panel {
        main: state_main.clone(),
        window: None,
        theme: "auto".into(),
        locale: crate::platform::ui_locale(),
        focused: false,
        blur: None,
    })
    .window_options(WindowOptions {
        borderless: true,
        always_on_top: true,
        visible: false,
        resizable: false,
        min_size: Some((0.0, 0.0)),
        ..Default::default()
    })
    .windows_window(
        WindowsWindowOptions::default()
            .tool_window(true)
            .undecorated_shadow(true),
    )
    .on_focus(|s, focused, tx| {
        s.focused = focused;
        s.blur = (!focused).then(|| Instant::now() + Duration::from_millis(150));
        if !focused {
            tx.wake_after(Duration::from_millis(150));
        }
    })
    .on_close_request(|s, _| {
        if let Some(window) = &s.window {
            window.hide();
        }
        s.main.update(|s, _| s.tray.panel_open = false);
        CloseResponse::Defer
    });
    let panel_handle = panel.handle();
    let ready = panel_handle.clone();
    let panel = panel.on_ready(move |window| {
        let window = window.clone();
        ready.update(move |s, _| s.window = Some(window));
    });
    let (popup, window) = app.window(WindowSpec::from_app("pi-desktop-tray", panel));
    let installed_main = main.clone();
    main.update(move |s, _| {
        s.tray.main = Some(installed_main);
        s.tray.popup = Some(popup);
        s.tray.window = Some(window);
    });
}
impl Lifecycle {
    pub fn installed(&self) -> bool {
        #[cfg(windows)]
        {
            self.native.is_some()
        }
        #[cfg(not(windows))]
        {
            false
        }
    }
}
impl AppState {
    pub fn tray_install(&mut self) {
        #[cfg(windows)]
        if let Some(window) = &self.preview.window {
            native::window_icon(window);
        }
        #[cfg(windows)]
        if self.tray.native.is_none() {
            if let Some(main) = self.tray.main.clone() {
                match native::Tray::start(
                    main,
                    translate(&self.preferences.locale, "message.trayHint"),
                ) {
                    Ok(tray) => self.tray.native = Some(tray),
                    Err(error) => eprintln!("Tray install failed: {error}"),
                }
            }
        }
    }
    pub fn tray_toggle(&mut self, position: (i32, i32)) {
        let Some(popup) = &self.tray.popup else {
            return;
        };
        self.tray.panel_open = !self.tray.panel_open;
        if self.tray.panel_open {
            popup.set_position(position);
            popup.open();
        } else {
            popup.hide();
        }
    }
    pub fn tray_restore(&mut self) {
        self.math.hold();
        self.tray.panel_open = false;
        if let Some(popup) = &self.tray.popup {
            popup.hide();
        }
        self.tray.ticket += 1;
        self.tray.hidden = None;
        self.tray.checking = false;
        #[cfg(windows)]
        if let Some(window) = &self.preview.window {
            native::show_main(window);
        }
        if let Some(main) = &self.tray.main {
            main.open();
        }
    }
    pub fn tray_close_request(&mut self) -> CloseResponse {
        if self.tray.installed() && !self.tray.sleeping && !rune::quitting() {
            self.math.rest();
            self.tray.ticket += 1;
            self.tray.hidden = Some(Instant::now());
            self.tray.checking = false;
            self.tray.panel_open = false;
            if let Some(popup) = &self.tray.popup {
                popup.hide();
            }
            #[cfg(windows)]
            if let Some(window) = &self.preview.window {
                native::hide_main(window);
            }
            CloseResponse::Defer
        } else {
            CloseResponse::Close
        }
    }
    pub fn tray_tick(&mut self, tx: &mut rune::Tx) {
        let style = (
            self.preferences.theme.clone(),
            self.preferences.locale.clone(),
        );
        if self.tray.style != style {
            if let Some(popup) = &self.tray.popup {
                let (theme, locale) = style.clone();
                popup.update(move |s, _| {
                    s.theme = theme;
                    s.locale = locale;
                });
            }
            #[cfg(windows)]
            if let Some(tray) = &self.tray.native {
                tray.set_tip(translate(&style.1, "message.trayHint"));
            }
            self.tray.style = style;
        }
        let Some(hidden) = self.tray.hidden else {
            return;
        };
        if self.tray.checking || self.tray.sleeping {
            return;
        }
        let due = hidden + Duration::from_secs(60);
        if Instant::now() < due {
            tx.wake_after(due.saturating_duration_since(Instant::now()));
            return;
        }
        if self.client.is_none() {
            self.tray.hidden = Some(Instant::now());
            return;
        }
        self.tray.checking = true;
        let ticket = self.tray.ticket;
        self.worker(move |client, emitter| {
            let result = client.call_timeout(
                "runtime.status",
                serde_json::json!({}),
                Duration::from_secs(5),
            );
            emitter.send(Event::TraySleep(SleepCheck { ticket, result }));
        });
    }
    pub fn tray_sleep_checked(&mut self, check: SleepCheck) {
        if check.ticket != self.tray.ticket {
            return;
        }
        self.tray.checking = false;
        eprintln!(
            "tray.runtime {}",
            match &check.result {
                Ok(value) => value.to_string(),
                Err(error) => error.clone(),
            }
        );
        if self.tray.hidden.is_none() {
            return;
        }
        if check
            .result
            .as_ref()
            .is_ok_and(|value| value["busy"] == false)
        {
            self.tray.sleeping = true;
            if let Some(main) = &self.tray.main {
                main.close();
            }
        } else {
            self.tray.hidden = Some(Instant::now());
        }
    }
    pub fn shutdown(&mut self) {
        self.cancel_login();
        self.flush_navigation();
        self.flush_projects();
        self.flush_unread_sessions();
        self.flush_tool_preset();
        self.flush_sound();
        self.flush_model_favorites();
        self.preview.close();
        #[cfg(windows)]
        {
            self.tray.native.take();
        }
        if let Some(client) = self.client.take() {
            client.shutdown();
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn all_palettes_and_languages_fit_original_popup() {
        for theme in crate::theme::THEMES {
            for (locale, _) in crate::i18n::LOCALES {
                let app = App::new(AppSpec::new(
                    "test",
                    (1.0, 1.0),
                    AppState::new,
                    crate::view::view,
                ));
                let state = Panel {
                    main: app.handle(),
                    window: None,
                    theme: theme.into(),
                    locale: locale.into(),
                    focused: true,
                    blur: None,
                };
                let mut rt = rune::Runtime::new(
                    state,
                    panel_view,
                    (300.0, 156.0),
                    rune::Env {
                        system_dark: false,
                        scale: 1.0,
                    },
                );
                for _ in 0..3 {
                    rt.frame(1.0 / 60.0);
                }
                for key in ["tray-open", "tray-quit"] {
                    let rect = rt.presented(key).unwrap().0;
                    assert!(
                        rect[0] >= 17.0
                            && rect[1] >= 0.0
                            && rect[0] + rect[2] <= 283.0
                            && rect[1] + rect[3] <= 139.0,
                        "{theme}/{locale}/{key}: {rect:?}"
                    );
                    assert!(rect[3] >= 35.9);
                }
            }
        }
    }
    #[test]
    fn missing_tray_closes_instead_of_leaving_an_invisible_process() {
        let mut s = AppState::new();
        assert!(!s.tray.installed());
        assert!(matches!(s.tray_close_request(), CloseResponse::Close));
    }
    #[test]
    fn busy_and_failed_checks_keep_background_and_idle_check_allows_release() {
        let mut s = AppState::new();
        s.tray.ticket = 4;
        for result in [
            Ok(serde_json::json!({"busy":true})),
            Err("disconnected".into()),
        ] {
            s.tray.hidden = Some(Instant::now() - Duration::from_secs(61));
            s.tray.checking = true;
            s.tray_sleep_checked(SleepCheck { ticket: 4, result });
            assert!(!s.tray.sleeping);
            assert!(!s.tray.checking);
            assert!(s.tray.hidden.unwrap().elapsed() < Duration::from_secs(1));
        }
        s.tray_sleep_checked(SleepCheck {
            ticket: 4,
            result: Ok(serde_json::json!({"busy":false})),
        });
        assert!(s.tray.sleeping);
        s.tray_restore();
        assert!(s.tray.hidden.is_none());
        assert_eq!(s.tray.ticket, 5);
    }
    #[test]
    fn stale_sleep_receipt_preserves_current_check_and_ui() {
        let mut s = AppState::new();
        s.tray.ticket = 3;
        s.tray.checking = true;
        s.tray_sleep_checked(SleepCheck {
            ticket: 2,
            result: Ok(serde_json::json!({"busy":false})),
        });
        assert!(s.tray.checking);
        assert!(!s.tray.sleeping);
    }
}
