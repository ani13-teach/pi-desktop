use crate::i18n::t as tr;
use crate::{
    bridge::{decode, encode_path},
    icons,
    state::{AppState, Event},
};
use rune::{El, col, row, text};
use rune_kit::{Button, ButtonVariant, Kit};
use serde_json::{Value, json};
use std::path::PathBuf;

#[derive(Default, PartialEq)]
pub enum Phase {
    #[default]
    Idle,
    Checking,
    Uploading,
}
#[derive(Default)]
pub struct Uploads {
    pub phase: Phase,
    paths: Vec<PathBuf>,
    cwd: String,
    request: u64,
    conflicts: Option<Value>,
    summary: Option<Value>,
    error: String,
}
impl Uploads {
    pub fn busy(&self) -> bool {
        self.phase != Phase::Idle
    }
}
pub enum UploadEvent {
    Checked(u64, Result<Value, String>),
    Finished(u64, Result<(u64, Value), String>),
}
impl AppState {
    pub fn pick_uploads(&mut self, tx: &mut rune::Tx) {
        if self.uploads.busy() {
            return;
        }
        self.uploads.cwd = self.cwd.text.clone();
        tx.open_files(
            rune::FileDialogOptions {
                title: crate::i18n::translate(&self.preferences.locale, "上传文件"),
                directory: Some(PathBuf::from(&self.cwd.text)),
                ..Default::default()
            },
            |s: &mut AppState, answer, _| match answer {
                Ok(Some(paths)) => s.prepare_uploads(paths),
                Err(e) => s.uploads.error = e.to_string(),
                _ => {}
            },
        );
    }
    pub fn prepare_uploads(&mut self, paths: Vec<PathBuf>) {
        if self.uploads.busy() || paths.is_empty() {
            return;
        }
        let names = paths
            .iter()
            .filter_map(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .collect::<Vec<_>>();
        if names.len() != paths.len() {
            self.uploads.error = "请选择文件".into();
            return;
        }
        let request = self.uploads.request + 1;
        self.uploads = Uploads {
            paths,
            cwd: self.cwd.text.clone(),
            request,
            phase: Phase::Checking,
            ..Default::default()
        };
        let url = format!(
            "/api/files/{}?type=upload-check",
            encode_path(&self.uploads.cwd)
        );
        if self.client.is_none() {
            self.uploads.phase = Phase::Idle;
            self.uploads.error = "后台尚未连接".into();
            return;
        }
        self.worker(move |c, e| {
            e.send(Event::Upload(UploadEvent::Checked(
                request,
                c.http(&url, Some(json!({"fileNames":names}))),
            )))
        });
    }
    pub fn perform_upload(&mut self, strategy: &str) {
        if self.uploads.busy() || self.uploads.paths.is_empty() {
            return;
        }
        if self.client.is_none() {
            self.uploads.error = "后台尚未连接".into();
            return;
        }
        self.uploads.conflicts = None;
        self.uploads.error.clear();
        self.uploads.phase = Phase::Uploading;
        let request = self.uploads.request;
        let body = json!({"cwd":self.uploads.cwd,"paths":self.uploads.paths,"conflict":strategy});
        self.worker(move |c, e| {
            let result = c.call("native.upload", body).and_then(|v| {
                let bytes = decode(&v["bodyBase64"])?;
                let body =
                    serde_json::from_slice(&bytes).map_err(|e| format!("上传响应格式错误：{e}"))?;
                Ok((v["status"].as_u64().unwrap_or(500), body))
            });
            e.send(Event::Upload(UploadEvent::Finished(request, result)));
        });
    }
    pub fn upload_event(&mut self, event: UploadEvent) {
        match event {
            UploadEvent::Checked(request, result) if request == self.uploads.request => {
                self.uploads.phase = Phase::Idle;
                match result {
                    Ok(value) if value["conflicts"].as_array().is_some_and(|v| !v.is_empty()) => {
                        self.uploads.conflicts = Some(value)
                    }
                    Ok(_) => self.perform_upload("error"),
                    Err(error) => self.uploads.error = error,
                }
            }
            UploadEvent::Finished(request, result) if request == self.uploads.request => {
                self.uploads.phase = Phase::Idle;
                match result {
                    Ok((409, value))
                        if value["conflicts"].as_array().is_some_and(|v| !v.is_empty()) =>
                    {
                        self.uploads.conflicts = Some(value)
                    }
                    Ok((status, value)) if status < 300 => {
                        let any = value["uploaded"].as_array().is_some_and(|v| !v.is_empty());
                        self.uploads.summary = Some(value);
                        self.uploads.paths.clear();
                        if any && self.cwd.text == self.uploads.cwd {
                            self.refresh_browser();
                        }
                    }
                    Ok((_, value)) => {
                        self.uploads.error = value["error"].as_str().unwrap_or("上传失败").into()
                    }
                    Err(error) => self.uploads.error = error,
                }
            }
            _ => {}
        }
    }
    pub fn mention_uploaded(&mut self, tx: &mut rune::Tx) {
        let names = self
            .uploads
            .summary
            .as_ref()
            .and_then(|s| s["uploaded"].as_array())
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str())
            .map(str::to_owned)
            .collect::<Vec<_>>();
        for name in names {
            let path = PathBuf::from(&self.uploads.cwd)
                .join(name)
                .to_string_lossy()
                .into_owned();
            self.mention_path(path, false, tx);
        }
    }
}
fn action(label: &str, key: &str, f: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    Button::new(tr(label))
        .variant(ButtonVariant::Ghost)
        .on_press(f)
        .build(k)
        .h(22.0)
        .key(key)
}
pub fn feedback(s: &AppState, k: &Kit) -> El {
    let u = &s.uploads;
    if u.cwd != s.cwd.text
        || (!u.busy() && u.conflicts.is_none() && u.summary.is_none() && u.error.is_empty())
    {
        return col();
    }
    let mut body = col()
        .w_full()
        .padding(8.0)
        .gap(5.0)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
        .key("upload-feedback");
    if u.busy() {
        return body.child(
            text(tr(if u.phase == Phase::Checking {
                "正在检查文件…"
            } else {
                "正在上传…"
            }))
            .font(k.ty.small)
            .color(k.c.text_muted)
            .key("upload-progress"),
        );
    }
    if let Some(conflict) = &u.conflicts {
        let names = conflict["conflicts"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str())
            .collect::<Vec<_>>()
            .join("，");
        body = body.child(
            text(tr(format!("以下文件已存在：{names}")))
                .font(k.ty.small)
                .color(k.c.text_base)
                .wrap()
                .w_full(),
        );
        let blocked = conflict["nonReplaceable"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str())
            .collect::<Vec<_>>()
            .join("，");
        if !blocked.is_empty() {
            body = body.child(
                text(tr(format!("无法替换目录或符号链接：{blocked}")))
                    .font(k.ty.small)
                    .color(k.c.danger.fg)
                    .wrap()
                    .w_full(),
            );
        }
        return body.child(
            row()
                .w_full()
                .gap(5.0)
                .child(action(
                    "替换",
                    "upload-replace",
                    |s| s.perform_upload("overwrite"),
                    k,
                ))
                .child(action(
                    "跳过已有文件",
                    "upload-skip",
                    |s| s.perform_upload("skip"),
                    k,
                ))
                .child(action(
                    "取消",
                    "upload-cancel",
                    |s| {
                        s.uploads.conflicts = None;
                        s.uploads.paths.clear();
                    },
                    k,
                )),
        );
    }
    if !u.error.is_empty() {
        body = body.child(
            row()
                .w_full()
                .gap(4.0)
                .child(
                    text(tr(u.error.clone()))
                        .font(k.ty.small)
                        .color(k.c.danger.fg)
                        .wrap()
                        .grow(1.0),
                )
                .child(action(
                    "×",
                    "upload-dismiss-error",
                    |s| s.uploads.error.clear(),
                    k,
                )),
        );
    }
    if let Some(value) = &u.summary {
        let count = |name: &str| value[name].as_array().map_or(0, Vec::len);
        body = body.child(
            row()
                .w_full()
                .center_y()
                .gap(5.0)
                .child(
                    text(tr(format!(
                        "已上传 {} · 跳过 {} · 失败 {}",
                        count("uploaded"),
                        count("skipped"),
                        count("errors")
                    )))
                    .font(k.ty.small)
                    .color(k.c.text_muted)
                    .grow(1.0)
                    .min_w(0.0)
                    .wrap(),
                )
                .child(action(
                    "×",
                    "upload-dismiss",
                    |s| s.uploads.summary = None,
                    k,
                )),
        );
        if count("uploaded") > 0 {
            body = body.child(
                Button::new(tr("添加上传文件到聊天"))
                    .icon(&icons::MENTION)
                    .variant(ButtonVariant::Ghost)
                    .on_press_tx(AppState::mention_uploaded)
                    .build(k)
                    .h(24.0)
                    .key("mention-uploaded"),
            );
        }
        for error in value["errors"].as_array().into_iter().flatten() {
            body = body.child(
                text(format!(
                    "{}：{}",
                    error["name"].as_str().unwrap_or(""),
                    error["error"].as_str().unwrap_or("上传失败")
                ))
                .font(k.ty.small)
                .color(k.c.danger.fg)
                .wrap()
                .w_full(),
            );
        }
    }
    body
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conflict_confirmation_is_explicit_and_old_upload_results_are_ignored() {
        let mut s = AppState::new();
        s.uploads.request = 3;
        s.uploads.cwd = s.cwd.text.clone();
        s.uploads.paths = vec!["fixture.txt".into()];
        s.uploads.phase = Phase::Checking;
        s.upload_event(UploadEvent::Checked(2, Ok(json!({"conflicts":[]}))));
        assert!(s.uploads.busy());
        s.upload_event(UploadEvent::Checked(
            3,
            Ok(json!({"conflicts":["fixture.txt"],"nonReplaceable":[]})),
        ));
        assert!(!s.uploads.busy());
        assert!(s.uploads.conflicts.is_some());
        s.upload_event(UploadEvent::Finished(
            2,
            Ok((200, json!({"uploaded":["wrong.txt"]}))),
        ));
        assert!(s.uploads.summary.is_none());
        s.upload_event(UploadEvent::Finished(
            3,
            Ok((
                207,
                json!({"uploaded":["fixture.txt"],"errors":[{"name":"bad","error":"denied"}]}),
            )),
        ));
        assert!(s.uploads.summary.is_some());
        assert!(s.uploads.paths.is_empty());
    }
}
