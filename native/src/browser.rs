use crate::i18n::t as tr;
use crate::{
    bridge::encode_path,
    icons,
    state::{AppState, Event},
};
use rune::{El, Key, ScrollSpec, TextEdit, TextStyle, col, icon, row, text, text_input};
use rune_kit::{Button, ButtonVariant, Kit};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    time::{Duration, Instant},
};

const MAX_ENTRIES: usize = 10_000;
#[derive(Clone, Debug)]
pub struct Entry {
    pub path: String,
    pub name: String,
    pub directory: bool,
    pub depth: usize,
}
#[derive(Default)]
pub struct Browser {
    pub root: String,
    pub generation: u64,
    pub rows: Vec<Entry>,
    directories: HashMap<String, Vec<Entry>>,
    expanded: HashSet<String>,
    pending: HashSet<String>,
    pub error: String,
    pub open: bool,
    pub git: Vec<Value>,
    statuses: HashMap<String, Value>,
    changed_directories: HashSet<String>,
    pub show_changes: bool,
    git_request: u64,
    additions: u64,
    deletions: u64,
    pub search_open: bool,
    pub query: TextEdit,
    search_request: u64,
    search_due: Option<Instant>,
    search_loading: bool,
    search_error: String,
    search_directories: HashMap<String, Vec<Entry>>,
    search_expanded: HashSet<String>,
    search_rows: Vec<Entry>,
}
pub enum BrowserEvent {
    Directory(u64, String, Result<Value, String>),
    Git(u64, u64, Result<Value, String>),
    Search(u64, u64, Result<Value, String>),
}
impl Browser {
    pub fn reset(&mut self, root: String) {
        let generation = self.generation + 1;
        *self = Self {
            root,
            generation,
            open: true,
            ..Self::default()
        };
    }
    fn rebuild(&mut self) {
        self.rows = flatten(&self.root, &self.directories, &self.expanded);
    }
    fn searching(&self) -> bool {
        self.search_open && !self.query.text.trim().is_empty()
    }
    fn visible_rows(&self) -> &[Entry] {
        if self.searching() {
            &self.search_rows
        } else {
            &self.rows
        }
    }
    fn expanded(&self, path: &str) -> bool {
        if self.searching() {
            self.search_expanded.contains(path)
        } else {
            self.expanded.contains(path)
        }
    }
    fn rebuild_search(&mut self, value: Value) {
        self.search_directories.clear();
        let mut known = HashSet::new();
        for relative in value["matches"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|v| v["isDir"] != true)
            .filter_map(|v| v["path"].as_str())
        {
            let parts: Vec<_> = relative.split('/').collect();
            if parts
                .iter()
                .any(|s| s.is_empty() || matches!(*s, "." | "..") || s.contains('\\'))
            {
                continue;
            }
            let mut parent = self.root.trim_end_matches(['\\', '/']).to_owned();
            for (i, name) in parts.iter().enumerate() {
                let path = format!("{parent}/{name}");
                let directory = i + 1 < parts.len();
                if known.insert(path.clone()) {
                    self.search_directories
                        .entry(parent.clone())
                        .or_default()
                        .push(Entry {
                            path: path.clone(),
                            name: (*name).into(),
                            directory,
                            depth: 0,
                        });
                }
                if directory {
                    self.search_expanded.insert(path.clone());
                }
                parent = path;
            }
        }
        for entries in self.search_directories.values_mut() {
            entries.sort_by(|a, b| {
                b.directory
                    .cmp(&a.directory)
                    .then_with(|| a.name.cmp(&b.name))
            });
        }
        self.search_rows = flatten(&self.root, &self.search_directories, &self.search_expanded);
    }
    pub fn accept(&mut self, event: BrowserEvent) {
        match event {
            BrowserEvent::Directory(generation, path, result) if generation == self.generation => {
                self.pending.remove(&path);
                match result {
                    Ok(value) => {
                        let used: usize = self
                            .directories
                            .iter()
                            .filter(|(key, _)| **key != path)
                            .map(|(_, v)| v.len())
                            .sum();
                        let items = value["entries"].as_array().cloned().unwrap_or_default();
                        let available = MAX_ENTRIES.saturating_sub(used);
                        if items.len() > available {
                            self.error = "文件列表达到 10000 项，请折叠目录后刷新".into();
                        }
                        let entries = items
                            .iter()
                            .take(available)
                            .filter_map(|entry| {
                                let name = entry["name"].as_str()?;
                                if name == "." || name == ".." || name.contains(['\\', '/']) {
                                    return None;
                                }
                                Some(Entry {
                                    path: format!(
                                        "{}/{}",
                                        path.trim_end_matches(['\\', '/']),
                                        name
                                    ),
                                    name: name.into(),
                                    directory: entry["isDir"] == true,
                                    depth: 0,
                                })
                            })
                            .collect();
                        self.directories.insert(path, entries);
                        self.rebuild();
                    }
                    Err(error) => self.error = error,
                }
            }
            BrowserEvent::Git(generation, request, result)
                if generation == self.generation && request == self.git_request =>
            {
                let value = result.unwrap_or(Value::Null);
                self.git = if value["isGitRepository"] == true {
                    value["files"].as_array().cloned().unwrap_or_default()
                } else {
                    vec![]
                };
                self.additions = value["additions"].as_u64().unwrap_or(0);
                self.deletions = value["deletions"].as_u64().unwrap_or(0);
                self.statuses.clear();
                self.changed_directories.clear();
                for file in &self.git {
                    if let Some(path) = file["filePath"].as_str() {
                        let path = normalized(path);
                        self.statuses.insert(path.clone(), file.clone());
                        let mut parent = path.as_str();
                        while let Some((dir, _)) = parent.rsplit_once('/') {
                            if !dir.starts_with(&normalized(&self.root)) {
                                break;
                            }
                            self.changed_directories.insert(dir.to_owned());
                            parent = dir;
                        }
                    }
                }
            }
            BrowserEvent::Search(generation, request, result)
                if generation == self.generation && request == self.search_request =>
            {
                self.search_loading = false;
                match result {
                    Ok(value) => {
                        self.search_error.clear();
                        self.rebuild_search(value);
                    }
                    Err(error) => {
                        self.search_error = error;
                        self.search_rows.clear();
                    }
                }
            }
            _ => {}
        }
    }
}
fn normalized(path: &str) -> String {
    let p = path.replace('\\', "/");
    if cfg!(windows) { p.to_lowercase() } else { p }
}
fn flatten(
    root: &str,
    directories: &HashMap<String, Vec<Entry>>,
    expanded: &HashSet<String>,
) -> Vec<Entry> {
    fn walk(
        path: &str,
        depth: usize,
        directories: &HashMap<String, Vec<Entry>>,
        expanded: &HashSet<String>,
        out: &mut Vec<Entry>,
    ) {
        if depth > 32 {
            return;
        }
        if let Some(entries) = directories.get(path) {
            for entry in entries {
                if out.len() >= MAX_ENTRIES {
                    return;
                }
                let mut item = entry.clone();
                item.depth = depth;
                out.push(item);
                if entry.directory && expanded.contains(&entry.path) {
                    walk(&entry.path, depth + 1, directories, expanded, out);
                }
            }
        }
    }
    let mut rows = vec![];
    walk(root, 0, directories, expanded, &mut rows);
    rows
}
impl AppState {
    pub fn reset_browser(&mut self) {
        if self.browser.root != self.cwd.text {
            self.clear_file_tabs();
        }
        self.reset_browser_preserving_files();
    }
    pub(crate) fn reset_browser_preserving_files(&mut self){
        self.browser.reset(self.cwd.text.clone());
        self.read_directory(self.browser.root.clone());
        self.read_git_status();
    }
    pub fn read_directory(&mut self, path: String) {
        if self.client.is_none() || !self.browser.pending.insert(path.clone()) {
            return;
        }
        let generation = self.browser.generation;
        self.worker(move |client, emitter| {
            emitter.send(Event::Browser(BrowserEvent::Directory(
                generation,
                path.clone(),
                client.http(
                    &format!("/api/files/{}?type=list", encode_path(&path)),
                    None,
                ),
            )))
        });
    }
    pub fn browse_entry(&mut self, path: String, directory: bool) {
        if directory && self.browser.searching() {
            if !self.browser.search_expanded.remove(&path) {
                self.browser.search_expanded.insert(path);
            }
            self.browser.search_rows = flatten(
                &self.browser.root,
                &self.browser.search_directories,
                &self.browser.search_expanded,
            );
        } else if directory {
            if !self.browser.expanded.remove(&path) {
                self.browser.expanded.insert(path.clone());
                if !self.browser.directories.contains_key(&path) {
                    self.read_directory(path);
                }
            }
            self.browser.rebuild();
        } else {
            self.open_file_path(path, None, None);
        }
    }
    pub fn refresh_browser(&mut self) {
        if self.client.is_none() {
            return;
        }
        self.browser.generation += 1;
        let generation = self.browser.generation;
        let mut paths = vec![self.browser.root.clone()];
        paths.extend(self.browser.expanded.iter().cloned());
        self.browser.pending = paths.iter().cloned().collect();
        self.browser.error.clear();
        self.worker(move |c, e| {
            for path in paths {
                let result = c.http(
                    &format!("/api/files/{}?type=list", encode_path(&path)),
                    None,
                );
                e.send(Event::Browser(BrowserEvent::Directory(
                    generation, path, result,
                )));
            }
        });
        self.read_git_status();
        self.reload_file();
        if self.browser.searching() {
            self.browser.search_request += 1;
            self.browser.search_due = Some(Instant::now());
        }
    }
    pub fn read_git_status(&mut self) {
        if self.client.is_none() {
            return;
        }
        self.browser.git_request += 1;
        let (generation, request) = (self.browser.generation, self.browser.git_request);
        let url = format!("/api/git/status?cwd={}", encode_path(&self.browser.root));
        self.worker(move |c, e| {
            e.send(Event::Browser(BrowserEvent::Git(
                generation,
                request,
                c.http(&url, None),
            )))
        });
    }
    pub fn queue_file_search(&mut self, tx: &mut rune::Tx) {
        self.browser.search_request += 1;
        self.browser.search_error.clear();
        self.browser.search_due = None;
        self.browser.search_loading = false;
        if !self.browser.searching() || self.browser.query.is_composing() {
            return;
        }
        self.browser.search_loading = true;
        self.browser.search_due = Some(Instant::now() + Duration::from_millis(150));
        tx.wake_after(Duration::from_millis(150));
    }
    pub fn browser_tick(&mut self, tx: &mut rune::Tx) -> bool {
        let Some(due) = self.browser.search_due else {
            return false;
        };
        if let Some(remaining) = due.checked_duration_since(Instant::now()) {
            tx.wake_after(remaining);
            return false;
        }
        self.browser.search_due = None;
        if self.client.is_none() {
            self.browser.search_loading = false;
            self.browser.search_error = "后台尚未连接".into();
            return true;
        }
        let (generation, request) = (self.browser.generation, self.browser.search_request);
        let query = self
            .browser
            .query
            .text
            .chars()
            .take(500)
            .collect::<String>();
        let url = format!(
            "/api/file-index?cwd={}&q={}",
            encode_path(&self.browser.root),
            encode_path(&query)
        );
        self.worker(move |c, e| {
            e.send(Event::Browser(BrowserEvent::Search(
                generation,
                request,
                c.http(&url, None),
            )))
        });
        true
    }
}
fn action(label: &str, callback: impl Fn(&mut AppState) + 'static, k: &Kit) -> El {
    Button::new(tr(label))
        .variant(ButtonVariant::Ghost)
        .on_press(callback)
        .build(k)
        .h(28.0)
}
fn tool(
    glyph: &'static rune::Icon,
    label: &str,
    key: &str,
    active: bool,
    f: impl Fn(&mut AppState, &mut rune::Tx) + 'static,
    k: &Kit,
) -> El {
    Button::new("")
        .icon(glyph)
        .variant(ButtonVariant::Ghost)
        .on_press_tx(f)
        .build(k)
        .label(tr(label))
        .size(22.0, 24.0)
        .fill(if active { k.c.pressed } else { k.c.bg_deep })
        .key(key)
}
pub fn tree(s: &AppState, k: &Kit) -> El {
    let b = &s.browser;
    let mut header = row().w_full().h(32.0).center_y().px(8.0).child(
        action(
            if b.open {
                "⌄ 文件浏览器"
            } else {
                "› 文件浏览器"
            },
            |s| s.browser.open = !s.browser.open,
            k,
        )
        .grow(1.0)
        .min_w(0.0)
        .key("file-tree-toggle"),
    );
    if b.open {
        header = header.child(tool(
            &icons::TERMINAL,
            "打开工作区终端",
            "open-terminal",
            false,
            |s, _| s.open_terminal(),
            k,
        ));
        if !b.git.is_empty() {
            header = header.child(tool(
                &icons::CHANGES,
                &format!("{} 个更改文件", b.git.len()),
                "file-changes",
                b.show_changes,
                |s, _| s.browser.show_changes = !s.browser.show_changes,
                k,
            ));
        }
        header = header.child(tool(
            &icons::SEARCH,
            "搜索文件",
            "file-search",
            b.search_open,
            |s, tx| {
                s.browser.search_open = !s.browser.search_open;
                s.queue_file_search(tx);
                if s.browser.search_open {
                    tx.focus("file-search-input", true);
                }
            },
            k,
        ));
        header = header.child(
            tool(
                &icons::UPLOAD,
                "上传文件",
                "upload-files",
                false,
                AppState::pick_uploads,
                k,
            )
            .disabled(s.uploads.busy()),
        );
        header = header.child(tool(
            &icons::REFRESH,
            "刷新文件",
            "refresh-files",
            false,
            |s, _| s.refresh_browser(),
            k,
        ));
    }
    let mut area = col()
        .w_full()
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak)
        .child(header);
    if !b.open {
        return area;
    }
    area = area.child(crate::uploads::feedback(s, k));
    if b.search_open {
        let input = text_input(&b.query, TextStyle::new(11.0, 400.0).mono())
            .single_line()
            .placeholder("搜索文件…", k.c.text_faint)
            .on_edit(|s: &mut AppState| &mut s.browser.query)
            .on_input_change(|s: &mut AppState, tx| s.queue_file_search(tx))
            .on_input_key(|s: &mut AppState, e, _| {
                if e.key == Key::Escape {
                    s.browser.search_open = false;
                    true
                } else {
                    false
                }
            })
            .w_full()
            .h(28.0)
            .px(8.0)
            .radius(5.0)
            .fill(k.c.bg_base)
            .border(1.0, k.c.border_weak)
            .key("file-search-input");
        area = area.child(
            row()
                .w_full()
                .px(8.0)
                .py(6.0)
                .gap(4.0)
                .center_y()
                .child(input.grow(1.0).min_w(0.0))
                .child(tool(
                    &icons::CLOSE,
                    "清除搜索",
                    "clear-file-search",
                    false,
                    |s, tx| {
                        s.browser.query.replace_text("");
                        s.queue_file_search(tx);
                        tx.focus("file-search-input", true);
                    },
                    k,
                )),
        );
    }
    let changes = b.show_changes && !b.git.is_empty();
    if b.searching() || !changes {
        if b.searching() && b.search_loading {
            area = area.child(
                text(tr("正在搜索文件…"))
                    .font(k.ty.small)
                    .color(k.c.text_faint)
                    .px(12.0),
            );
        } else if b.searching() && !b.search_error.is_empty() {
            area = area.child(
                text(tr(b.search_error.clone()))
                    .font(k.ty.small)
                    .color(k.c.danger.fg)
                    .wrap()
                    .w_full()
                    .px(12.0),
            );
        }
        if !b.searching() && !b.error.is_empty() {
            area = area.child(
                text(tr(b.error.clone()))
                    .font(k.ty.small)
                    .color(k.c.danger.fg)
                    .wrap()
                    .w_full()
                    .px(12.0),
            );
        }
        if b.visible_rows().is_empty() {
            area = area.child(
                col()
                    .w_full()
                    .h(if changes { 40.0 } else { 150.0 })
                    .padding(12.0)
                    .child(
                        text(tr(if b.searching() {
                            "没有匹配的文件"
                        } else if b.pending.is_empty() {
                            "未找到文件"
                        } else {
                            "正在读取文件…"
                        }))
                        .font(k.ty.small)
                        .color(k.c.text_faint),
                    ),
            );
        } else {
            area = area.child(file_rows(s, k));
        }
    }
    if changes {
        area = area.child(
            row()
                .w_full()
                .h(24.0)
                .px(12.0)
                .gap(6.0)
                .center_y()
                .child(
                    text(tr(format!("{} 个更改", b.git.len())))
                        .font(k.ty.ui)
                        .color(k.c.text_faint),
                )
                .child(
                    text(format!("+{}", b.additions))
                        .font(k.ty.mono)
                        .color(status_color("added", k)),
                )
                .child(
                    text(format!("-{}", b.deletions))
                        .font(k.ty.mono)
                        .color(status_color("deleted", k)),
                ),
        );
        let kit = k.clone();
        let list = col()
            .w_full()
            .growth(rune::GrowthSpec::default())
            .key("file-change-rows")
            .virtual_rows(
                b.git.len(),
                24.0,
                |s: &AppState, i| {
                    format!(
                        "change-{}",
                        s.browser.git[i]["filePath"].as_str().unwrap_or("")
                    )
                    .into()
                },
                move |s: &AppState, i| {
                    let value = &s.browser.git[i];
                    let path = value["filePath"].as_str().unwrap_or("").to_owned();
                    let root = normalized(&s.browser.root);
                    let normalized_path = normalized(&path);
                    let relative = if normalized_path.starts_with(&format!("{root}/")) {
                        path.get(s.browser.root.len() + 1..).unwrap_or(&path)
                    } else {
                        &path
                    }
                    .to_owned();
                    row()
                        .w_full()
                        .h(24.0)
                        .px(12.0)
                        .gap(6.0)
                        .center_y()
                        .hover_fill(kit.c.hover)
                        .role("button")
                        .label(relative.clone())
                        .focusable(true)
                        .hit()
                        .on_press(move |s: &mut AppState| {
                            s.open_file_path(path.clone(), None, Some(crate::files::Mode::Diff))
                        })
                        .child(icon(&icons::FILE, 13.0).color(kit.c.text_muted))
                        .child(
                            text(relative.to_owned())
                                .font(kit.ty.ui)
                                .color(kit.c.text_base)
                                .truncate()
                                .grow(1.0)
                                .min_w(0.0),
                        )
                        .child(
                            text(value["code"].as_str().unwrap_or(""))
                                .font(kit.ty.mono)
                                .color(status_color(value["status"].as_str().unwrap_or(""), &kit)),
                        )
                },
            );
        area = area.child(
            col()
                .w_full()
                .h(180.0)
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .child(list),
        );
    }
    area
}
fn status_color(status: &str, k: &Kit) -> rune::Color {
    rune::color::hex(match status {
        "modified" => "#d6a84b",
        "added" | "untracked" => "#4ade80",
        "deleted" | "conflict" => "#f87171",
        "renamed" => "#60a5fa",
        _ => "",
    })
    .unwrap_or(k.c.text_faint)
}
fn file_rows(s: &AppState, k: &Kit) -> El {
    let kit = k.clone();
    let list = col()
        .w_full()
        .growth(rune::GrowthSpec::default())
        .key(if s.browser.searching() {
            "file-search-rows"
        } else {
            "file-rows"
        })
        .virtual_rows(
            s.browser.visible_rows().len(),
            24.0,
            |s: &AppState, i| s.browser.visible_rows()[i].path.clone().into(),
            move |s: &AppState, i| {
                let entry = &s.browser.visible_rows()[i];
                let path = entry.path.clone();
                let mention = path.clone();
                let download = path.clone();
                let directory = entry.directory;
                let status = s.browser.statuses.get(&normalized(&entry.path));
                let mut item = row()
                    .w_full()
                    .h(24.0)
                    .pl(12.0 + entry.depth as f32 * 12.0)
                    .pr(8.0)
                    .gap(6.0)
                    .center_y()
                    .role("button")
                    .label(entry.name.clone())
                    .focusable(true)
                    .hover_group()
                    .hover_fill(kit.c.hover)
                    .hit()
                    .on_press(move |s: &mut AppState| s.browse_entry(path.clone(), directory));
                if directory {
                    item = item.child(
                        text(tr(if s.browser.expanded(&entry.path) {
                            "⌄"
                        } else {
                            "›"
                        }))
                        .font(kit.ty.small)
                        .color(kit.c.text_faint)
                        .w(8.0),
                    );
                }
                item = item
                    .child(
                        icon(
                            if directory {
                                &icons::FOLDER
                            } else {
                                &icons::FILE
                            },
                            13.0,
                        )
                        .color(kit.c.text_muted),
                    )
                    .child(
                        text(entry.name.clone())
                            .font(kit.ty.ui)
                            .color(kit.c.text_base)
                            .truncate()
                            .grow(1.0)
                            .min_w(0.0),
                    );
                if let Some(status) = status {
                    item = item.child(
                        text(status["code"].as_str().unwrap_or(""))
                            .font(kit.ty.mono)
                            .color(status_color(status["status"].as_str().unwrap_or(""), &kit)),
                    );
                } else if directory
                    && s.browser
                        .changed_directories
                        .contains(&normalized(&entry.path))
                {
                    item = item.child(
                        col()
                            .size(5.0, 5.0)
                            .radius(2.5)
                            .fill(status_color("modified", &kit)),
                    );
                }
                item = item.child(
                    tool(
                        &icons::MENTION,
                        "将路径插入聊天",
                        &format!("mention-{}", entry.path),
                        false,
                        move |s, tx| s.mention_path(mention.clone(), directory, tx),
                        &kit,
                    )
                    .group_opacity(0.0, 1.0),
                );
                if !directory {
                    item = item.child(
                        tool(
                            &icons::DOWNLOAD,
                            "下载文件",
                            &format!("download-{}", entry.path),
                            false,
                            move |s, tx| s.download_path(download.clone(), s.selected.clone(), tx),
                            &kit,
                        )
                        .group_opacity(0.0, 1.0),
                    );
                }
                item
            },
        );
    col()
        .w_full()
        .h(180.0)
        .min_h(0.0)
        .scroll(ScrollSpec::default())
        .key("file-tree-scroll")
        .child(list)
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn search_tree_scopes_results_and_preserves_manual_collapses() {
        let mut b = Browser::default();
        b.reset("C:/项目".into());
        b.search_open = true;
        b.query = TextEdit::new("中文");
        b.search_request = 3;
        b.accept(BrowserEvent::Search(
            b.generation,
            2,
            Ok(json!({"matches":[{"path":"stale.txt"}]})),
        ));
        assert!(b.search_rows.is_empty());
        b.accept(BrowserEvent::Search(b.generation,3,Ok(json!({"matches":[{"path":"资料/中文.txt"},{"path":"资料/deep/a.md"},{"path":"../escape"},{"path":"bad\\path"},{"path":"资料","isDir":true}]}))));
        assert_eq!(b.search_rows.len(), 4);
        assert_eq!(b.search_rows.iter().filter(|e| !e.directory).count(), 2);
        assert!(b.search_expanded.contains("C:/项目/资料/deep"));
        b.search_expanded.remove("C:/项目/资料");
        b.search_rows = flatten(&b.root, &b.search_directories, &b.search_expanded);
        assert_eq!(b.search_rows.len(), 1);
        b.query.replace_text("");
        assert!(!b.searching());
    }
    #[test]
    fn git_results_reject_old_refreshes_and_track_changed_parents() {
        let mut b = Browser::default();
        b.reset("C:/项目".into());
        b.git_request = 4;
        let data = json!({"isGitRepository":true,"files":[{"filePath":"C:/项目/资料/中文.txt","code":"M","status":"modified"},{"filePath":"C:/项目/removed.txt","code":"D","status":"deleted"}],"additions":2,"deletions":3});
        b.accept(BrowserEvent::Git(b.generation, 3, Ok(data.clone())));
        assert!(b.git.is_empty());
        b.accept(BrowserEvent::Git(b.generation, 4, Ok(data)));
        assert_eq!(b.git.len(), 2);
        assert!(b.changed_directories.contains(&normalized("C:/项目/资料")));
        assert_eq!(b.statuses[&normalized("C:/项目/removed.txt")]["code"], "D");
        b.accept(BrowserEvent::Git(
            b.generation,
            4,
            Ok(json!({"isGitRepository":false})),
        ));
        assert!(b.git.is_empty());
        assert!(b.statuses.is_empty());
        assert!(b.changed_directories.is_empty());
    }
    #[test]
    #[ignore = "requires PI_NATIVE_FILE_FIXTURE with isolated project and backend runtime"]
    fn native_explorer_backend_round_trip() {
        let root = std::env::var("PI_NATIVE_FILE_FIXTURE").expect("isolated fixture");
        let mut s = AppState::new();
        s.cwd = TextEdit::new(root.clone());
        s.setup(std::sync::Arc::new(|| {}));
        let c = crate::bridge::Client::start().unwrap();
        c.http("/api/cwd/validate", Some(json!({"cwd":root})))
            .unwrap();
        s.client = Some(c.clone());
        fn until(s: &mut AppState, p: impl Fn(&AppState) -> bool) {
            let end = Instant::now() + Duration::from_secs(15);
            loop {
                s.browser_tick(&mut rune::Tx::default());
                s.drain();
                if p(s) {
                    return;
                }
                assert!(
                    Instant::now() < end,
                    "explorer timed out: {} {}",
                    s.browser.error,
                    s.browser.search_error
                );
                std::thread::sleep(Duration::from_millis(20));
            }
        }
        s.reset_browser();
        until(&mut s, |s| {
            !s.browser.rows.is_empty() && !s.browser.git.is_empty()
        });
        assert_eq!(s.browser.git.len(), 1);
        assert_eq!(s.browser.git[0]["code"], "M");
        s.browser.search_open = true;
        s.browser.query = TextEdit::new("正文");
        s.queue_file_search(&mut rune::Tx::default());
        until(&mut s, |s| {
            !s.browser.search_loading && !s.browser.search_rows.is_empty()
        });
        assert!(s.browser.search_rows.iter().any(|e| e.name == "正文.txt"));
        s.browser.query = TextEdit::new("不存在");
        s.queue_file_search(&mut rune::Tx::default());
        until(&mut s, |s| !s.browser.search_loading);
        assert!(s.browser.search_rows.is_empty());
        s.browser.search_open = false;
        s.refresh_browser();
        until(&mut s, |s| s.browser.pending.is_empty());
        assert_eq!(s.browser.git.len(), 1);
        c.shutdown();
    }
    #[test]
    fn directory_results_are_scoped_and_tree_expansion_is_bounded() {
        let mut browser = Browser::default();
        browser.reset("C:/项目".into());
        let g = browser.generation;
        browser.accept(BrowserEvent::Directory(
            g - 1,
            browser.root.clone(),
            Ok(json!({"entries":[{"name":"stale","isDir":false}]})),
        ));
        assert!(browser.rows.is_empty());
        browser.accept(BrowserEvent::Directory(g,browser.root.clone(),Ok(json!({"entries":[{"name":"目录","isDir":true},{"name":"a.md","isDir":false},{"name":"../escape","isDir":false}]}))));
        assert_eq!(browser.rows.len(), 2);
        browser.expanded.insert("C:/项目/目录".into());
        browser.accept(BrowserEvent::Directory(
            g,
            "C:/项目/目录".into(),
            Ok(json!({"entries":[{"name":"中文.txt","isDir":false}]})),
        ));
        assert_eq!(browser.rows[1].depth, 1);
        assert_eq!(browser.rows[1].name, "中文.txt");
        browser.expanded.clear();
        browser.rebuild();
        assert_eq!(browser.rows.len(), 2);
    }
}
