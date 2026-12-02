use crate::{
    bridge::{Client, decode, encode_path},
    events::EventDecoder,
    state::{AppState, Emitter, Event},
};
use rune::Tx;
use serde_json::{Value, json};
use std::{
    cell::Cell,
    io::Write,
    ops::Range,
    path::PathBuf,
    rc::Rc,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Source,
    Preview,
    Diff,
}
pub struct FileTab {
    pub id: String,
    pub path: String,
    pub cwd: String,
    pub session: String,
    pub mode: Option<Mode>,
    pub location:Option<crate::linked_files::Directory>,
    pub wrap: bool,
    pub scroll: Rc<Cell<[f32; 2]>>,
}
impl FileTab {
    pub fn new(path: String, cwd: String, session: String) -> Self {
        Self {
            id: format!("file:{path}"),
            path,
            cwd,
            session,
            mode: None,
            location:None,
            wrap: false,
            scroll: Rc::new(Cell::new([0.0; 2])),
        }
    }
    pub fn name(&self) -> &str {
        self.path.rsplit(['/', '\\']).next().unwrap_or(&self.path)
    }
    pub fn relative_path(&self) -> String {
        let path = self.path.replace('\\', "/");
        let root = format!("{}/", self.cwd.replace('\\', "/").trim_end_matches('/'));
        if path
            .get(..root.len())
            .is_some_and(|p| p.eq_ignore_ascii_case(&root))
        {
            path[root.len()..].into()
        } else {
            path
        }
    }
}
#[derive(Default)]
pub struct Files {
    pub tabs: Vec<FileTab>,
    pub current: Option<String>,
    pub content: String,
    pub lines: Arc<Vec<Range<usize>>>,
    pub language: String,
    pub highlights: Arc<Vec<rune_kit::syntax::Highlight>>,
    pub size: u64,
    pub error: String,
    pub loading: bool,
    pub truncated: bool,
    pub next_offset: u64,
    pub diff: Option<Value>,
    pub diff_lines: Arc<Vec<DiffLine>>,
    pub diff_loading: bool,
    pub watching: bool,
    pub selected_lines: Option<(usize, usize)>,
    pub width: f32,
    epoch: u64,
    content_request: u64,
    diff_request: u64,
    reload_pending: bool,
    restore: Option<[f32; 2]>,
    watch_id: Option<String>,
    watch_stop: Option<Arc<AtomicBool>>,
}
pub enum FileEvent {
    Content(u64, u64, u64, Result<Value, String>),
    Diff(u64, u64, Result<Value, String>),
    Watch(u64, bool),
    Changed(u64),
    Downloaded(Result<(), String>),
}
impl Files {
    pub fn active(&self) -> Option<&FileTab> {
        self.tabs
            .iter()
            .find(|t| Some(&t.id) == self.current.as_ref())
    }
    pub fn active_mut(&mut self) -> Option<&mut FileTab> {
        self.tabs
            .iter_mut()
            .find(|t| Some(&t.id) == self.current.as_ref())
    }
    pub fn deleted(&self) -> bool {
        self.diff.as_ref().is_some_and(|d| d["status"] == "deleted")
    }
    pub fn mode(&self) -> Mode {
        if self.deleted() {
            Mode::Diff
        } else {
            self.active().and_then(|t| t.mode).unwrap_or(Mode::Source)
        }
    }
    pub fn has_preview(&self) -> bool {
        !self.truncated && matches!(self.language.as_str(), "markdown" | "html")
    }
    fn release(&mut self) -> Option<String> {
        self.epoch += 1;
        if let Some(stop) = self.watch_stop.take() {
            stop.store(true, Ordering::Relaxed);
        }
        self.content = String::new();
        self.lines = Arc::default();
        self.highlights = Arc::default();
        self.diff = None;
        self.diff_lines = Arc::default();
        self.language.clear();
        self.error.clear();
        self.loading = false;
        self.diff_loading = false;
        self.truncated = false;
        self.next_offset = 0;
        self.size = 0;
        self.watching = false;
        self.current = None;
        self.restore = None;
        self.selected_lines = None;
        self.reload_pending = false;
        self.watch_id.take()
    }
    pub fn accept_content(
        &mut self,
        epoch: u64,
        request: u64,
        offset: u64,
        result: Result<Value, String>,
    ) -> bool {
        if epoch != self.epoch || request != self.content_request {
            return false;
        }
        self.loading = false;
        match result {
            Err(error) => self.error = error,
            Ok(value) => {
                let Some(content) = value["content"].as_str() else {
                    self.error = "后台文本响应格式错误".into();
                    return true;
                };
                let next = value["nextOffset"].as_u64().unwrap_or(offset);
                if offset != 0 && (offset != self.next_offset || next <= offset) {
                    self.error = "文件内容已变化，请刷新后重试".into();
                    self.truncated = false;
                    return true;
                }
                if offset == 0 {
                    self.content = String::new();
                }
                self.content.push_str(content);
                self.lines = Arc::new(line_ranges(&self.content));
                self.language = value["language"].as_str().unwrap_or("text").into();
                self.highlights = Arc::new(if self.lines.len() <= 1000 {
                    rune_kit::syntax::highlight(Some(&self.language), &self.content).to_vec()
                } else {
                    Vec::new()
                });
                self.size = value["size"].as_u64().unwrap_or(next);
                self.next_offset = next;
                self.truncated = value["truncated"] == true;
                self.error.clear();
                let preview = self.has_preview();
                if preview {
                    if let Some(tab) = self.active_mut() {
                        if tab.mode.is_none() {
                            tab.mode = Some(Mode::Preview);
                        }
                    }
                }
            }
        }
        true
    }
}
pub fn line_ranges(content: &str) -> Vec<Range<usize>> {
    let mut start = 0;
    let mut lines = Vec::new();
    for (end, _) in content.match_indices('\n') {
        lines.push(start..end);
        start = end + 1;
    }
    lines.push(start..content.len());
    lines
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DiffLine {
    pub text: String,
    pub old: Option<usize>,
    pub new: Option<usize>,
    pub kind: char,
}
pub fn parse_diff(patch: &str) -> Vec<DiffLine> {
    let (mut old, mut new) = (0, 0);
    let mut in_hunk = false;
    let lines: Vec<DiffLine> = patch
        .lines()
        .filter_map(|line| {
            if line.starts_with("diff --git ") {
                in_hunk = false;
            }
            if line.starts_with("@@ ") {
                let parts = line.split_whitespace().collect::<Vec<_>>();
                old = parts
                    .get(1)
                    .and_then(|s| s.strip_prefix('-'))
                    .and_then(|s| s.split(',').next())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(0);
                new = parts
                    .get(2)
                    .and_then(|s| s.strip_prefix('+'))
                    .and_then(|s| s.split(',').next())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(0);
                in_hunk = true;
                return None;
            }
            if !in_hunk {
                return None;
            }
            let kind = line.chars().next()?;
            let mut result = DiffLine {
                text: line.get(1..)?.into(),
                old: None,
                new: None,
                kind,
            };
            match kind {
                '+' => {
                    result.new = Some(new);
                    new += 1;
                }
                '-' => {
                    result.old = Some(old);
                    old += 1;
                }
                ' ' => {
                    result.old = Some(old);
                    result.new = Some(new);
                    old += 1;
                    new += 1;
                }
                _ => return None,
            }
            Some(result)
        })
        .collect();
    let mut visible = vec![false; lines.len()];
    for (i, line) in lines.iter().enumerate() {
        if matches!(line.kind, '+' | '-') {
            visible[i.saturating_sub(3)..(i + 4).min(lines.len())].fill(true);
        }
    }
    let mut result = Vec::new();
    let mut index = 0;
    while index < lines.len() {
        if visible[index] {
            result.push(lines[index].clone());
            index += 1;
        } else {
            let start = index;
            while index < lines.len() && !visible[index] {
                index += 1;
            }
            result.push(DiffLine {
                text: format!("{} 行未更改", index - start),
                old: None,
                new: None,
                kind: '.',
            });
        }
    }
    result
}
impl AppState {
    pub fn clear_file_tabs(&mut self) {
        let was_file = self
            .workspace
            .active
            .as_ref()
            .is_some_and(|id| self.files.tabs.iter().any(|t| &t.id == id));
        self.suspend_file();
        self.files.tabs.clear();
        if was_file {
            self.workspace.active = None;
            self.workspace.open = false;
        }
    }
    pub fn suspend_file(&mut self) {
        self.preview.close();
        if let Some(id) = self.files.release() {
            self.worker(move |c, _| c.cancel_stream(&id));
        }
    }
    pub fn open_file_path(
        &mut self,
        path: String,
        source_session: Option<String>,
        hint: Option<Mode>,
    ) {
        let id = format!("file:{path}");
        let explicit_session = source_session.filter(|s| !s.is_empty());
        if let Some(tab) = self.files.tabs.iter_mut().find(|t| t.id == id) {
            let changed = explicit_session.as_ref().is_some_and(|s| &tab.session != s);
            if let Some(session) = explicit_session {
                tab.session = session;
            }
            if let Some(mode) = hint {
                tab.mode = Some(mode);
                tab.scroll.set([0.0; 2]);
            }
            if changed || hint.is_some() {
                self.suspend_file();
            }
        } else {
            let mut tab = FileTab::new(
                path,
                self.cwd.text.clone(),
                explicit_session.unwrap_or_else(|| self.selected.clone()),
            );
            tab.mode = hint;
            self.files.tabs.push(tab);
        }
        self.select_workspace_tab(id);
    }
    pub fn select_workspace_tab(&mut self, id: String) {
        self.workspace.open = true;
        self.workspace.active = Some(id.clone());
        if self.files.current.as_ref() == Some(&id) {
            return;
        }
        self.suspend_file();
        let Some(tab) = self.files.tabs.iter().find(|t| t.id == id) else {
            return;
        };
        self.files.restore = Some(tab.scroll.get());
        let linked=tab.location.is_some();let path=tab.path.clone();
        self.files.current = Some(id);
        if linked{self.files.active_mut().unwrap().location=Some(Default::default());self.load_linked(path);return;}
        self.reload_file();
        self.watch_file();
    }
    pub fn close_file_tab(&mut self, id: String) {
        let Some(index) = self.files.tabs.iter().position(|t| t.id == id) else {
            return;
        };
        let active = self.workspace.active.as_ref() == Some(&id);
        if self.files.current.as_ref() == Some(&id) {
            self.suspend_file();
        }
        self.files.tabs.remove(index);
        if active {
            let next = self
                .files
                .tabs
                .last()
                .map(|t| t.id.clone())
                .or_else(|| self.workspace.tabs.last().map(|t| t.id.clone()));
            self.workspace.active = None;
            if let Some(next) = next {
                self.select_workspace_tab(next);
            } else {
                self.workspace.open = false;
            }
        }
    }
    #[cfg(test)]
    pub fn close_file(&mut self) {
        if let Some(id) = self.files.current.clone() {
            self.close_file_tab(id);
        }
    }
    pub fn set_file_mode(&mut self, mode: Mode) {
        if let Some(tab) = self.files.active_mut() {
            tab.mode = Some(mode);
        }
        self.files.selected_lines = None;
    }
    pub fn more_file(&mut self) {
        if self.files.truncated && !self.files.loading {
            self.read_file(self.files.next_offset);
        }
    }
    pub fn reload_file(&mut self) {
        if self.files.active().is_some_and(|tab|tab.location.is_some()){self.linked_refresh();return;}
        if self
            .files
            .active()
            .is_some_and(|tab| crate::preview::media(&tab.path))
        {
            return;
        }
        if self.files.loading {
            self.files.reload_pending = true;
            return;
        }
        self.read_file(0);
        self.read_file_diff();
    }
    fn read_file(&mut self, offset: u64) {
        let Some(tab) = self.files.active() else {
            return;
        };
        let path = tab.path.clone();
        let session = tab.session.clone();
        if crate::preview::media(&path) {
            return;
        }
        if self.client.is_none() {
            self.files.error = "后台尚未连接".into();
            return;
        }
        self.files.loading = true;
        self.files.content_request += 1;
        let (epoch, request) = (self.files.epoch, self.files.content_request);
        self.worker(move |c, e| {
            e.send(Event::File(FileEvent::Content(
                epoch,
                request,
                offset,
                c.http(&file_url(&path, &session, "read", offset), None),
            )))
        });
    }
    fn read_file_diff(&mut self) {
        if self.client.is_none() {
            return;
        }
        let Some(tab) = self.files.active() else {
            return;
        };
        let url = format!(
            "/api/git/diff?cwd={}&path={}",
            encode_path(&tab.cwd),
            encode_path(&tab.path)
        );
        self.files.diff_request += 1;
        let (epoch, request) = (self.files.epoch, self.files.diff_request);
        self.files.diff_loading = true;
        self.worker(move |c, e| {
            e.send(Event::File(FileEvent::Diff(
                epoch,
                request,
                c.http(&url, None),
            )))
        });
    }
    fn watch_file(&mut self) {
        if self.client.is_none() {
            return;
        }
        let Some(tab) = self.files.active() else {
            return;
        };
        let url = file_url(&tab.path, &tab.session, "watch", 0);
        let epoch = self.files.epoch;
        let id = format!("native-file-watch-{epoch}");
        self.files.watch_id = Some(id.clone());
        let stop = Arc::new(AtomicBool::new(false));
        self.files.watch_stop = Some(stop.clone());
        self.worker(move |c, e| watch(c, e, epoch, id, url, stop));
    }
    pub fn file_event(&mut self, event: FileEvent) {
        match event {
            FileEvent::Content(epoch, request, offset, result) => {
                if self.files.accept_content(epoch, request, offset, result)
                    && self.files.reload_pending
                {
                    self.files.reload_pending = false;
                    self.reload_file();
                }
            }
            FileEvent::Diff(epoch, request, result)
                if epoch == self.files.epoch && request == self.files.diff_request =>
            {
                self.files.diff_loading = false;
                self.files.diff = result
                    .ok()
                    .filter(|v| v["supported"] == true && v["patch"].is_string());
                self.files.diff_lines = Arc::new(
                    self.files
                        .diff
                        .as_ref()
                        .and_then(|d| d["patch"].as_str())
                        .map(parse_diff)
                        .unwrap_or_default(),
                );
                if self.files.diff.is_none() {
                    if let Some(tab) = self.files.active_mut() {
                        if tab.mode == Some(Mode::Diff) {
                            tab.mode = Some(Mode::Source);
                        }
                    }
                }
            }
            FileEvent::Watch(epoch, connected) if epoch == self.files.epoch => {
                self.files.watching = connected;
                self.preview.connection(connected);
            }
            FileEvent::Changed(epoch) if epoch == self.files.epoch => {
                self.preview.refresh();
                self.reload_file();
            }
            FileEvent::Downloaded(result) => {
                self.notice = result.err().unwrap_or_else(|| "文件已保存".into())
            }
            _ => {}
        }
    }
    pub fn file_tick(&mut self, tx: &mut Tx) -> bool {
        if !self.files.loading && self.workspace.open && self.files.current.is_some() {
            if let Some(pos) = self.files.restore.take() {
                tx.scroll_to_instant("file-scroll", pos[0], pos[1]);
                return true;
            }
        }
        false
    }
    pub fn mention_file(&mut self, tx: &mut Tx) {
        let Some(tab) = self.files.active() else {
            return;
        };
        let path = tab.relative_path();
        let mention = if path.contains(' ') {
            format!("@\"{path}\"")
        } else {
            format!("@{path}")
        };
        let suffix = match self.files.selected_lines {
            Some((start, end)) if start == end => format!(":{start}"),
            Some((start, end)) => format!(":{start}-{end}"),
            None => String::new(),
        };
        self.draft.insert(&format!("{mention}{suffix} "));
        tx.focus("composer", true);
    }
    pub fn mention_path(&mut self, path: String, directory: bool, tx: &mut Tx) {
        let tab = FileTab::new(path, self.cwd.text.clone(), String::new());
        let relative = format!(
            "{}{}",
            tab.relative_path(),
            if directory { "/" } else { "" }
        );
        self.draft.insert(&if relative.contains(' ') {
            format!("@\"{relative}\" ")
        } else {
            format!("@{relative} ")
        });
        tx.focus("composer", true);
    }
    pub fn download_file(&mut self, tx: &mut Tx) {
        let Some(tab) = self.files.active() else {
            return;
        };
        self.download_path(tab.path.clone(), tab.session.clone(), tx);
    }
    pub fn download_path(&mut self, path: String, session: String, tx: &mut Tx) {
        let name = path.rsplit(['/', '\\']).next().unwrap_or(&path).to_owned();
        tx.save_file(
            rune::FileDialogOptions {
                title: crate::i18n::translate(&self.preferences.locale, "保存文件"),
                file_name: Some(name),
                ..Default::default()
            },
            move |s: &mut AppState, answer, _| match answer {
                Ok(Some(destination)) => s.worker(move |c, e| {
                    e.send(Event::File(FileEvent::Downloaded(download(
                        &c,
                        &path,
                        &session,
                        destination,
                    ))))
                }),
                Err(error) => s.notice = error.to_string(),
                _ => {}
            },
        );
    }
}
fn file_url(path: &str, session: &str, kind: &str, offset: u64) -> String {
    format!(
        "/api/files/{}?type={kind}&offset={offset}&sessionId={}",
        encode_path(path),
        encode_path(session)
    )
}
fn watch(c: Arc<Client>, e: Emitter, epoch: u64, id: String, url: String, stop: Arc<AtomicBool>) {
    while !stop.load(Ordering::Relaxed) {
        let _ = (|| -> Result<(), String> {
            let response = c.call(
                "http.request",
                json!({"method":"GET", "url":url, "streamId":id}),
            )?;
            if response["status"] != 200 {
                return Err("文件监视连接失败".into());
            }
            let mut decoder = EventDecoder::default();
            loop {
                if stop.load(Ordering::Relaxed) {
                    return Ok(());
                }
                let chunk = c.call("http.pull", json!({"streamId":id}))?;
                if stop.load(Ordering::Relaxed) {
                    return Ok(());
                }
                let bytes = decode(&chunk["chunkBase64"])?;
                for event in decoder.push_named(&bytes)? {
                    match event.event.as_str() {
                        "connected" => {
                            e.send(Event::File(FileEvent::Watch(epoch, true)));
                            e.send(Event::File(FileEvent::Changed(epoch)));
                        }
                        "change" => e.send(Event::File(FileEvent::Changed(epoch))),
                        "error" => return Err("文件监视连接失败".into()),
                        _ => {}
                    }
                }
                if chunk["done"] == true {
                    decoder.finish()?;
                    return Ok(());
                }
            }
        })();
        c.cancel_stream(&id);
        if stop.load(Ordering::Relaxed) {
            break;
        }
        e.send(Event::File(FileEvent::Watch(epoch, false)));
        for _ in 0..20 {
            if stop.load(Ordering::Relaxed) {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
    }
    c.cancel_stream(&id);
}
fn download(c: &Client, path: &str, session: &str, destination: PathBuf) -> Result<(), String> {
    let meta = c.http(&file_url(path, session, "meta", 0), None)?;
    let size = meta["size"].as_u64().ok_or("无法读取文件大小")?;
    let mut random = [0u8; 8];
    getrandom::fill(&mut random).map_err(|e| e.to_string())?;
    let temporary = destination.with_extension(format!("{:016x}.part", u64::from_le_bytes(random)));
    let result = (|| -> Result<(), String> {
        let mut output = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)
            .map_err(|e| e.to_string())?;
        let mut offset = 0;
        while offset < size {
            let end = (offset + 256 * 1024 - 1).min(size - 1);
            let response = c.call("http.request", json!({"method":"GET", "url":file_url(path, session, "download", 0), "headers":{"range":format!("bytes={offset}-{end}")}}))?;
            if response["status"] != 206 {
                return Err("文件下载失败，请重试".into());
            }
            let bytes = decode(&response["bodyBase64"])?;
            if bytes.len() as u64 != end - offset + 1 {
                return Err("下载期间文件已变化，请重试".into());
            }
            output.write_all(&bytes).map_err(|e| e.to_string())?;
            offset = end + 1;
        }
        output.sync_all().map_err(|e| e.to_string())?;
        drop(output);
        std::fs::rename(&temporary, destination).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(temporary);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tab_reuse_scopes_sources_and_preserves_view_choices() {
        let mut s = AppState::new();
        s.open_file_path("C:/项目/a.md".into(), Some("original-session".into()), None);
        let id = s.files.current.clone().unwrap();
        s.files.active_mut().unwrap().mode = Some(Mode::Source);
        s.files.active_mut().unwrap().wrap = true;
        s.files.active().unwrap().scroll.set([40.0, 900.0]);
        s.open_file_path("C:/项目/b.rs".into(), None, None);
        s.select_workspace_tab(id);
        assert_eq!(s.files.tabs.len(), 2);
        let tab = s.files.active().unwrap();
        assert_eq!(tab.session, "original-session");
        assert!(tab.wrap);
        assert_eq!(tab.mode, Some(Mode::Source));
        assert_eq!(s.files.restore, Some([40.0, 900.0]));
        s.open_file_path(
            "C:/项目/a.md".into(),
            Some("new-session".into()),
            Some(Mode::Diff),
        );
        assert_eq!(s.files.tabs.len(), 2);
        assert_eq!(s.files.active().unwrap().session, "new-session");
        assert_eq!(s.files.active().unwrap().mode, Some(Mode::Diff));
    }
    #[test]
    fn switching_hiding_and_closing_release_body_and_reject_old_responses() {
        let mut s = AppState::new();
        s.open_file_path("a.txt".into(), None, None);
        let epoch = s.files.epoch;
        s.files.content_request = 2;
        assert!(s.files.accept_content(
            epoch,
            2,
            0,
            Ok(json!({"content":"中文🙂\nline", "nextOffset":16, "truncated":true}))
        ));
        s.files.accept_content(
            epoch,
            2,
            16,
            Ok(json!({"content":"继续", "nextOffset":22, "truncated":false})),
        );
        assert!(s.files.content.ends_with("继续"));
        s.open_file_path("b.txt".into(), None, None);
        assert_eq!(s.files.content.capacity(), 0);
        assert_eq!(s.files.next_offset, 0);
        assert!(
            !s.files
                .accept_content(epoch, 2, 0, Ok(json!({"content":"stale"})))
        );
        assert!(s.files.content.is_empty());
        s.files.content = "x".repeat(1024);
        s.toggle_workspace();
        assert_eq!(s.files.content.capacity(), 0);
        assert_eq!(s.files.tabs.len(), 2);
        s.toggle_workspace();
        s.close_file();
        assert_eq!(s.files.tabs.len(), 1);
        assert!(s.workspace.open);
        s.close_file();
        assert!(!s.workspace.open);
    }
    #[test]
    fn text_pagination_modes_allow_explicit_large_file_reads() {
        let mut s = AppState::new();
        s.open_file_path("a.md".into(), None, None);
        let epoch = s.files.epoch;
        s.files.accept_content(
            epoch,
            0,
            0,
            Ok(json!({"content":"# 标题\n", "language":"markdown", "nextOffset":9})),
        );
        assert_eq!(s.files.mode(), Mode::Preview);
        assert_eq!(s.files.lines.len(), 2);
        s.set_file_mode(Mode::Source);
        s.files.accept_content(
            epoch,
            0,
            0,
            Ok(json!({"content":"重新读取", "language":"markdown", "nextOffset":12})),
        );
        assert_eq!(s.files.mode(), Mode::Source);
        s.files
            .accept_content(epoch, 0, 12, Ok(json!({"content":"重复", "nextOffset":12})));
        assert!(!s.files.error.is_empty());
        assert_eq!(s.files.content, "重新读取");
        s.files
            .accept_content(epoch, 0, 0, Ok(json!({"content":"x".repeat(1024*1024+1)})));
        assert_eq!(s.files.content.len(), 1024 * 1024 + 1);
        assert!(!s.files.truncated);
    }
    #[test]
    #[ignore = "requires PI_NATIVE_FILE_FIXTURE with isolated project and backend runtime"]
    fn native_file_backend_round_trip() {
        let root =
            PathBuf::from(std::env::var("PI_NATIVE_FILE_FIXTURE").expect("isolated fixture"));
        let path = root.join("说明.md").to_string_lossy().into_owned();
        let text_path = root.join("正文.txt").to_string_lossy().into_owned();
        let mut s = AppState::new();
        s.setup(Arc::new(|| {}));
        let c = Client::start().unwrap();
        c.http("/api/cwd/validate", Some(json!({"cwd":root})))
            .unwrap();
        s.client = Some(c.clone());
        s.open_file_path(path.clone(), None, None);
        fn until(s: &mut AppState, predicate: impl Fn(&AppState) -> bool) {
            let end = std::time::Instant::now() + Duration::from_secs(15);
            loop {
                s.drain();
                if predicate(s) {
                    return;
                }
                assert!(
                    std::time::Instant::now() < end,
                    "file backend timed out: {}",
                    s.files.error
                );
                thread::sleep(Duration::from_millis(20));
            }
        }
        until(&mut s, |s| {
            s.files.watching
                && s.files.content.contains("文件工作区")
                && !s.files.loading
                && !s.files.diff_loading
        });
        assert_eq!(s.files.mode(), Mode::Preview);
        assert!(s.files.diff.is_some());
        assert!(s.files.diff_lines.iter().any(|line| line.kind == '+'));
        let original = std::fs::read(&path).unwrap();
        let replacement = root.join("atomic-swap.tmp");
        std::fs::write(&replacement, "# 原子替换已同步🙂\n").unwrap();
        std::fs::rename(&replacement, &path).unwrap();
        until(&mut s, |s| s.files.content.contains("原子替换已同步🙂"));
        s.set_file_mode(Mode::Source);
        s.files.active_mut().unwrap().wrap = true;
        s.files.active().unwrap().scroll.set([0.0, 500.0]);
        s.open_file_path(text_path, None, None);
        until(&mut s, |s| {
            s.files.watching && s.files.content.contains("FIRST LINE")
        });
        assert_eq!(s.files.tabs.len(), 2);
        s.select_workspace_tab(format!("file:{path}"));
        until(&mut s, |s| s.files.content.contains("原子替换已同步🙂"));
        assert_eq!(s.files.mode(), Mode::Source);
        assert!(s.files.active().unwrap().wrap);
        assert_eq!(s.files.restore, Some([0.0, 500.0]));
        s.hide_workspace();
        assert_eq!(s.files.content.capacity(), 0);
        assert!(!s.files.watching);
        std::fs::write(&path, "# 隐藏期间更新\n").unwrap();
        s.toggle_workspace();
        until(&mut s, |s| {
            s.files.watching && s.files.content.contains("隐藏期间更新")
        });
        std::fs::remove_file(&path).unwrap();
        until(&mut s, |s| s.files.deleted());
        assert_eq!(s.files.mode(), Mode::Diff);
        assert!(s.files.diff_lines.iter().any(|line| line.kind == '-'));
        std::fs::write(&path, &original).unwrap();
        until(&mut s, |s| {
            s.files.content.contains("文件工作区") && !s.files.deleted()
        });
        let large = root.join("large-text.txt");
        let large_content = "中文🙂正文\n".repeat(100_000);
        std::fs::write(&large, &large_content).unwrap();
        s.open_file_path(large.to_string_lossy().into_owned(), None, None);
        until(&mut s, |s| s.files.truncated && !s.files.loading);
        loop {
            s.more_file();
            until(&mut s, |s| !s.files.loading);
            if !s.files.truncated {
                break;
            }
        }
        assert_eq!(s.files.content, large_content);
        assert!(s.files.content.len() > 1024 * 1024);
        let binary = root.join("download-fixture.bin");
        let bytes = (0..1_100_000).map(|i| (i % 251) as u8).collect::<Vec<_>>();
        std::fs::write(&binary, &bytes).unwrap();
        let saved = root.join("download-saved.bin");
        std::fs::write(&saved, b"previous file").unwrap();
        download(&c, &binary.to_string_lossy(), "", saved.clone()).unwrap();
        assert_eq!(std::fs::read(&saved).unwrap(), bytes);
        let empty = root.join("empty.bin");
        std::fs::write(&empty, b"").unwrap();
        download(&c, &empty.to_string_lossy(), "", saved.clone()).unwrap();
        assert!(std::fs::read(&saved).unwrap().is_empty());
        s.clear_file_tabs();
        assert_eq!(s.files.content.capacity(), 0);
        c.shutdown();
    }
    #[test]
    fn diff_numbers_include_deletion_creation_and_multiple_hunks() {
        let lines = parse_diff(
            "diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -3,2 +3,2 @@\n context\n-old\n+新\n@@ -0,0 +1,1 @@\n+added\n\\ No newline at end of file",
        );
        assert_eq!(lines.len(), 4);
        assert_eq!((lines[0].old, lines[0].new), (Some(3), Some(3)));
        assert_eq!((lines[1].old, lines[1].new), (Some(4), None));
        assert_eq!((lines[2].old, lines[2].new), (None, Some(4)));
        assert_eq!((lines[3].old, lines[3].new), (None, Some(1)));
        assert_eq!(line_ranges("中文\r\n🙂\n"), vec![0..7, 8..12, 13..13]);
    }
}
