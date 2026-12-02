use crate::{
    bridge::{Client, decode, encode_path},
    files::{FileTab, Mode},
    state::{AppState, Event},
};
use rune::{El, Tx, col, text};
use rune_kit::{Button, ButtonVariant, Kit};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};

const PREVIEW_CSP:&str="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

pub fn media(path: &str) -> bool {
    matches!(
        path.rsplit('.')
            .next()
            .unwrap_or("")
            .to_ascii_lowercase()
            .as_str(),
        "pdf"
            | "docx"
            | "png"
            | "jpg"
            | "jpeg"
            | "gif"
            | "webp"
            | "bmp"
            | "ico"
            | "avif"
            | "svg"
            | "mp3"
            | "wav"
            | "ogg"
            | "flac"
            | "m4a"
            | "aac"
            | "mp4"
            | "webm"
            | "mov"
            | "ogv"
    )
}
pub fn wanted(s: &AppState) -> bool {
    s.files.active().is_some_and(|tab| {
        tab.location.is_none()&&(media(&tab.path)
            || (s.files.mode() == Mode::Preview
                && s.files.language == "html"
                && s.files.has_preview()))
    })
}
#[derive(Default)]
pub struct Preview {
    pub window: Option<rune::WindowHandle>,
    pub bounds: [f32; 4],
    applied_bounds: [f32; 4],
    pub error: String,
    pub ready: bool,
    identity: String,
    generation: u64,
    pending: VecDeque<Value>,
    probe_path: Option<std::path::PathBuf>,
    probe_at: Option<std::time::Instant>,
    stop: Option<Arc<AtomicBool>>,
    #[cfg(windows)]
    view: Option<wry::WebView>,
}
impl Preview {
    pub fn close(&mut self) {
        if let Some(stop) = self.stop.take() {
            stop.store(true, Ordering::Relaxed);
        }
        #[cfg(windows)]
        {
            self.view = None;
        }
        self.identity.clear();
        self.applied_bounds = [0.0; 4];
        self.pending.clear();
        self.ready = false;
        self.error.clear();
        self.generation += 1;
    }
    pub fn refresh(&self) {
        #[cfg(windows)]
        if let Some(view) = &self.view {
            let _ = view.evaluate_script("window.dispatchEvent(new Event('native-file-changed'))");
        }
    }
    pub fn connection(&self, connected: bool) {
        #[cfg(windows)]
        if let Some(view) = &self.view {
            let _ = view.evaluate_script(&format!(
                "window.dispatchEvent(new CustomEvent('native-file-watch',{{detail:{connected}}}))"
            ));
        }
    }
    pub fn event(&mut self, generation: u64, value: Value) {
        if generation == self.generation && self.pending.len() < 64 {
            self.pending.push_back(value);
        }
    }
}
pub fn panel(s: &AppState, k: &Kit) -> El {
    let mut body = col()
        .grow(1.0)
        .w_full()
        .min_h(0.0)
        .key("document-preview")
        .on_drawn_layout(|s: &mut AppState, rect| s.preview.bounds = rect);
    if !s.preview.error.is_empty() {
        body = body
            .padding(16.0)
            .gap(8.0)
            .child(
                text(s.preview.error.clone())
                    .font(k.ty.ui)
                    .color(k.c.danger.fg)
                    .wrap()
                    .w_full(),
            )
            .child(
                Button::new("重试")
                    .variant(ButtonVariant::Ghost)
                    .on_press(|s: &mut AppState| s.preview.close())
                    .build(k)
                    .key("retry-document-preview"),
            );
    } else if !s.preview.ready {
        body = body
            .center()
            .child(text("正在加载预览…").font(k.ty.ui).color(k.c.text_muted));
    } else {
        body = body.child(col().key("document-preview-ready"));
    }
    body
}
impl AppState {
    pub fn preview_tick(&mut self, tx: &mut Tx) -> bool {
        let visible = self.workspace.open
            && !self.settings_open
            && !self.projects.picker.open
            && !self.trust.open
            && self.quote.selection.is_none()
            && self.dialog.is_none()
            && self.images.viewer.is_none()
            && wanted(self);
        if !visible {
            if !self.preview.identity.is_empty() {
                self.preview.close();
                return true;
            }
            return false;
        }
        let mut changed = false;
        while let Some(value) = self.preview.pending.pop_front() {
            match value["type"].as_str().unwrap_or("") {
                "ready" => {
                    self.preview.ready = true;
                    self.preview.connection(self.files.watching);
                    changed = true;
                }
                "error" => {
                    self.preview.error = value["detail"]
                        .as_str()
                        .unwrap_or("预览加载失败")
                        .chars()
                        .take(1024)
                        .collect();
                    #[cfg(windows)]
                    {
                        self.preview.view = None;
                    }
                    if let Some(stop) = &self.preview.stop {
                        stop.store(true, Ordering::Relaxed);
                    }
                    changed = true;
                }
                "download" => self.download_file(tx),
                "mention" => {
                    #[cfg(windows)]
                    if let Some(view) = &self.preview.view {
                        let _ = view.focus_parent();
                    }
                    if let (Some(start), Some(end)) =
                        (value["detail"][0].as_u64(), value["detail"][1].as_u64())
                    {
                        if start > 0 && end >= start {
                            self.files.selected_lines = Some((start as usize, end as usize));
                        }
                    }
                    self.mention_file(tx);
                    tx.focus("composer", true);
                }
                "open" => {
                    if let Some(path) = value["detail"].as_str().filter(|p| p.len() < 32768) {
                        let session = self.files.active().map(|t| t.session.clone());
                        self.open_file_path(path.to_owned(), session, None);
                        changed = true;
                    }
                }
                "state" => {
                    if let Some(tab) = self.files.active_mut() {
                        let state = &value["detail"];
                        if let (Some(top), Some(left)) =
                            (state["scrollTop"].as_f64(), state["scrollLeft"].as_f64())
                        {
                            if top.is_finite() && left.is_finite() && top >= 0.0 && left >= 0.0 {
                                tab.scroll.set([left as f32, top as f32]);
                            }
                        }
                        if let Some(wrap) = state["wrapLines"].as_bool() {
                            tab.wrap = wrap;
                        }
                        match state["displayMode"].as_str() {
                            Some("source") => {
                                tab.mode = Some(Mode::Source);
                                changed = true;
                            }
                            Some("diff") => {
                                tab.mode = Some(Mode::Diff);
                                changed = true;
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            }
        }
        if !wanted(self) {
            self.preview.close();
            return true;
        }
        #[cfg(windows)]
        {
            let Some(tab) = self.files.active() else {
                return changed;
            };
            let identity = format!(
                "{}\n{}\n{}\n{}\n{}",
                tab.path, tab.session, tab.cwd, self.theme, self.preferences.locale
            );
            if identity != self.preview.identity {
                self.preview.close();
                if self.preview.bounds[2] <= 0.0 || self.preview.bounds[3] <= 0.0 {
                    return changed;
                }
                let (Some(window), Some(client), Some(emitter)) = (
                    self.preview.window.clone(),
                    self.client.clone(),
                    self.emitter.clone(),
                ) else {
                    return changed;
                };
                self.preview.identity = identity;
                if std::env::args().any(|arg| arg == "--window-script") {
                    self.preview.probe_path =
                        std::env::var_os("PI_NATIVE_PREVIEW_PROBE").map(std::path::PathBuf::from);
                }
                let tab = self.files.active().unwrap();
                let url = format!(
                    "{}&watching={}",
                    page_url(tab, &self.theme, &self.preferences.locale),
                    self.files.watching
                );
                let root = crate::bridge::runtime_paths().map(|(_, backend)| {
                    backend.parent().unwrap().parent().unwrap().join("renderer")
                });
                let stop = Arc::new(AtomicBool::new(false));
                self.preview.stop = Some(stop.clone());
                let generation = self.preview.generation;
                let path = tab.path.clone();
                let session = tab.session.clone();
                let cwd = tab.cwd.clone();
                let sequence = Arc::new(AtomicU64::new(0));
                let result = root.and_then(|root| {
                    if !root.join("native-preview.html").is_file() {
                        return Err("预览资源不存在，请重新打包".into());
                    }
                    let builder = wry::WebViewBuilder::new()
                        .with_incognito(true)
                        .with_devtools(false)
                        .with_focused(false)
                        .with_bounds(bounds(self.preview.bounds))
                        .with_url(url.clone())
                        .with_navigation_handler(move |target| {
                            target.starts_with("http://pi-preview.localhost/native-preview.html")
                        })
                        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
                        .with_asynchronous_custom_protocol(
                            "pi-preview".into(),
                            move |_, request, responder| {
                                let client = client.clone();
                                let root = root.clone();
                                let path = path.clone();
                                let session = session.clone();
                                let cwd = cwd.clone();
                                let stop = stop.clone();
                                let id = sequence.fetch_add(1, Ordering::Relaxed);
                                std::thread::spawn(move || {
                                    let response = response(
                                        &client, &root, &path, &cwd, &session, generation, id,
                                        &stop, request,
                                    );
                                    responder.respond(response.unwrap_or_else(|error| {
                                        wry::http::Response::builder()
                                            .status(500)
                                            .header("content-type", "text/plain; charset=utf-8")
                                            .body(error.into_bytes())
                                            .unwrap()
                                    }));
                                });
                            },
                        )
                        .with_ipc_handler(move |request| {
                            if request.uri().scheme_str() != Some("http")
                                || request.uri().host() != Some("pi-preview.localhost")
                                || request.uri().path() != "/native-preview.html"
                            {
                                return;
                            }
                            if request.body().len() > 32768 {
                                return;
                            }
                            if let Ok(value) = serde_json::from_str(request.body()) {
                                emitter.send(Event::Preview(generation, value));
                            }
                        });
                    window.with_raw_handle(|handle| {
                        builder
                            .build_as_child(&handle)
                            .map_err(|e| format!("预览启动失败：{e}"))
                    })?
                });
                match result {
                    Ok(view) => self.preview.view = Some(view),
                    Err(error) => self.preview.error = error,
                }
                changed = true;
            }
            if let Some(view) = &self.preview.view {
                if self.preview.applied_bounds != self.preview.bounds {
                    let _ = view.set_bounds(bounds(self.preview.bounds));
                    self.preview.applied_bounds = self.preview.bounds;
                }
                if let Some(path) = self.preview.probe_path.clone() {
                    let now = std::time::Instant::now();
                    if self
                        .preview
                        .probe_at
                        .is_none_or(|at| now.duration_since(at).as_millis() >= 250)
                    {
                        self.preview.probe_at = Some(now);
                        let _ = view.evaluate_script_with_callback(
                            include_str!("preview_probe.js"),
                            move |value| {
                                let _ = std::fs::write(&path, value);
                            },
                        );
                    }
                    tx.wake_after(std::time::Duration::from_millis(250));
                }
            }
        }
        #[cfg(not(windows))]
        if self.preview.error.is_empty() {
            self.preview.error = "此系统暂未接入文档预览".into();
            changed = true;
        }
        changed
    }
}
fn page_url(tab: &FileTab, theme: &str, locale: &str) -> String {
    let scroll = tab.scroll.get();
    format!(
        "http://pi-preview.localhost/native-preview.html?path={}&cwd={}&session={}&theme={}&locale={}&wrap={}&top={}&left={}",
        encode_path(&tab.path),
        encode_path(&tab.cwd),
        encode_path(&tab.session),
        encode_path(theme),
        encode_path(locale),
        tab.wrap,
        scroll[1],
        scroll[0]
    )
}
#[cfg(windows)]
fn bounds(rect: [f32; 4]) -> wry::Rect {
    wry::Rect {
        position: wry::dpi::LogicalPosition::new(rect[0] as f64, rect[1] as f64).into(),
        size: wry::dpi::LogicalSize::new(rect[2].max(1.0) as f64, rect[3].max(1.0) as f64).into(),
    }
}
fn decode_path(path: &str) -> String {
    url::form_urlencoded::parse(format!("p={}", path.replace('+', "%2B")).as_bytes())
        .next()
        .map(|(_, v)| v.into_owned())
        .unwrap_or_default()
        .replace('\\', "/")
}
fn allowed_api(url: &url::Url, path: &str, cwd: &str) -> bool {
    if url.path() == "/api/git/diff" {
        let params: std::collections::HashMap<_, _> = url.query_pairs().collect();
        return params.get("path").is_some_and(|p| {
            p.replace('\\', "/")
                .eq_ignore_ascii_case(&path.replace('\\', "/"))
        }) && params.get("cwd").is_some_and(|p| {
            p.replace('\\', "/")
                .eq_ignore_ascii_case(&cwd.replace('\\', "/"))
        });
    }
    let Some(encoded) = url.path().strip_prefix("/api/files/") else {
        return false;
    };
    decode_path(encoded).eq_ignore_ascii_case(&path.replace('\\', "/"))
        && url
            .query_pairs()
            .find(|(k, _)| k == "type")
            .is_some_and(|(_, kind)| matches!(&*kind, "read" | "meta" | "preview"))
}
#[cfg(windows)]
fn response(
    c: &Client,
    root: &std::path::Path,
    path: &str,
    cwd: &str,
    session: &str,
    generation: u64,
    id: u64,
    stop: &AtomicBool,
    request: wry::http::Request<Vec<u8>>,
) -> Result<wry::http::Response<Vec<u8>>, String> {
    use wry::http::{Response, header};
    if stop.load(Ordering::Relaxed) {
        return Err("预览已关闭".into());
    }
    let url = url::Url::parse(&request.uri().to_string()).map_err(|e| e.to_string())?;
    if request.method() != "GET" && request.method() != "HEAD" {
        return Ok(Response::builder().status(405).body(Vec::new()).unwrap());
    }
    if url.path().starts_with("/api/") {
        if request
            .headers()
            .get("origin")
            .is_some_and(|o| o != "http://pi-preview.localhost")
            || !allowed_api(&url, path, cwd)
        {
            return Ok(Response::builder().status(403).body(Vec::new()).unwrap());
        }
        let mut endpoint = url::Url::parse("http://backend/").unwrap();
        endpoint.set_path(url.path());
        endpoint.set_query(url.query());
        let mut pairs: Vec<(String, String)> = endpoint
            .query_pairs()
            .filter(|(k, _)| k != "sessionId")
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        if !session.is_empty() {
            pairs.push(("sessionId".into(), session.into()));
        }
        endpoint.query_pairs_mut().clear().extend_pairs(pairs);
        let target = format!("{}?{}", endpoint.path(), endpoint.query().unwrap_or(""));
        let mut headers = json!({});
        if let Some(range) = request
            .headers()
            .get(header::RANGE)
            .and_then(|v| v.to_str().ok())
        {
            headers["range"] = range.into();
        }
        let stream = format!("preview-{generation}-{id}");
        let result = (|| {
            let value = c.call("http.request", json!({"method":request.method().as_str(), "url":target, "headers":headers, "streamId":stream, "streamResponse":true}))?;
            let mut body = decode(&value["bodyBase64"])?;
            if value["streamed"] == true {
                loop {
                    if stop.load(Ordering::Relaxed) {
                        return Err("预览已关闭".into());
                    }
                    let chunk = c.call("http.pull", json!({"streamId":stream}))?;
                    body.extend(decode(&chunk["chunkBase64"])?);
                    if chunk["done"] == true {
                        break;
                    }
                }
            }
            let mut response =
                Response::builder().status(value["status"].as_u64().unwrap_or(500) as u16);
            for pair in value["headers"].as_array().into_iter().flatten() {
                if let (Some(key), Some(value)) = (pair[0].as_str(), pair[1].as_str()) {
                    response = response.header(key, value);
                }
            }
            response.body(body).map_err(|e| e.to_string())
        })();
        c.cancel_stream(&stream);
        return result;
    }
    let relative = decode_path(url.path().trim_start_matches('/'));
    if relative.contains(':')
        || relative
            .split('/')
            .any(|part| part == ".." || part.is_empty())
    {
        return Ok(Response::builder().status(403).body(Vec::new()).unwrap());
    }
    let file = root
        .join(&relative)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    if !file.starts_with(root) {
        return Ok(Response::builder().status(403).body(Vec::new()).unwrap());
    }
    let mime = match file.extension().and_then(|v| v.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "png" => "image/png",
        "json" => "application/json",
        _ => "application/octet-stream",
    };
    Response::builder().header(header::CONTENT_TYPE, mime).header("cache-control", "no-store")
        .header("content-security-policy", PREVIEW_CSP)
        .body(if request.method() == "HEAD" { Vec::new() } else { std::fs::read(file).map_err(|e| e.to_string())? }).map_err(|e| e.to_string())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_csp_matches_original_desktop_without_remote_images_or_frames() {
        let original=include_str!("../../desktop/main.ts").split("const CONTENT_SECURITY_POLICY = [").nth(1).unwrap().split("].join(").next().unwrap();
        let directives=original.lines().map(str::trim).filter(|line|line.starts_with('"')).map(|line|line.split('"').nth(1).unwrap()).collect::<Vec<_>>().join("; ");
        assert_eq!(PREVIEW_CSP,directives);
    }
    #[test]
    fn preview_api_is_read_only_and_scoped_to_active_file() {
        let path = "C:/项目/中文 + name.pdf";
        let url = |path: &str, kind: &str| {
            url::Url::parse(&format!(
                "http://pi-preview.localhost/api/files/{}?type={kind}",
                encode_path(path)
            ))
            .unwrap()
        };
        assert!(allowed_api(&url(path, "read"), path, "C:/项目"));
        assert!(allowed_api(&url(path, "meta"), path, "C:/项目"));
        assert!(!allowed_api(&url("C:/secret.pdf", "read"), path, "C:/项目"));
        assert!(!allowed_api(&url(path, "watch"), path, "C:/项目"));
        assert!(!allowed_api(&url(path, "download"), path, "C:/项目"));
        assert!(!allowed_api(
            &url::Url::parse("http://pi-preview.localhost/api/agent").unwrap(),
            path,
            "C:/项目"
        ));
    }
    #[test]
    fn preview_actions_restore_source_state_and_return_mentions_to_composer() {
        let mut state = AppState::new();
        state.open_file_path("C:/项目/页面.html".into(), None, None);
        state.files.error.clear();
        state.files.language = "html".into();
        state.files.active_mut().unwrap().mode = Some(Mode::Preview);
        let mut rt = rune::Runtime::new(
            state,
            crate::view::view,
            (1100.0, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        rt.frame(1.0 / 60.0);
        rt.update(|s, tx| {
            let generation = s.preview.generation;
            s.preview
                .event(generation, json!({"type":"mention","detail":[2,4]}));
            s.preview_tick(tx);
        });
        assert!(rt.state.draft.text.contains(":2-4 "));
        rt.update(|s,tx| {
            let generation = s.preview.generation;
            s.preview.event(generation,json!({"type":"state","detail":{"displayMode":"source","wrapLines":true,"scrollTop":90,"scrollLeft":12}}));
            s.preview_tick(tx);
        });
        let tab = rt.state.files.active().unwrap();
        assert_eq!(tab.mode, Some(Mode::Source));
        assert!(tab.wrap);
        assert_eq!(tab.scroll.get(), [12.0, 90.0]);
        assert!(!wanted(&rt.state));
        assert!(rt.state.preview.identity.is_empty());
    }
    #[test]
    fn ordinary_chat_and_source_do_not_create_browser() {
        let mut s = AppState::new();
        assert!(!wanted(&s));
        s.open_file_path("a.txt".into(), None, None);
        assert!(!wanted(&s));
        s.open_file_path("文档.pdf".into(), None, None);
        assert!(wanted(&s));
        s.preview.event(99, json!({"type":"ready"}));
        assert!(s.preview.pending.is_empty());
        s.preview.close();
        assert!(s.preview.pending.is_empty());
    }
}
