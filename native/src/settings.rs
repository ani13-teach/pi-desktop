use crate::i18n::t as tr;
use crate::{
    bridge::{Client, encode_path},
    state::{AppState, Event},
};
use rune::{El, ScrollSpec, col, row, text};
use rune_kit::{Button, ButtonVariant, Dialog, Kit};
use serde_json::{Value, json};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Section {
    General,
    Models,
    Skills,
    Agents,
    Mcp,
    Plugins,
    Automode,
}
impl Section {
    pub fn label(self) -> &'static str {
        match self {
            Self::General => "常规",
            Self::Models => "模型",
            Self::Skills => "技能",
            Self::Agents => "子代理",
            Self::Mcp => "MCP 工具服务",
            Self::Automode => "common.autoMode",
            Self::Plugins => "插件",
        }
    }
    pub fn key(self) -> &'static str {
        match self {
            Self::General => "general",
            Self::Models => "models",
            Self::Skills => "skills",
            Self::Agents => "agents",
            Self::Mcp => "mcp",
            Self::Automode => "automode",
            Self::Plugins => "plugins",
        }
    }
    pub(crate) fn url(self, cwd: &str, session: &str) -> String {
        let cwd = encode_path(cwd);
        match self {
            Self::Skills => format!("/api/skills?cwd={cwd}"),
            Self::Automode => format!("/api/automode?cwd={cwd}"),
            Self::Agents => format!("/api/subagents/profiles?cwd={cwd}"),
            Self::Mcp => format!(
                "/api/mcp?cwd={cwd}{}",
                if session.is_empty() {
                    String::new()
                } else {
                    format!("&sessionId={}", encode_path(session))
                }
            ),
            _ => String::new(),
        }
    }
}
pub struct Settings {
    pub section: Section,
    pub value: Value,
    pub loading: bool,
    pub busy: bool,
    pub error: String,
    pub notice: String,
    pub request: u64,
    pub trust_dialog: bool,
    pub restore_on_boot: bool,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            section: Section::General,
            value: Value::Null,
            loading: false,
            busy: false,
            error: String::new(),
            notice: String::new(),
            request: 0,
            trust_dialog: false,
            restore_on_boot: false,
        }
    }
}
pub struct SettingsEvent {
    pub request: u64,
    pub changed: bool,
    pub result: Result<Value, String>,
}
impl Settings {
    pub fn accept(&mut self, event: SettingsEvent) {
        if event.request != self.request {
            return;
        }
        self.loading = false;
        self.busy = false;
        match event.result {
            Ok(value) => {
                self.value = value;
                self.error.clear();
                if event.changed {
                    self.notice = "已保存".into();
                }
            }
            Err(error) => {
                self.error = error;
                self.notice.clear();
            }
        }
    }
}
fn load_resources(
    client: &Client,
    section: Section,
    cwd: &str,
    session: &str,
    locale: &str,
) -> Result<Value, String> {
    client.http("/api/cwd/validate", Some(json!({"cwd":cwd})))?;
    let trust = client.http(
        &format!("/api/project-trust?cwd={}", encode_path(cwd)),
        None,
    )?;
    if section == Section::Plugins {
        return crate::plugins::load(client, cwd, session);
    }
    if section == Section::Models {
        return crate::models_config::load(client);
    }
    if section == Section::Automode {
        return crate::automode_runtime::load(client, cwd, locale);
    }
    let url = section.url(cwd, session);
    let mut value = if url.is_empty() {
        json!({})
    } else {
        client.http(&url, None)?
    };
    if section == Section::General {
        for (key, url) in [
            ("code", "/api/tools/codemode"),
            ("shell", "/api/tools/settings"),
        ] {
            match client.http(url, None) {
                Ok(result) => value["nativeGeneral"][key] = result,
                Err(error) => value["nativeGeneral"][format!("{key}Error")] = error.into(),
            }
        }
    }
    if section == Section::Agents {
        match client.http(&format!("/api/models?cwd={}", encode_path(cwd)), None) {
            Ok(models) => value["nativeModels"] = models,
            Err(error) => value["nativeModelsError"] = error.into(),
        }
    }
    value["projectTrust"] = trust;
    Ok(value)
}
impl AppState {
    pub fn show_settings(&mut self, section: Section) {
        if self.actions.busy.is_some() {
            return;
        }
        if self.settings.busy || self.maintenance.manual_busy() {
            return;
        }
        if !self.settings_open {
            self.maintenance.cleanup_result = None;
            self.maintenance.export_result = None;
            self.general.open(&self.preferences);
            self.auto = Default::default();
        }
        self.cancel_login();
        self.picker.target = None;
        self.capture_navigation();
        self.settings.restore_on_boot = false;
        if !self.settings_open || section != Section::Agents {
            self.agents.runtime.close();
        }
        self.settings_open = true;
        self.settings.section = section;
        self.navigation.set_section(section);
        self.plugins.remove = None;
        self.settings.request += 1;
        self.settings.value = Value::Null;
        if section == Section::Agents {
            self.agents.loading(&self.cwd.text);
        }
        if section == Section::Models {
            self.models_config.ready = false;
        }
        self.settings.error.clear();
        self.settings.notice.clear();
        self.settings.loading = false;
        self.settings.trust_dialog = false;
        if self.client.is_none() {
            self.settings.error = "后台尚未连接".into();
            return;
        }
        if section == Section::Automode
            && self.auto.context == self.cwd.text
            && !self.auto.data.is_null()
        {
            return;
        }
        self.settings.loading = true;
        let request = self.settings.request;
        let cwd = self.cwd.text.clone();
        let session = self.selected.clone();
        let locale = self.preferences.locale.clone();
        self.worker(move |client, emitter| {
            let result = load_resources(&client, section, &cwd, &session, &locale);
            emitter.send(Event::Settings(SettingsEvent {
                request,
                changed: false,
                result,
            }));
        });
    }
    pub fn dismiss_settings(&mut self) {
        if self.picker.target.take().is_some() {
            self.picker.query.clear();
            return;
        }
        if self.auto.select.take().is_some() {
            return;
        }
        if self.models_config.select.take().is_some() {
            return;
        }
        self.close_settings();
    }
    pub fn close_settings(&mut self) {
        if self.settings.busy || self.maintenance.manual_busy() {
            return;
        }
        if self.auto.dirty() {
            self.auto.confirm_close = true;
            return;
        }
        if self.general.dirty() {
            self.general.discard = true;
            return;
        }
        self.cancel_login();
        self.picker.target = None;
        self.capture_navigation();
        self.settings_open = false;
        self.auto = Default::default();
        self.plugins.remove = None;
        self.settings.request += 1;
        self.settings.loading = false;
        self.settings.value = Value::Null;
        self.settings.trust_dialog = false;
    }
    pub fn settings_mutation(&mut self, method: &'static str, url: String, body: Value) {
        if self.settings.busy || self.settings.loading || self.client.is_none() {
            return;
        }
        self.settings.busy = true;
        self.settings.error.clear();
        self.settings.notice.clear();
        self.settings.request += 1;
        let request = self.settings.request;
        let section = self.settings.section;
        let cwd = self.cwd.text.clone();
        let session = self.selected.clone();
        let locale = self.preferences.locale.clone();
        self.worker(move |client, emitter| {
            let result = client
                .http_method(method, &url, Some(body))
                .and_then(|_| load_resources(&client, section, &cwd, &session, &locale));
            emitter.send(Event::Settings(SettingsEvent {
                request,
                changed: method != "POST",
                result,
            }));
        });
    }
}
fn button(label: &str, action: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    Button::new(tr(label))
        .variant(ButtonVariant::Ghost)
        .on_press(action)
        .build(k)
        .h(30.0)
}
fn caption(label: impl Into<String>, k: &Kit) -> El {
    text(label.into())
        .font(k.ty.small)
        .color(k.c.text_muted)
        .wrap()
        .w_full()
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>) {
    if !s.settings_open {
        return;
    }
    let mut settings_kit = k.clone();
    settings_kit.ty.ui = rune::TextStyle::new(14.0, 400.0).lh(21.0);
    settings_kit.ty.ui_medium = rune::TextStyle::new(14.0, 600.0).lh(21.0);
    settings_kit.ty.ui_compact = settings_kit.ty.ui;
    settings_kit.ty.small = rune::TextStyle::new(12.0, 400.0).lh(18.0);
    let k = &settings_kit;
    let settings = &s.settings;
    let mut content_layers = Vec::new();
    let saving = settings.busy || s.maintenance.manual_busy();
    let compact = s.workspace.viewport[0] <= 900.0;
    let margin = if compact { 16.0 } else { 24.0 };
    let content_padding = if compact { 20.0 } else { 24.0 };
    let mut tabs = row().h(72.0).grow(1.0).min_w(0.0).scroll_x().focus_group();
    let sections = [
        Section::General,
        Section::Models,
        Section::Skills,
        Section::Agents,
        Section::Plugins,
        Section::Mcp,
        Section::Automode,
    ];
    for (index, section) in sections.into_iter().enumerate() {
        let glyph = match section {
            Section::General => &crate::icons::CHANGES,
            Section::Models => &crate::icons::MODEL,
            Section::Skills => &crate::icons::SKILL,
            Section::Agents => &crate::icons::AGENT,
            Section::Mcp => &crate::icons::PLUG,
            Section::Automode => &crate::icons::SHIELD,
            Section::Plugins => &crate::icons::PLUG,
        };
        let selected = settings.section == section;
        tabs = tabs.child(
            row()
                .h(72.0)
                .px(10.0)
                .gap(7.0)
                .center_y()
                .role("tab")
                .label(tr(section.label()))
                .checked(selected)
                .focus_selected(selected)
                .focus_ring(2.0, -5.0, k.c.text_accent)
                .focus_ring_radius(8.0)
                .focusable(true)
                .tab_index(if selected { 0 } else { -1 })
                .hit()
                .hover_fill(k.c.hover)
                .fill(if selected {
                    crate::general::surface(s, k).mix(k.c.text_accent, 0.07)
                } else {
                    crate::general::surface(s, k)
                })
                .border_sides(
                    [0.0, 0.0, if selected { 3.0 } else { 0.0 }, 0.0],
                    k.c.text_accent,
                )
                .disabled(saving)
                .on_press(move |s: &mut AppState| s.show_settings(section))
                .on_key(move |s: &mut AppState, key, tx| {
                    let target = match key.key {
                        rune::Key::Left => (index + sections.len() - 1) % sections.len(),
                        rune::Key::Right => (index + 1) % sections.len(),
                        rune::Key::Home => 0,
                        rune::Key::End => sections.len() - 1,
                        _ => return false,
                    };
                    if s.settings.busy {
                        return true;
                    }
                    s.show_settings(sections[target]);
                    tx.focus(format!("settings-tab-{}", sections[target].key()), true);
                    true
                })
                .child(rune::icon(glyph, 20.0).color(if selected {
                    k.c.text_accent
                } else {
                    k.c.text_muted
                }))
                .child(
                    text(tr(section.label()))
                        .font(rune::TextStyle::new(
                            if compact { 13.0 } else { 14.0 },
                            if selected { 600.0 } else { 400.0 },
                        ))
                        .color(if selected {
                            k.c.text_accent
                        } else {
                            k.c.text_muted
                        }),
                )
                .key(format!("settings-tab-{}", section.key())),
        );
    }
    let header = row()
        .w_full()
        .h(72.0)
        .px(if compact { 20.0 } else { 28.0 })
        .gap(if compact { 16.0 } else { 20.0 })
        .center_y()
        .fill(crate::general::surface(s, k))
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .child(
            text(tr("设置"))
                .font(rune::TextStyle::new(22.0, 650.0))
                .color(k.c.text_base),
        )
        .child(tabs)
        .child(
            row()
                .size(32.0, 32.0)
                .radius(6.0)
                .center()
                .hover_fill(k.c.hover)
                .role("button")
                .label(tr("关闭"))
                .focusable(true)
                .hit()
                .on_press(AppState::close_settings)
                .disabled(saving)
                .child(rune::icon(&crate::icons::CLOSE, 16.0).color(k.c.text_muted))
                .key("settings-close"),
        );
    let mut body = col().w_full().grow(1.0).min_h(0.0);
    if !matches!(settings.section, Section::General | Section::Plugins)
        && !settings.error.is_empty()
    {
        body = body.child(
            text(tr(settings.error.clone()))
                .font(k.ty.ui)
                .color(k.c.danger.fg)
                .wrap()
                .w_full()
                .key("settings-error"),
        );
    }
    if (settings.loading || settings.busy) && !matches!(settings.section, Section::Plugins | Section::Skills) {
        body = body.child(caption(
            tr(if settings.busy {
                "正在保存…"
            } else {
                "正在读取…"
            }),
            k,
        ));
    } else if !matches!(
        settings.section,
        Section::General | Section::Plugins | Section::Skills
    ) && !settings.notice.is_empty()
    {
        body = body.child(caption(tr(settings.notice.clone()), k));
    }
    if !matches!(
        settings.section,
        Section::General | Section::Agents | Section::Mcp | Section::Automode
    ) && settings.value["projectTrust"]["requiresTrust"] == true
        && settings.value["projectTrust"]["trusted"] != true
    {
        body = body.child(
            row()
                .w_full()
                .min_h(
                    if matches!(settings.section, Section::Plugins | Section::Skills) {
                        36.0
                    } else {
                        0.0
                    },
                )
                .px(
                    if matches!(settings.section, Section::Plugins | Section::Skills) {
                        20.0
                    } else {
                        0.0
                    },
                )
                .gap(10.0)
                .center_y()
                .child(
                    text(tr(if settings.section == Section::Plugins {
                        "trust.pluginsNotLoaded"
                    } else if settings.section == Section::Skills {
                        "trust.skillsNotLoaded"
                    } else {
                        "项目资源尚未获得信任"
                    }))
                    .font(k.ty.small)
                    .color(k.c.text_muted)
                    .grow(1.0),
                )
                .child(
                    button(&tr("信任项目"), |s| s.settings.trust_dialog = true, k)
                        .disabled(
                            settings.busy
                                || settings.loading
                                || s.phase == crate::state::Phase::Running,
                        )
                        .key("project-trust"),
                ),
        );
    }
    let content = match settings.section {
        Section::General => crate::general::view(s, k),
        Section::Models => crate::models_config::view(s, k, &mut content_layers),
        Section::Skills => crate::skills::view(s, k),
        Section::Agents => crate::agents::view(s, k, &mut content_layers),
        Section::Mcp => crate::mcp_view::view(s, k, &mut content_layers),
        Section::Automode => crate::automode_view::view(s, k, &mut content_layers),
        Section::Plugins => crate::plugins::view(s, k),
    };
    if settings.section == Section::Automode {
        body = body
            .child(content)
            .child(crate::automode_view::footer(s, k));
    } else if settings.section == Section::Mcp {
        body = body.child(content).child(crate::mcp_view::footer(s, k));
    } else if settings.section == Section::Models {
        body = body
            .child(content)
            .child(crate::models_config::footer(s, k));
    } else if settings.section == Section::Agents {
        body = body.child(content);
        if !s.agents.runtime.open {
            body = body.child(crate::agents::footer(s, k));
        }
    } else if settings.section == Section::Plugins {
        body = body.child(content).child(crate::plugins::footer(s, k));
    } else if settings.section == Section::Skills {
        body = body.child(content).child(crate::skills::footer(s, k));
    } else {
        body = body.child(
            col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .key("settings-content-scroll")
                .child(
                    col()
                        .w_full()
                        .items_center()
                        .padding(content_padding)
                        .child(content),
                ),
        );
    }
    if settings.section == Section::General {
        body = body.child(crate::general::footer(s, k));
    }
    if !matches!(
        settings.section,
        Section::General
            | Section::Models
            | Section::Plugins
            | Section::Skills
            | Section::Agents
            | Section::Mcp
            | Section::Automode
    ) {
        body = body.child(
            button(&tr("刷新"), |s| s.show_settings(s.settings.section), k)
                .disabled(saving)
                .key("settings-refresh"),
        );
    }
    let panel = col()
        .key("settings-dialog")
        .role("dialog")
        .label(tr("设置"))
        .w_full()
        .max_w(1320.0)
        .h_full()
        .max_h(900.0)
        .min_h(0.0)
        .radius(12.0)
        .clip_rounded(12.0)
        .fill(k.c.layer_01)
        .child(header)
        .child(body);
    let panel = k.elevate(panel, &k.elevation.overlay);
    let panel = if saving {
        panel.modal_trap()
    } else {
        panel
            .modal(true, AppState::dismiss_settings)
            .modal_click_outside(true)
    };
    layers.push(
        col()
            .key("settings-scrim")
            .absolute(0.0, 0.0)
            .w_full()
            .h_full()
            .backdrop_blur(if crate::general::surface(s, k) == rune::Color::WHITE {
                8.0
            } else {
                0.0
            })
            .fill(rune::color::hex("#1c2f4e").unwrap().alpha(0.25))
            .a11y_hidden(),
    );
    layers.push(
        col()
            .key("settings-layer")
            .absolute(0.0, 0.0)
            .w_full()
            .h_full()
            .padding(margin)
            .center()
            .child(panel),
    );
    crate::general::discard(s, k, layers);
    crate::automode_view::overlays(s, k, layers);
    crate::plugins::confirmation(s, k, layers);
    layers.extend(content_layers);
    crate::agents::overlays(s, k, layers);
    crate::auth_models::overlays(s, k, layers);
    if settings.trust_dialog {
        let mut confirmation = col()
            .w_full()
            .padding(16.0)
            .gap(14.0)
            .child(caption(
                "项目资源可以运行本地代码。请仅信任你了解其内容的项目。",
                k,
            ))
            .child(
                text(s.cwd.text.clone())
                    .font(k.ty.mono)
                    .color(k.c.text_base)
                    .wrap()
                    .w_full(),
            );
        if !settings.error.is_empty() {
            confirmation = confirmation.child(
                text(tr(settings.error.clone()))
                    .font(k.ty.small)
                    .color(k.c.danger.fg)
                    .wrap()
                    .w_full(),
            );
        }
        confirmation = confirmation.child(
            row()
                .gap(10.0)
                .child(
                    button(&tr("取消"), |s| s.settings.trust_dialog = false, k)
                        .disabled(saving)
                        .key("cancel-trust"),
                )
                .child(
                    Button::new(tr(if settings.busy {
                        "正在确认…"
                    } else {
                        "信任项目"
                    }))
                    .variant(ButtonVariant::Submit)
                    .disabled(saving)
                    .on_press(|s: &mut AppState| {
                        s.settings_mutation(
                            "POST",
                            "/api/project-trust".into(),
                            json!({"cwd":s.cwd.text}),
                        )
                    })
                    .build(k)
                    .key("confirm-trust"),
                ),
        );
        Dialog::new("project-trust", tr("信任此项目？"))
            .open(true)
            .width(500.0)
            .fit()
            .close_disabled(settings.busy)
            .click_outside(false)
            .close_label(tr("取消"))
            .on_close(|s: &mut AppState| s.settings.trust_dialog = false)
            .child(confirmation)
            .build(k, layers);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stale_resource_responses_cannot_replace_current_section() {
        let mut settings = Settings::default();
        settings.request = 4;
        settings.busy = true;
        settings.accept(SettingsEvent {
            request: 3,
            changed: true,
            result: Ok(json!({"stale":true})),
        });
        assert!(settings.value.is_null());
        assert!(settings.busy);
        settings.accept(SettingsEvent {
            request: 4,
            changed: true,
            result: Ok(json!({"skills":[]})),
        });
        assert!(!settings.busy);
        assert_eq!(settings.notice, "已保存");
    }
    #[test]
    fn urls_scope_resources_without_creating_a_session() {
        let url = Section::Mcp.url("C:/中文 项目", "session-1");
        assert!(url.contains("sessionId=session-1"));
        assert!(url.contains("%E4%B8%AD"));
        assert!(!Section::Mcp.url("project", "").contains("sessionId"));
    }
}
