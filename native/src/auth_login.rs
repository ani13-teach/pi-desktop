use crate::{
    bridge::{decode, encode_path},
    events::EventDecoder,
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, TextEdit, Tx, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit, TextInput};
use serde_json::{Value, json};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

#[derive(Default)]
pub struct Login {
    pub epoch: u64,
    pub provider: String,
    pub phase: String,
    pub data: Value,
    pub input: TextEdit,
    pub error: String,
    pub pending: bool,
    stream: String,
    cancel: Option<Arc<AtomicBool>>,
    url: Option<String>,
    focus: bool,
}
pub enum LoginEvent {
    Data(u64, Value),
    Submit(u64, String, Result<Value, String>),
    Refresh(u64, Result<Value, String>, Result<Value, String>),
}
fn string<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or("")
}
impl Login {
    fn active(&self) -> bool {
        [
            "connecting",
            "progress",
            "auth",
            "prompt_request",
            "select_request",
            "device_code",
        ]
        .contains(&self.phase.as_str())
    }
    fn stop(&mut self) -> Option<String> {
        self.epoch = self.epoch.wrapping_add(1);
        self.url = None;
        self.focus = false;
        self.pending = false;
        self.input = TextEdit::default();
        self.data = Value::Null;
        self.error.clear();
        self.phase.clear();
        self.cancel.take().map(|cancel| {
            cancel.store(true, Ordering::Release);
            std::mem::take(&mut self.stream)
        })
    }
}
impl AppState {
    pub fn cancel_login(&mut self) {
        if let Some(stream) = self.login.stop() {
            self.worker(move |client, _| client.cancel_stream(&stream));
        }
    }
    pub fn start_login(&mut self) {
        if self.settings.busy || !self.models_config.ready {
            return;
        }
        let provider = string(&self.models_config.selection, "providerId").to_owned();
        if provider.is_empty() || self.models_config.selection["type"] != "oauth" {
            return;
        }
        self.cancel_login();
        let epoch = self.login.epoch;
        self.login.phase = "connecting".into();
        self.login.provider = provider.clone();
        let stream = format!("native-auth-{}-{epoch}", std::process::id());
        self.login.stream = stream.clone();
        let cancelled = Arc::new(AtomicBool::new(false));
        self.login.cancel = Some(cancelled.clone());
        self.worker(move|client,emitter|{let mut terminal=false;let result=(||->Result<(),String>{let response=client.call("http.request",json!({"url":format!("/api/auth/login/{}",encode_path(&provider)),"method":"GET","streamId":stream}))?;if cancelled.load(Ordering::Acquire){return Ok(());}if response["status"].as_u64().unwrap_or(500)>=400{return Err("Connection lost".into());}if response["streamed"]!=true{return Err("Connection lost".into());}let mut decoder=EventDecoder::default();while !cancelled.load(Ordering::Acquire){let part=client.call("http.pull",json!({"streamId":stream}))?;if part["done"]==true{decoder.finish()?;break;}for data in decoder.push(&decode(&part["chunkBase64"])?)?{terminal|=["success","error","cancelled"].contains(&string(&data,"type"));emitter.send(Event::AuthLogin(LoginEvent::Data(epoch,data)));}if terminal{break;}}if !terminal&&!cancelled.load(Ordering::Acquire){return Err("Connection lost".into());}Ok(())})();client.cancel_stream(&stream);if !cancelled.load(Ordering::Acquire){if let Err(error)=result{emitter.send(Event::AuthLogin(LoginEvent::Data(epoch,json!({"type":"error","message":error}))));}}});
    }
    pub fn submit_login(&mut self, value: Option<String>) {
        if self.login.pending || self.settings.busy || !self.login.active() {
            return;
        }
        let token = string(&self.login.data, "token").to_owned();
        let code = value.unwrap_or_else(|| self.login.input.text.trim().to_owned());
        if token.is_empty() || code.is_empty() {
            return;
        }
        let epoch = self.login.epoch;
        let provider = self.login.provider.clone();
        self.login.pending = true;
        self.login.error.clear();
        self.worker(move |client, emitter| {
            emitter.send(Event::AuthLogin(LoginEvent::Submit(
                epoch,
                token.clone(),
                client.http(
                    &format!("/api/auth/login/{}", encode_path(&provider)),
                    Some(json!({"token":token,"code":code})),
                ),
            )))
        });
    }
    pub fn login_event(&mut self, event: LoginEvent) {
        match event {
            LoginEvent::Submit(epoch, token, result)
                if epoch == self.login.epoch && string(&self.login.data, "token") == token =>
            {
                self.login.pending = false;
                match result {
                    Ok(_) => {
                        self.login.input.replace_text("");
                        if ["auth", "prompt_request", "select_request"]
                            .contains(&self.login.phase.as_str())
                        {
                            self.login.phase = "progress".into();
                            self.login.data = json!({"message":"message.verifying"});
                        }
                    }
                    Err(error) => {
                        self.login.error = error;
                    }
                }
            }
            LoginEvent::Data(epoch, data)
                if epoch == self.login.epoch
                    && self.settings_open
                    && self.models_config.selection["type"] == "oauth"
                    && self.models_config.selection["providerId"] == self.login.provider =>
            {
                let kind = string(&data, "type");
                self.login.phase = kind.into();
                self.login.pending = false;
                self.login.error.clear();
                if kind == "auth" || kind == "device_code" {
                    let url = string(
                        &data,
                        if kind == "auth" {
                            "url"
                        } else {
                            "verificationUri"
                        },
                    );
                    if url.starts_with("https://") || url.starts_with("http://") {
                        self.login.url = Some(url.into());
                    }
                }
                if kind == "prompt_request" || kind == "auth" {
                    self.login.input.replace_text("");
                    self.login.focus = true;
                }
                if kind == "success" {
                    self.login.input.replace_text("");
                    self.login.cancel.take();
                    self.login.stream.clear();
                    self.worker(move |client, emitter| {
                        emitter.send(Event::AuthLogin(LoginEvent::Refresh(
                            epoch,
                            client.http("/api/auth/providers", None),
                            client.http("/api/models-config/auth-models", None),
                        )))
                    });
                } else if kind == "cancelled" {
                    self.cancel_login();
                }
                self.login.data = data;
            }
            LoginEvent::Refresh(epoch, providers, catalog) if epoch == self.login.epoch => {
                if let Ok(value) = providers {
                    self.models_config.providers = value;
                }
                match catalog {
                    Ok(value) => {
                        self.models_config.catalog = value;
                        self.models_config.catalog_error.clear();
                        self.ensure_auth_contexts();
                    }
                    Err(error) => self.models_config.catalog_error = error,
                }
                self.reload_models();
            }
            _ => {}
        }
    }
    pub fn login_tick(&mut self, tx: &mut Tx) {
        if let Some(url) = self.login.url.take() {
            if let Err(error) = tx.open_url(&url) {
                self.login.error = error.to_string();
            }
        }
        if self.login.focus {
            tx.focus("oauth-input", false);
            self.login.focus = false;
        }
    }
}
fn label(value: impl Into<String>, k: &Kit) -> El {
    text(value).font(k.ty.ui).color(k.c.text_base).wrap()
}
fn button(key: &str, action: impl Fn(&mut AppState) + Send + Sync + 'static, k: &Kit) -> El {
    let title = tr(key);
    let shown = title.clone();
    Button::new(title)
        .label_with(move |_, ink| {
            text(shown)
                .font(rune::TextStyle::new(14.0, 400.0))
                .color(ink)
        })
        .variant(ButtonVariant::Outline)
        .on_press(action)
        .build(k)
        .h(36.0)
        .px(12.0)
}
pub fn controls(s: &AppState, k: &Kit, connected: bool) -> El {
    let active = s.login.active();
    row()
        .gap(12.0)
        .center_y()
        .child(
            label(
                tr(if connected {
                    "i18n.connected"
                } else {
                    "i18n.notConnected"
                }),
                k,
            )
            .color(k.c.text_muted),
        )
        .child(if active {
            button("i18n.cancel", AppState::cancel_login, k).key("oauth-cancel")
        } else {
            button(
                if connected {
                    "i18n.relogin"
                } else {
                    "i18n.login"
                },
                AppState::start_login,
                k,
            )
            .key("oauth-login")
        })
        .child(if connected && !active {
            button("i18n.disconnect", |s| s.auth_models_action("logout"), k)
                .border(1.0, k.c.danger.fg.alpha(0.3))
                .key("oauth-disconnect")
        } else {
            row()
        })
        .disabled(s.settings.busy)
}
pub fn view(s: &AppState, k: &Kit, connected: bool, provider_name: &str) -> El {
    let state = &s.login;
    let mut body = col().w_full().gap(12.0);
    if state.phase.is_empty() && !connected {
        body = body.child(
            label(
                tr("message.connectAccount").replace("{provider}", provider_name),
                k,
            )
            .color(k.c.text_muted),
        );
    }
    match state.phase.as_str() {
        "connecting" => body = body.child(label(tr("i18n.openingBrowser"), k)),
        "auth" | "prompt_request" => {
            body = body.child(label(
                if state.phase == "auth" {
                    tr("message.browserSignIn")
                } else {
                    string(&state.data, "message").into()
                },
                k,
            ));
            if state.phase == "auth" {
                let url = string(&state.data, "url").to_owned();
                body = body.child(
                    Button::new(tr("message.openLogin"))
                        .variant(ButtonVariant::Ghost)
                        .on_press_tx(move |_: &mut AppState, tx| {
                            let _ = tx.open_url(&url);
                        })
                        .build(k),
                );
            }
            body = body.child(
                row()
                    .w_full()
                    .gap(12.0)
                    .center_y()
                    .child(
                        TextInput::new(&state.input)
                            .width(None)
                            .height(40.0)
                            .plain()
                            .label(tr("message.enterValue"))
                            .placeholder(if state.phase == "auth" {
                                "http://localhost:1455/auth/callback?code=…"
                            } else {
                                state.data["placeholder"].as_str().unwrap_or("")
                            })
                            .on_edit(|s: &mut AppState| &mut s.login.input)
                            .on_submit(|s: &mut AppState, _| s.submit_login(None))
                            .build(k)
                            .grow(1.0)
                            .min_w(0.0)
                            .radius(8.0)
                            .border(1.0, k.c.border_weak)
                            .disabled(state.pending)
                            .key("oauth-input"),
                    )
                    .child(
                        button("i18n.submit", |s| s.submit_login(None), k)
                            .disabled(state.pending || state.input.text.trim().is_empty())
                            .key("oauth-submit"),
                    ),
            );
        }
        "select_request" => {
            body = body.child(label(string(&state.data, "message"), k));
            for (index, option) in state.data["options"]
                .as_array()
                .into_iter()
                .flatten()
                .enumerate()
            {
                let value = string(option, "id").to_owned();
                body = body.child(
                    button(
                        string(option, "label"),
                        move |s| s.submit_login(Some(value.clone())),
                        k,
                    )
                    .disabled(state.pending)
                    .key(format!("oauth-option-{index}")),
                );
            }
        }
        "device_code" => {
            let url = string(&state.data, "verificationUri").to_owned();
            body = body
                .child(label(tr("message.verificationCode"), k))
                .child(
                    label(string(&state.data, "userCode"), k)
                        .font(k.ty.mono)
                        .padding(10.0)
                        .border(1.0, k.c.border_weak)
                        .radius(8.0)
                        .selectable(true),
                )
                .child(
                    Button::new(url.clone())
                        .variant(ButtonVariant::Ghost)
                        .on_press_tx(move |_: &mut AppState, tx| {
                            let _ = tx.open_url(&url);
                        })
                        .build(k),
                );
            if let Some(seconds) = state.data["expiresInSeconds"].as_u64() {
                body = body.child(label(
                    tr("message.expiresMinutes")
                        .replace("{minutes}", &seconds.div_ceil(60).to_string()),
                    k,
                ));
            }
        }
        "progress" => body = body.child(label(tr(string(&state.data, "message")), k)),
        "success" => {
            body = body.child(label(tr("i18n.connectedSuccessfully"), k).color(k.c.success.fg))
        }
        "error" => {
            body = body.child(label(tr(string(&state.data, "message")), k).color(k.c.danger.fg))
        }
        _ => {}
    }
    if !state.error.is_empty() {
        body = body.child(label(&state.error, k).color(k.c.danger.fg));
    }
    body.disabled(s.settings.busy)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_and_device_events_open_once_and_cancel_discards_old_urls() {
        fn login_view(s:&AppState,_:&mut rune::Cx<AppState>)->El {view(s,&Kit::neutral(false),false,"Fixture")}
        let mut state=AppState::new();state.settings_open=true;state.settings.section=crate::settings::Section::Models;state.models_config.selection=json!({"type":"oauth","providerId":"fixture"});state.login.provider="fixture".into();state.login.epoch=12;
        let mut rt=rune::Runtime::new(state,login_view,(700.0,500.0),rune::Env::new(false,1.0));
        rt.update(|s,tx|{s.login_event(LoginEvent::Data(12,json!({"type":"device_code","userCode":"ABCD-EFGH","verificationUri":"https://login.example.test/device","expiresInSeconds":121,"intervalSeconds":5})));s.login_tick(tx);});rt.frame(0.0);
        assert_eq!(rt.state.login.phase,"device_code");assert_eq!(rt.state.login.data["userCode"],"ABCD-EFGH");assert_eq!(rt.take_url_requests(),["https://login.example.test/device"]);
        rt.update(|s,tx|s.login_tick(tx));rt.frame(0.0);assert!(rt.take_url_requests().is_empty());
        rt.update(|s,tx|{s.login_event(LoginEvent::Data(12,json!({"type":"auth","url":"https://login.example.test/oauth","token":"fixture-1"})));s.login_tick(tx);});rt.frame(0.0);assert_eq!(rt.take_url_requests(),["https://login.example.test/oauth"]);
        rt.update(|s,tx|{s.login_event(LoginEvent::Data(12,json!({"type":"device_code","verificationUri":"javascript:bad()"})));s.login_tick(tx);});rt.frame(0.0);assert!(rt.take_url_requests().is_empty());
        rt.update(|s,tx|{s.cancel_login();s.login_event(LoginEvent::Data(12,json!({"type":"auth","url":"https://login.example.test/stale"})));s.login_tick(tx);});rt.frame(0.0);assert!(rt.take_url_requests().is_empty());assert!(rt.state.login.phase.is_empty());
    }
    #[test]
    fn old_code_acknowledgements_and_cancelled_streams_do_not_replace_new_prompts() {
        let mut state = AppState::new();
        state.settings_open = true;
        state.settings.section = crate::settings::Section::Models;
        state.models_config.selection = json!({"type":"oauth","providerId":"fixture"});
        state.login.provider = "fixture".into();
        state.login.epoch = 12;
        state.login_event(LoginEvent::Data(
            12,
            json!({"type":"prompt_request","token":"second","message":"New prompt"}),
        ));
        state.login.input.replace_text("second input");
        state.login_event(LoginEvent::Submit(
            12,
            "first".into(),
            Ok(json!({"ok":true})),
        ));
        assert_eq!(state.login.phase, "prompt_request");
        assert_eq!(state.login.input.text, "second input");
        state.cancel_login();
        state.login_event(LoginEvent::Data(
            12,
            json!({"type":"auth","url":"https://example.test","token":"old"}),
        ));
        assert!(state.login.url.is_none() && state.login.data.is_null());
    }
    #[test]
    fn cancellation_invalidates_tokens_and_pending_browser_work() {
        let mut state = Login::default();
        state.phase = "prompt_request".into();
        state.input = TextEdit::new("private input");
        state.data = json!({"token":"private-token"});
        state.stream = "auth-fixture".into();
        state.url = Some("https://example.test".into());
        let flag = Arc::new(AtomicBool::new(false));
        state.cancel = Some(flag.clone());
        assert!(state.active());
        let epoch = state.epoch;
        assert_eq!(state.stop().as_deref(), Some("auth-fixture"));
        assert!(flag.load(Ordering::Acquire));
        assert_ne!(state.epoch, epoch);
        assert!(
            state.data.is_null()
                && state.input.text.is_empty()
                && state.url.is_none()
                && !state.active()
        );
    }
}
