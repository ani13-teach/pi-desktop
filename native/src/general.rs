use crate::i18n::t as tr;
use crate::{
    preferences::{self, Preferences},
    state::{AppState, Event},
};
use rune::{El, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit, Slider};
use serde_json::{Value, json};

#[cfg(test)]
#[path = "general_tests.rs"]
mod tests;

#[derive(Default)]
pub struct General {
    pub draft: Preferences,
    pub baseline: Preferences,
    pub code: Option<bool>,
    pub shell: Option<bool>,
    pub baseline_code: Option<bool>,
    pub baseline_shell: Option<bool>,
    pub discard: bool,
    pub reload_needed: bool,
}
pub struct Saved {
    pub request: u64,
    pub code: Option<bool>,
    pub shell: Option<bool>,
    pub preferences: Option<Preferences>,
    pub error: String,
    pub reload_needed: bool,
}
impl General {
    pub fn open(&mut self, preferences: &Preferences) {
        *self = Self {
            draft: preferences.clone(),
            baseline: preferences.clone(),
            reload_needed: self.reload_needed,
            ..Default::default()
        };
    }
    pub fn dirty(&self) -> bool {
        self.draft != self.baseline
            || self.code != self.baseline_code
            || self.shell != self.baseline_shell
    }
    pub fn loaded(&mut self, value: &Value) {
        let code = value["nativeGeneral"]["code"]["enabled"].as_bool();
        let shell = if value["nativeGeneral"]["shell"]["isWindows"] == true {
            value["nativeGeneral"]["shell"]["powerShellEnabled"].as_bool()
        } else {
            None
        };
        if self.code == self.baseline_code {
            self.code = code;
        }
        if self.shell == self.baseline_shell {
            self.shell = shell;
        }
        self.baseline_code = code;
        self.baseline_shell = shell;
    }
}
impl AppState {
    pub fn general_changed(&mut self) {
        self.settings.notice.clear();
        self.settings.error.clear();
    }
    pub fn reset_general(&mut self) {
        let locale = self.general.draft.locale.clone();
        self.general.draft = Preferences {
            locale,
            quote_selection: true,
            ..Preferences::default()
        };
        if self.general.code.is_some() {
            self.general.code = Some(false);
        }
        if self.general.shell.is_some() {
            self.general.shell = Some(false);
        }
        self.settings.notice.clear();
        self.settings.error.clear();
    }
    pub fn save_general(&mut self) {
        if !self.general.dirty()
            || self.settings.busy
            || self.maintenance.manual_busy()
            || self.settings.loading
            || self.client.is_none()
        {
            return;
        }
        let Some(path) = self.preferences_path.clone() else {
            self.settings.error = "界面偏好目录尚未就绪".into();
            return;
        };
        self.settings.busy = true;
        self.settings.error.clear();
        self.settings.notice.clear();
        self.settings.request += 1;
        let request = self.settings.request;
        let draft = self.general.draft.clone();
        let mut code = self.general.baseline_code;
        let mut shell = self.general.baseline_shell;
        let target_code = self.general.code;
        let target_shell = self.general.shell;
        let session = self.selected.clone();
        let pending = self.general.reload_needed;
        self.worker(move |client, emitter| {
            let mut reload_needed = pending;
            let mut saved = None;
            let result = (|| -> Result<(), String> {
                for (url, previous, target, field) in [
                    ("/api/tools/codemode", &mut code, target_code, "enabled"),
                    (
                        "/api/tools/settings",
                        &mut shell,
                        target_shell,
                        "powerShellEnabled",
                    ),
                ] {
                    if target.is_none() || *previous == target {
                        continue;
                    }
                    let value = client.http_method("PUT", url, Some(json!({"enabled":target})))?;
                    if value[field].as_bool() != target {
                        return Err("设置未生效".into());
                    }
                    *previous = target;
                    reload_needed = true;
                }
                preferences::save(&path, &draft)?;
                saved = Some(draft);
                Ok(())
            })();
            let mut error = result.err().unwrap_or_default();
            if reload_needed && !session.is_empty() {
                match client.http(
                    &format!("/api/agent/{session}"),
                    Some(json!({"type":"reload"})),
                ) {
                    Ok(_) => reload_needed = false,
                    Err(e) => {
                        if error.is_empty() {
                            error = format!("设置已保存，会话重载失败：{e}");
                        }
                    }
                }
            }
            emitter.send(Event::General(Saved {
                request,
                code,
                shell,
                preferences: saved,
                error,
                reload_needed,
            }));
        });
    }
    pub fn general_saved(&mut self, event: Saved) {
        if event.request != self.settings.request {
            return;
        }
        self.settings.busy = false;
        self.general.baseline_code = event.code;
        self.general.baseline_shell = event.shell;
        self.general.reload_needed = event.reload_needed;
        if let Some(preferences) = event.preferences {
            self.thoughts.reset_expanded();
            if !preferences.quote_selection {
                self.quote.selection = None;
                self.quote.input = false;
            }
            self.preferences = preferences.clone();
            self.general.baseline = preferences;
            self.theme = self.preferences.theme.clone();
        }
        self.settings.error = event.error;
        if self.settings.error.is_empty() {
            self.settings.notice = "已保存".into();
        }
    }
    pub fn reload_general_session(&mut self) {
        if self.settings.busy || self.selected.is_empty() {
            return;
        }
        self.settings.busy = true;
        let request = self.settings.request;
        let session = self.selected.clone();
        let code = self.general.baseline_code;
        let shell = self.general.baseline_shell;
        self.worker(move |c, e| {
            let result = c.http(
                &format!("/api/agent/{session}"),
                Some(json!({"type":"reload"})),
            );
            e.send(Event::General(Saved {
                request,
                code,
                shell,
                preferences: None,
                reload_needed: result.is_err(),
                error: result.err().unwrap_or_default(),
            }));
        });
    }
}
pub(crate) fn card(
    title: &str,
    hint: &str,
    glyph: &'static rune::Icon,
    content: El,
    padding: f32,
    s: &AppState,
    k: &Kit,
) -> El {
    let heading = row()
        .w_full()
        .gap(14.0)
        .items_start()
        .child(rune::icon(glyph, 22.0).color(k.c.text_muted).mt(1.0))
        .child({
            let mut copy = col().grow(1.0).min_w(0.0).gap(6.0).child(
                text(tr(title))
                    .font(rune::TextStyle::new(18.0, 650.0).lh(25.2))
                    .color(k.c.text_base),
            );
            if !hint.is_empty() {
                copy = copy.child(
                    text(tr(hint))
                        .font(rune::TextStyle::new(13.0, 400.0).lh(20.8))
                        .color(k.c.text_muted)
                        .wrap()
                        .w_full(),
                );
            }
            copy
        });
    col()
        .w_full()
        .padding(padding)
        .gap(20.0)
        .radius(12.0)
        .border(1.0, k.c.border_weak)
        .fill(surface(s, k))
        .child(heading)
        .child(content)
}
pub fn surface(s: &AppState, k: &Kit) -> rune::Color {
    if (s.theme == "auto" || s.theme == "light") && k.c.bg_base.r > 0.5 {
        rune::Color::WHITE
    } else {
        k.c.bg_base
    }
}
pub(crate) fn switch(active: bool, label: &str, k: &Kit) -> El {
    let mut track = row()
        .size(46.0, 26.0)
        .padding(3.0)
        .center_y()
        .radius(13.0)
        .fill(if active {
            k.c.text_accent
        } else {
            k.c.text_accent.alpha(0.16)
        })
        .role("switch")
        .checked(active)
        .label(tr(label))
        .focusable(true)
        .focus_ring(2.0, 2.0, k.c.text_accent)
        .focus_ring_radius(13.0)
        .hit();
    if active {
        track = track.child(row().grow(1.0));
    }
    track = track.child(row().size(20.0, 20.0).radius(10.0).fill(if active {
        k.c.text_contrast
    } else {
        k.c.text_muted
    }));
    if !active {
        track = track.child(row().grow(1.0));
    }
    track
}
pub(crate) fn setting(label: &str, hint: &str, control: El, k: &Kit) -> El {
    row()
        .w_full()
        .min_h(58.0)
        .gap(20.0)
        .center_y()
        .child({
            let mut copy = col().grow(1.0).min_w(0.0).gap(4.0).child(
                text(tr(label))
                    .font(rune::TextStyle::new(14.0, 500.0).lh(21.0))
                    .color(k.c.text_base)
                    .wrap()
                    .w_full(),
            );
            if !hint.is_empty() {
                copy = copy.child(
                    text(tr(hint))
                        .font(rune::TextStyle::new(13.0, 400.0).lh(19.5))
                        .color(k.c.text_muted)
                        .wrap()
                        .w_full(),
                );
            }
            copy
        })
        .child(control)
}
fn retry_error(s: &AppState, k: &Kit, key: &str) -> El {
    let Some(error) = s.settings.value["nativeGeneral"][key].as_str() else {
        return col();
    };
    row()
        .w_full()
        .gap(8.0)
        .child(
            text(tr(error))
                .font(k.ty.small)
                .color(k.c.danger.fg)
                .grow(1.0)
                .min_w(0.0)
                .wrap(),
        )
        .child(
            Button::new(tr("重试"))
                .disabled(s.settings.busy || s.settings.loading)
                .on_press(|s: &mut AppState| s.show_settings(crate::settings::Section::General))
                .build(k),
        )
}
pub fn view(s: &AppState, k: &Kit) -> El {
    let compact = s.workspace.viewport[0] <= 900.0;
    let padding = if compact { 20.0 } else { 24.0 };
    let margin = if compact { 16.0 } else { 24.0 };
    let panel_width = (s.workspace.viewport[0] - margin * 2.0).min(1320.0);
    let inner_width = (panel_width - padding * 4.0 - 10.0).min(1240.0 - padding * 2.0);
    let columns = if s.workspace.viewport[0] <= 1200.0 {
        3.0
    } else {
        6.0
    };
    let tile_width = ((inner_width - (columns - 1.0) * 12.0) / columns).floor();
    let card_bg = surface(s, k);
    let mut themes = row()
        .w_full()
        .gap(12.0)
        .flex_wrap()
        .role("radiogroup")
        .label(tr("外观"));
    for (id, label, hint, glyph) in [
        ("light", "浅色", "清爽明亮的界面", &crate::icons::SUN),
        ("dark", "深色", "专注的暗色主题", &crate::icons::MOON),
        (
            "auto",
            "跟随系统",
            "与系统外观保持一致",
            &crate::icons::MONITOR,
        ),
        ("pine", "松夜", "柔和护眼的深色", &crate::icons::PINE),
        ("mist", "雾青", "清新的绿色调", &crate::icons::MIST),
        ("rose", "蔷薇", "柔和温暖的蔷薇色", &crate::icons::ROSE),
    ] {
        let selected = s.general.draft.theme == id;
        let mut tile = row()
            .w(tile_width)
            .min_h(92.0)
            .px(14.0)
            .py(18.0)
            .gap(12.0)
            .center_y()
            .radius(8.0)
            .border(
                if selected { 2.0 } else { 1.0 },
                if selected {
                    k.c.text_accent
                } else {
                    k.c.border_weak
                },
            )
            .fill(if selected {
                card_bg.mix(k.c.text_accent, 0.07)
            } else {
                card_bg
            })
            .hover_fill(k.c.hover)
            .role("radio")
            .checked(selected)
            .label(tr(label))
            .focusable(true)
            .tab_index(if selected { 0 } else { -1 })
            .focus_ring(2.0, 2.0, k.c.text_accent)
            .focus_ring_radius(8.0)
            .on_key(move |s: &mut AppState, event, tx| {
                let order = ["light", "dark", "auto", "pine", "mist", "rose"];
                let index = order.iter().position(|name| *name == id).unwrap_or(0);
                let next = match event.key {
                    rune::Key::Left | rune::Key::Up => (index + order.len() - 1) % order.len(),
                    rune::Key::Right | rune::Key::Down => (index + 1) % order.len(),
                    _ => return false,
                };
                s.general.draft.theme = order[next].into();
                s.general_changed();
                tx.focus(format!("general-theme-{}", order[next]), true);
                true
            })
            .hit()
            .on_press(move |s: &mut AppState| {
                s.general.draft.theme = id.into();
                s.general_changed();
            })
            .child(rune::icon(glyph, 24.0).color(if selected {
                k.c.text_accent
            } else {
                k.c.text_base
            }))
            .child(
                col()
                    .grow(1.0)
                    .min_w(0.0)
                    .gap(6.0)
                    .child(
                        text(tr(label))
                            .font(rune::TextStyle::new(14.0, 600.0).lh(21.0))
                            .color(if selected {
                                k.c.text_accent
                            } else {
                                k.c.text_base
                            }),
                    )
                    .child(
                        text(tr(hint))
                            .font(rune::TextStyle::new(12.0, 400.0).lh(18.0))
                            .color(k.c.text_muted)
                            .wrap()
                            .w_full(),
                    ),
            );
        if selected {
            tile = tile.child(
                row()
                    .absolute(tile_width - 25.0, 8.0)
                    .size(17.0, 17.0)
                    .radius(8.5)
                    .fill(k.c.text_accent)
                    .center()
                    .child(
                        text("✓")
                            .font(rune::TextStyle::new(11.0, 600.0))
                            .color(k.c.text_inverse),
                    ),
            );
        }
        themes = themes.child(tile.key(format!("general-theme-{id}")));
    }
    let slider_width = (((inner_width - 20.0) / 2.0) - 78.0).max(140.0);
    let width = Slider::new("general-chat-width", s.general.draft.width)
        .range(820.0..=2000.0)
        .step(10.0)
        .width(slider_width)
        .label(tr("聊天内容宽度"))
        .hide_label()
        .value_text(format!("{}px", s.general.draft.width))
        .on_change(|s: &mut AppState, value, _| {
            s.general.draft.width = value;
            s.general_changed();
        })
        .build(k);
    let font = Slider::new("general-chat-font-size", s.general.draft.font_size)
        .range(12.0..=24.0)
        .step(1.0)
        .width(slider_width)
        .label(tr("聊天字体大小"))
        .hide_label()
        .value_text(format!("{}px", s.general.draft.font_size))
        .on_change(|s: &mut AppState, value, _| {
            s.general.draft.font_size = value;
            s.general_changed();
        })
        .build(k);
    let ranges = col()
        .w_full()
        .gap(12.0)
        .child(setting(
            "settings.thinkingExpandedDefault",
            "settingsUi.thinkingHint",
            switch(
                s.general.draft.thinking_expanded,
                "settings.thinkingExpandedDefault",
                k,
            )
            .on_press(|s: &mut AppState| {
                s.general.draft.thinking_expanded = !s.general.draft.thinking_expanded;
                s.general_changed();
            })
            .key("general-thinking-expanded"),
            k,
        ))
        .child(setting(
            "聊天内容宽度",
            "settings.chatContentWidthDescription",
            row().gap(20.0).center_y().child(width).child(
                text(format!("{}px", s.general.draft.width))
                    .font(k.ty.small)
                    .color(k.c.text_muted)
                    .w(58.0),
            ),
            k,
        ))
        .child(setting(
            "聊天字体大小",
            "settingsUi.fontHint",
            row().gap(20.0).center_y().child(font).child(
                text(format!("{}px", s.general.draft.font_size))
                    .font(k.ty.small)
                    .color(k.c.text_muted)
                    .w(58.0),
            ),
            k,
        ));
    let code = col()
        .w_full()
        .child(setting(
            "启用 Code Mode",
            "settingsUi.codeReload",
            switch(s.general.code == Some(true), "启用 Code Mode", k)
                .disabled(s.general.code.is_none())
                .on_press(|s: &mut AppState| {
                    s.general.code = s.general.code.map(|v| !v);
                    s.general_changed();
                })
                .key("general-code"),
            k,
        ))
        .child(retry_error(s, k, "codeError"));
    let mut body = col()
        .w_full()
        .max_w(1240.0)
        .gap(20.0)
        .child(card(
            "外观",
            "选择浅色或深色主题，也可以跟随系统设置。",
            &crate::icons::PALETTE,
            themes,
            padding,
            s,
            k,
        ))
        .child(card(
            "对话",
            "调整对话区的显示与交互体验。",
            &crate::icons::CHAT,
            ranges,
            padding,
            s,
            k,
        ))
        .child(card(
            "settingsUi.quickActions",
            "",
            &crate::icons::TOOLS,
            setting(
                "settings.quoteSelection",
                "settingsUi.quoteHint",
                switch(
                    s.general.draft.quote_selection,
                    "settings.quoteSelection",
                    k,
                )
                .on_press(|s: &mut AppState| {
                    s.general.draft.quote_selection = !s.general.draft.quote_selection;
                    s.general_changed();
                })
                .key("general-quote-selection"),
                k,
            ),
            padding,
            s,
            k,
        ))
        .child(card(
            "Code Mode",
            "settingsUi.codeHint",
            &crate::icons::TERMINAL,
            code,
            padding,
            s,
            k,
        ));
    if s.settings.value["nativeGeneral"]["shell"]["isWindows"] == true
        || s.settings.value["nativeGeneral"]["shellError"].is_string()
    {
        let shell = col()
            .w_full()
            .child(setting(
                "使用 PowerShell 替代 Bash",
                "settingsUi.shellHint",
                switch(
                    s.general.shell == Some(true),
                    "使用 PowerShell 替代 Bash",
                    k,
                )
                .disabled(s.general.shell.is_none())
                .on_press(|s: &mut AppState| {
                    s.general.shell = s.general.shell.map(|v| !v);
                    s.general_changed();
                })
                .key("general-shell"),
                k,
            ))
            .child(retry_error(s, k, "shellError"));
        body = body.child(card(
            "Shell 工具",
            "",
            &crate::icons::TERMINAL,
            shell,
            padding,
            s,
            k,
        ));
    }
    body = body.child(crate::maintenance::view(s, k, padding));
    let mut languages = row()
        .w_full()
        .gap(12.0)
        .role("radiogroup")
        .label(tr("common.language"));
    for (locale, label) in crate::i18n::LOCALES {
        let selected = s.general.draft.locale == locale;
        languages = languages.child(
            row()
                .grow(1.0)
                .min_w(0.0)
                .min_h(62.0)
                .padding(14.0)
                .gap(12.0)
                .center_y()
                .radius(8.0)
                .border(
                    1.0,
                    if selected {
                        k.c.text_accent
                    } else {
                        k.c.border_weak
                    },
                )
                .fill(if selected {
                    card_bg.mix(k.c.text_accent, 0.07)
                } else {
                    card_bg
                })
                .hover_fill(k.c.hover)
                .role("radio")
                .checked(selected)
                .label(label)
                .focusable(true)
                .focus_ring(2.0, 2.0, k.c.text_accent)
                .focus_ring_radius(8.0)
                .hit()
                .on_press(move |s: &mut AppState| {
                    s.general.draft.locale = locale.into();
                    s.general_changed();
                })
                .child(
                    text(tr(if selected { "●" } else { "○" }))
                        .font(k.ty.ui)
                        .color(if selected {
                            k.c.text_accent
                        } else {
                            k.c.text_muted
                        }),
                )
                .child(text(label).font(k.ty.ui_medium).color(k.c.text_base))
                .key(format!("general-locale-{locale}")),
        );
    }
    body = body.child(card(
        "common.language",
        "settings.languageDescription",
        &crate::icons::GLOBE,
        languages,
        padding,
        s,
        k,
    ));
    body.disabled(s.settings.busy)
}
pub fn footer(s: &AppState, k: &Kit) -> El {
    let status = if !s.settings.error.is_empty() {
        s.settings.error.as_str()
    } else if s.general.dirty() {
        "有未保存的更改"
    } else if !s.settings.notice.is_empty() {
        s.settings.notice.as_str()
    } else {
        "修改设置后需保存才能生效。"
    };
    let mut footer = row()
        .w_full()
        .min_h(72.0)
        .px(24.0)
        .py(14.0)
        .gap(16.0)
        .center_y()
        .fill(surface(s, k))
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .child(rune::icon(&crate::icons::INFO, 18.0).color(k.c.text_accent))
        .child(
            text(if status == "已保存" {
                tr("settingsUi.saved")
            } else {
                tr(status)
            })
            .font(k.ty.small)
            .color(if s.settings.error.is_empty() {
                k.c.text_muted
            } else {
                k.c.danger.fg
            })
            .wrap()
            .grow(1.0)
            .min_w(0.0),
        );
    if s.general.reload_needed && !s.selected.is_empty() {
        footer = footer.child(
            Button::new(tr("重新加载会话"))
                .disabled(s.settings.busy)
                .on_press(|s: &mut AppState| s.reload_general_session())
                .build(k)
                .h(40.0)
                .key("general-reload"),
        );
    }
    footer
        .child(
            Button::new(tr("settingsUi.reset"))
                .variant(ButtonVariant::Ghost)
                .disabled(s.settings.busy)
                .on_press(|s: &mut AppState| s.reset_general())
                .build(k)
                .fill(surface(s, k))
                .border(1.0, k.c.border_weak)
                .h(40.0)
                .px(18.0)
                .key("general-reset"),
        )
        .child(
            Button::new(tr(if s.settings.busy {
                "正在保存…"
            } else {
                "保存更改"
            }))
            .variant(ButtonVariant::Submit)
            .disabled(
                !s.general.dirty()
                    || s.settings.busy
                    || s.settings.loading
                    || s.maintenance.manual_busy(),
            )
            .on_press(|s: &mut AppState| s.save_general())
            .build(k)
            .h(40.0)
            .px(18.0)
            .key("general-save"),
        )
}
pub fn discard(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if !s.general.discard {
        return;
    }
    rune_kit::Dialog::new("discard-settings", tr("放弃未保存的更改？"))
        .open(true)
        .fit()
        .width(420.0)
        .close_label(tr("继续编辑"))
        .on_close(|s: &mut AppState| s.general.discard = false)
        .child(
            col()
                .padding(16.0)
                .gap(16.0)
                .child(
                    text(tr("你有未保存的设置更改。确定要放弃吗？"))
                        .font(k.ty.ui)
                        .color(k.c.text_base)
                        .wrap(),
                )
                .child(
                    row()
                        .gap(8.0)
                        .child(
                            Button::new(tr("继续编辑"))
                                .on_press(|s: &mut AppState| s.general.discard = false)
                                .build(k)
                                .key("general-keep-editing"),
                        )
                        .child(
                            Button::new(tr("放弃更改"))
                                .variant(ButtonVariant::Submit)
                                .on_press(|s: &mut AppState| {
                                    s.general.open(&s.preferences);
                                    s.close_settings();
                                })
                                .build(k)
                                .key("general-discard"),
                        ),
                ),
        )
        .build(k, layers);
}
