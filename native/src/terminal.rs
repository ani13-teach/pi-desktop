use crate::{
    bridge::{Client, decode},
    events::EventDecoder,
    state::{AppState, Emitter, Event},
};
use alacritty_terminal::{
    Term,
    event::{Event as VtEvent, EventListener, WindowSize},
    grid::{Dimensions, Scroll},
    index::{Column, Line, Point},
    term::{Config, TermMode},
    vte::ansi::{Color as VtColor, NamedColor, Processor, Rgb},
};
use rune::{Key, KeyEvent, TextEdit};
use serde_json::{Value, json};
use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::Duration,
};

pub const CELL_W: f32 = 7.8;
pub const CELL_H: f32 = 16.25;
const MAX_INPUT: usize = 32 * 1024;
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Status {
    Connecting,
    Ready,
    Exited,
    Error,
    Closing,
}
#[derive(Clone, Copy)]
pub struct Size {
    pub cols: usize,
    pub rows: usize,
}
impl Dimensions for Size {
    fn total_lines(&self) -> usize {
        self.rows
    }
    fn screen_lines(&self) -> usize {
        self.rows
    }
    fn columns(&self) -> usize {
        self.cols
    }
}
#[derive(Clone, Default)]
pub struct Responses(Arc<Mutex<Vec<VtEvent>>>);
impl EventListener for Responses {
    fn send_event(&self, event: VtEvent) {
        let mut q = self.0.lock().unwrap();
        if q.len() < 128 {
            q.push(event);
        }
    }
}
pub struct Screen {
    pub term: Term<Responses>,
    parser: Processor,
    pub size: Size,
    responses: Responses,
}
impl Screen {
    pub fn new(cols: usize, rows: usize) -> Self {
        let size = Size { cols, rows };
        let responses = Responses::default();
        Self {
            term: Term::new(
                Config {
                    scrolling_history: 8000,
                    ..Config::default()
                },
                &size,
                responses.clone(),
            ),
            parser: Processor::new(),
            size,
            responses,
        }
    }
    pub fn reset(&mut self) {
        *self = Self::new(self.size.cols, self.size.rows);
    }
    pub fn feed(&mut self, bytes: &[u8]) -> Vec<String> {
        self.parser.advance(&mut self.term, bytes);
        let events = std::mem::take(&mut *self.responses.0.lock().unwrap());
        events
            .into_iter()
            .filter_map(|event| match event {
                VtEvent::PtyWrite(text) => Some(text),
                VtEvent::TextAreaSizeRequest(format) => Some(format(WindowSize {
                    num_lines: self.size.rows as u16,
                    num_cols: self.size.cols as u16,
                    cell_width: CELL_W.round() as u16,
                    cell_height: CELL_H.round() as u16,
                })),
                VtEvent::ColorRequest(index, format) => Some(format(palette(index))),
                _ => None,
            })
            .collect()
    }
    pub fn resize(&mut self, size: Size) {
        self.size = size;
        self.term.resize(size);
    }
    pub fn point(&self, x: f32, y: f32) -> Point {
        let offset = self.term.grid().display_offset() as i32;
        Point::new(
            Line((y / CELL_H).floor().max(0.0) as i32 - offset),
            Column(((x / CELL_W).floor().max(0.0) as usize).min(self.size.cols - 1)),
        )
    }
    #[cfg(test)]
    pub fn text(&self) -> String {
        let mut out = String::new();
        for row in 0..self.size.rows {
            for col in 0..self.size.cols {
                let cell = &self.term.grid()[Line(row as i32)][Column(col)];
                if !cell
                    .flags
                    .contains(alacritty_terminal::term::cell::Flags::WIDE_CHAR_SPACER)
                {
                    out.push(cell.c);
                }
            }
            out.push('\n');
        }
        out
    }
}
pub enum Command {
    Input(String),
    Resize(Size),
}
pub struct Tab {
    pub id: String,
    pub cwd: String,
    pub status: Status,
    pub error: String,
    pub exit_code: Option<i64>,
    pub screen: Screen,
    pub input: TextEdit,
    pub offset: Option<u64>,
    writer: Option<mpsc::SyncSender<Command>>,
    writer_thread: Option<thread::JoinHandle<()>>,
    stop: Arc<AtomicBool>,
    pub selecting: bool,
    pub stream_id: String,
    connection: u64,
}
impl Tab {
    pub fn new(id: String, cwd: String) -> Self {
        Self {
            id,
            cwd,
            status: Status::Connecting,
            error: String::new(),
            exit_code: None,
            screen: Screen::new(80, 24),
            input: TextEdit::new(""),
            offset: None,
            writer: None,
            writer_thread: None,
            stop: Arc::new(AtomicBool::new(false)),
            selecting: false,
            stream_id: String::new(),
            connection: 0,
        }
    }
    pub fn send(&mut self, command: Command) {
        if self.status != Status::Ready {
            return;
        }
        if self
            .writer
            .as_ref()
            .is_none_or(|tx| tx.try_send(command).is_err())
        {
            self.status = Status::Error;
            self.error = "终端输入队列已满或连接已关闭，请重新连接".into();
            self.stop.store(true, Ordering::Relaxed);
        }
    }
}
impl Drop for Tab {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}
pub struct Workspace {
    pub tabs: Vec<Tab>,
    pub active: Option<String>,
    pub open: bool,
    pub width: f32,
    pub drag_origin: f32,
    pub viewport: [f32; 2],
    pub cursor_on: bool,
}
impl Default for Workspace {
    fn default() -> Self {
        Self {
            tabs: vec![],
            active: None,
            open: false,
            width: 560.0,
            drag_origin: 560.0,
            viewport: [1100.0, 650.0],
            cursor_on: true,
        }
    }
}
impl Workspace {
    pub fn active(&self) -> Option<&Tab> {
        self.active
            .as_ref()
            .and_then(|id| self.tabs.iter().find(|t| &t.id == id))
    }
    pub fn active_mut(&mut self) -> Option<&mut Tab> {
        self.active
            .as_ref()
            .and_then(|id| self.tabs.iter_mut().find(|t| &t.id == id))
    }
}
pub enum TerminalEvent {
    Ready(String),
    Connecting(String),
    Data(String, Value),
    Error(String, String),
    Closed(String, bool, Result<(), String>),
}
fn request(c: &Client, method: &str, url: &str, body: Option<Value>) -> Result<Value, String> {
    c.http_method_timeout(method, url, body, Duration::from_secs(15))
}
fn writer(
    c: Arc<Client>,
    e: Emitter,
    id: String,
    stop: Arc<AtomicBool>,
    rx: mpsc::Receiver<Command>,
    stream_id: String,
) {
    for command in rx {
        if stop.load(Ordering::Relaxed) {
            break;
        }
        let body = match command {
            Command::Input(data) => json!({"type":"input","data":data}),
            Command::Resize(size) => json!({"type":"resize","cols":size.cols,"rows":size.rows}),
        };
        if let Err(error) = request(&c, "POST", &format!("/api/terminal/{id}"), Some(body)) {
            stop.store(true, Ordering::Relaxed);
            e.send(Event::Terminal(TerminalEvent::Error(
                stream_id.clone(),
                error,
            )));
            break;
        }
    }
}
fn stream_is_final(response:&Value)->bool{let status=response["status"].as_u64().unwrap_or(0);status==204||(400..500).contains(&status)||((200..300).contains(&status)&&!response["headers"].as_array().into_iter().flatten().any(|header|header[0].as_str().is_some_and(|name|name.eq_ignore_ascii_case("content-type"))&&header[1].as_str().is_some_and(|value|value.to_ascii_lowercase().contains("text/event-stream"))))}
fn stream(
    c: Arc<Client>,
    e: Emitter,
    id: String,
    stop: Arc<AtomicBool>,
    mut offset: Option<u64>,
    stream_id: String,
) {
    while !stop.load(Ordering::Relaxed) {
        let url = format!(
            "/api/terminal/{id}/events{}",
            offset.map(|o| format!("?after={o}")).unwrap_or_default()
        );
        let result = (|| -> Result<bool, String> {
            let response = c.call(
                "http.request",
                json!({"method":"GET","url":url,"streamId":stream_id,"headers":{"accept":"text/event-stream"}}),
            )?;
            if stream_is_final(&response){e.send(Event::Terminal(TerminalEvent::Error(stream_id.clone(),"终端已关闭或连接失败".into())));return Ok(true);}
            if response["status"] != 200 {
                return Err("终端已关闭或连接失败".into());
            }
            if stop.load(Ordering::Relaxed) {
                c.cancel_stream(&stream_id);
                return Ok(true);
            }
            e.send(Event::Terminal(TerminalEvent::Ready(stream_id.clone())));
            let mut decoder = EventDecoder::default();
            loop {
                let chunk = c.call("http.pull", json!({"streamId":stream_id}))?;
                if stop.load(Ordering::Relaxed) {
                    return Ok(true);
                }
                let bytes = if chunk["chunkBase64"].is_string() {
                    decode(&chunk["chunkBase64"])?
                } else {
                    Vec::new()
                };
                for event in decoder.push(&bytes)? {
                    if event["type"] == "output" {
                        offset = event["offset"].as_u64();
                    }
                    let exited = event["type"] == "exit" || event["type"] == "closed";
                    e.send(Event::Terminal(TerminalEvent::Data(
                        stream_id.clone(),
                        event,
                    )));
                    if exited {
                        return Ok(true);
                    }
                }
                if chunk["done"] == true {
                    decoder.finish()?;
                    return Ok(false);
                }
            }
        })();
        c.cancel_stream(&stream_id);
        if stop.load(Ordering::Relaxed) {
            break;
        }
        if matches!(result,Ok(true)){break;}
        e.send(Event::Terminal(TerminalEvent::Connecting(
            stream_id.clone(),
        )));
        for _ in 0..20{if stop.load(Ordering::Relaxed){return;}thread::sleep(Duration::from_millis(50));}
    }
}
impl AppState {
    pub fn terminal_tick(&mut self, time: f64, tx: &mut rune::Tx) -> bool {
        let active = self.workspace.open
            && self
                .workspace
                .active()
                .is_some_and(|t| t.status == Status::Ready)
            && tx.focus_within("terminal-input");
        let visible = !active || ((time / 0.6).floor() as u64).is_multiple_of(2);
        if active {
            tx.wake_after(Duration::from_millis(600));
        }
        let changed = self.workspace.cursor_on != visible;
        self.workspace.cursor_on = visible;
        changed
    }
    pub fn open_terminal(&mut self) {
        let cwd = self.cwd.text.clone();
        if let Some(tab) = self.workspace.tabs.iter().find(|t| t.cwd == cwd) {
            let id = tab.id.clone();
            self.select_workspace_tab(id);
            return;
        }
        if self.client.is_none() {
            self.notice = "后台尚未连接".into();
            return;
        }
        let mut bytes = [0u8; 16];
        if let Err(e) = getrandom::fill(&mut bytes) {
            self.notice = e.to_string();
            return;
        }
        let id = bytes.iter().map(|v| format!("{v:02x}")).collect::<String>();
        self.workspace.tabs.push(Tab::new(id.clone(), cwd));
        self.select_workspace_tab(id.clone());
        self.connect_terminal(id, false);
    }
    pub fn connect_terminal(&mut self, id: String, restored: bool) {
        let (Some(c), Some(e)) = (self.client.clone(), self.emitter.clone()) else {
            return;
        };
        let Some(tab) = self.workspace.tabs.iter_mut().find(|t| t.id == id) else {
            return;
        };
        tab.stop.store(true, Ordering::Relaxed);
        tab.writer.take();
        let previous_stream = tab.stream_id.clone();
        tab.connection += 1;
        tab.stream_id = format!("native-terminal-{id}-{}", tab.connection);
        let stream_id = tab.stream_id.clone();
        tab.status = Status::Connecting;
        tab.error.clear();
        tab.stop = Arc::new(AtomicBool::new(false));
        let stop = tab.stop.clone();
        let (tx, rx) = mpsc::sync_channel(64);
        tab.writer = Some(tx);
        let cwd = tab.cwd.clone();
        let size = tab.screen.size;
        let offset = tab.offset;
        tab.writer_thread = Some(thread::spawn(move || {
            if !previous_stream.is_empty() {
                c.cancel_stream(&previous_stream);
            }
            let started = if restored {
                request(&c, "GET", &format!("/api/terminal/{id}"), None)
            } else {
                request(
                    &c,
                    "POST",
                    "/api/terminal",
                    Some(json!({"id":id,"cwd":cwd,"cols":size.cols,"rows":size.rows})),
                )
            };
            if let Err(error) = started {
                e.send(Event::Terminal(TerminalEvent::Error(stream_id, error)));
                return;
            }
            if stop.load(Ordering::Relaxed) {
                let _ = request(&c, "DELETE", &format!("/api/terminal/{id}"), None);
                return;
            }
            let (sc, se, si, ss) = (c.clone(), e.clone(), id.clone(), stop.clone());
            let stream_key = stream_id.clone();
            thread::spawn(move || stream(sc, se, si, ss, offset, stream_key));
            writer(c, e, id, stop, rx, stream_id);
        }));
    }
    pub fn close_terminal(&mut self, id: String, restart: bool) {
        let Some(tab) = self.workspace.tabs.iter_mut().find(|t| t.id == id) else {
            return;
        };
        if tab.status == Status::Closing {
            return;
        }
        tab.status = Status::Closing;
        tab.stop.store(true, Ordering::Relaxed);
        tab.writer.take();
        let handle = tab.writer_thread.take();
        let stream_id = tab.stream_id.clone();
        self.worker(move |c, e| {
            c.cancel_stream(&stream_id);
            if let Some(handle) = handle {
                let _ = handle.join();
            }
            let result = request(&c, "DELETE", &format!("/api/terminal/{id}"), None).map(|_| ());
            e.send(Event::Terminal(TerminalEvent::Closed(id, restart, result)));
        });
    }
    pub fn terminal_event(&mut self, event: TerminalEvent) {
        match event {
            TerminalEvent::Closed(id, restart, result) => {
                if let Err(error) = result {
                    if let Some(t) = self.workspace.tabs.iter_mut().find(|t| t.id == id) {
                        t.status = Status::Error;
                        t.error = error;
                    }
                    return;
                }
                let cwd = self
                    .workspace
                    .tabs
                    .iter()
                    .find(|t| t.id == id)
                    .map(|t| t.cwd.clone());
                self.workspace.tabs.retain(|t| t.id != id);
                if self.workspace.active.as_ref() == Some(&id) {
                    self.workspace.active = self.workspace.tabs.last().map(|t| t.id.clone());
                }
                if restart {
                    if let Some(cwd) = cwd {
                        let previous = self.cwd.clone();
                        self.cwd = TextEdit::new(cwd);
                        self.open_terminal();
                        self.cwd = previous;
                    }
                } else if self.workspace.active.is_none() {
                    if let Some(id) = self.files.tabs.last().map(|t| t.id.clone()) {
                        self.select_workspace_tab(id);
                    } else {
                        self.workspace.open = false;
                    }
                }
            }
            TerminalEvent::Ready(id) => {
                if let Some(t) = self.workspace.tabs.iter_mut().find(|t| t.stream_id == id) {
                    if t.status != Status::Closing {
                        t.status = Status::Ready;
                        t.error.clear();
                        t.send(Command::Resize(t.screen.size));
                    }
                }
            }
            TerminalEvent::Connecting(id) => {
                if let Some(t) = self.workspace.tabs.iter_mut().find(|t| t.stream_id == id) {
                    if t.status != Status::Closing {
                        t.status = Status::Connecting;
                    }
                }
            }
            TerminalEvent::Error(id, error) => {
                if let Some(t) = self.workspace.tabs.iter_mut().find(|t| t.stream_id == id) {
                    if t.status != Status::Closing {
                        t.status = Status::Error;
                        t.error = error;
                    }
                }
            }
            TerminalEvent::Data(id, event) => {
                if let Some(t) = self.workspace.tabs.iter_mut().find(|t| t.stream_id == id) {
                    if t.status == Status::Closing {
                        return;
                    }
                    if event["type"] == "output" {
                        let offset = event["offset"].as_u64().unwrap_or(0);
                        if event["reset"] == true {
                            t.screen.reset();
                        } else if t.offset.is_some_and(|o| offset <= o) {
                            return;
                        }
                        for response in t
                            .screen
                            .feed(event["data"].as_str().unwrap_or("").as_bytes())
                        {
                            t.send(Command::Input(response));
                        }
                        t.offset = Some(offset);
                    } else {
                        t.status = Status::Exited;
                        t.exit_code = event["exitCode"].as_i64();
                    }
                }
            }
        }
    }
    pub fn terminal_write(&mut self, data: String, paste: bool) {
        if let Some(tab) = self.workspace.active_mut() {
            tab.screen.term.selection = None;
            tab.screen.term.scroll_display(Scroll::Bottom);
            let text = if paste {
                paste_bytes(&data,tab.screen.term.mode().contains(TermMode::BRACKETED_PASTE))
            } else {
                data
            };
            let mut start = 0;
            while start < text.len() {
                let mut end = (start + MAX_INPUT).min(text.len());
                while !text.is_char_boundary(end) {
                    end -= 1;
                }
                tab.send(Command::Input(text[start..end].into()));
                start = end;
            }
        }
    }
    pub fn terminal_resize(&mut self, w: f32, h: f32) {
        if let Some(tab) = self.workspace.active_mut() {
            let size = Size {
                cols: ((w / CELL_W).floor() as usize).clamp(2, 1000),
                rows: ((h / CELL_H).floor() as usize).clamp(2, 1000),
            };
            if tab.screen.size.cols != size.cols || tab.screen.size.rows != size.rows {
                tab.screen.resize(size);
                tab.send(Command::Resize(size));
            }
        }
    }
    pub fn hide_workspace(&mut self) {
        self.workspace.open = false;
        self.suspend_file();
    }
    pub fn toggle_workspace(&mut self) {
        if self.workspace.open {
            self.hide_workspace();
        } else {
            self.workspace.open = true;
            if let Some(id) = self.workspace.active.clone() {
                self.select_workspace_tab(id);
            }
        }
    }
}
pub fn paste_bytes(data:&str,bracketed:bool)->String{let text=data.replace("\r\n","\r").replace('\n',"\r");if bracketed{format!("\x1b[200~{text}\x1b[201~")}else{text}}

pub fn mouse_bytes(
    mode: TermMode,
    code: u8,
    x: usize,
    y: usize,
    released: bool,
    mods: rune::Mods,
) -> Option<String> {
    if mods.shift || !mode.intersects(TermMode::MOUSE_MODE) {
        return None;
    }
    let code = code + if mods.alt { 8 } else { 0 } + if mods.ctrl { 16 } else { 0 };
    if mode.contains(TermMode::SGR_MOUSE) {
        Some(format!(
            "\x1b[<{code};{};{}{}",
            x + 1,
            y + 1,
            if released { 'm' } else { 'M' }
        ))
    } else if x < 223 && y < 223 {
        Some(format!(
            "\x1b[M{}{}{}",
            char::from(32 + if released { 3 } else { code }),
            char::from(33 + x as u8),
            char::from(33 + y as u8)
        ))
    } else {
        None
    }
}
pub fn key_bytes(key: &KeyEvent, mode: TermMode) -> Option<String> {
    let m = key.mods;
    let modifier = 1 + u8::from(m.shift) + 2 * u8::from(m.alt) + 4 * u8::from(m.ctrl || m.cmd);
    let arrow = |c: char| {
        if modifier > 1 {
            format!("\x1b[1;{modifier}{c}")
        } else if mode.contains(TermMode::APP_CURSOR) {
            format!("\x1bO{c}")
        } else {
            format!("\x1b[{c}")
        }
    };
    let tilde = |n: u8| {
        if modifier > 1 {
            format!("\x1b[{n};{modifier}~")
        } else {
            format!("\x1b[{n}~")
        }
    };
    Some(match &key.key {
        Key::Command(c) if c.eq_ignore_ascii_case(&'v') => return None,
        Key::Command(c) => {
            let c = c.to_ascii_uppercase() as u32;
            if (64..=95).contains(&c) {
                char::from_u32(c - 64)?.to_string()
            } else if c == 32 {
                "\0".into()
            } else {
                return None;
            }
        }
        Key::Enter => "\r".into(),
        Key::Backspace => {
            if m.ctrl {
                "\x08".into()
            } else {
                "\x7f".into()
            }
        }
        Key::Tab => {
            if m.shift {
                "\x1b[Z".into()
            } else {
                "\t".into()
            }
        }
        Key::Escape => "\x1b".into(),
        Key::Up => arrow('A'),
        Key::Down => arrow('B'),
        Key::Right => arrow('C'),
        Key::Left => arrow('D'),
        Key::Home => arrow('H'),
        Key::End => arrow('F'),
        Key::Delete => tilde(3),
        Key::PageUp => tilde(5),
        Key::PageDown => tilde(6),
        Key::Insert => tilde(2),
        Key::Function(n) => match *n {
            1..=4 if modifier == 1 => format!("\x1bO{}", char::from(b'P' + n - 1)),
            1..=4 => arrow(char::from(b'P' + n - 1)),
            5..=12 => tilde([15, 17, 18, 19, 20, 21, 23, 24][(n - 5) as usize]),
            _ => return None,
        },
        Key::Text(text) if m.alt => format!("\x1b{text}"),
        _ => return None,
    })
}
const COLORS: [u32; 16] = [
    0x1d222b, 0xf87171, 0x4ade80, 0xfacc15, 0x60a5fa, 0xc084fc, 0x22d3ee, 0xe5e7eb, 0x6b7280,
    0xfca5a5, 0x86efac, 0xfde047, 0x93c5fd, 0xd8b4fe, 0x67e8f9, 0xffffff,
];
pub fn palette(index: usize) -> Rgb {
    let value = if index < 16 {
        COLORS[index]
    } else if index < 232 {
        let n = index - 16;
        let component = |v: usize| if v == 0 { 0 } else { 55 + v as u32 * 40 };
        component(n / 36) << 16 | component(n / 6 % 6) << 8 | component(n % 6)
    } else if index < 256 {
        let c = 8 + (index as u32 - 232) * 10;
        c << 16 | c << 8 | c
    } else if index == NamedColor::Background as usize {
        0x111318
    } else if index == NamedColor::Cursor as usize {
        0x60a5fa
    } else {
        0xd7dce5
    };
    Rgb {
        r: (value >> 16) as u8,
        g: (value >> 8) as u8,
        b: value as u8,
    }
}
pub fn color(value: VtColor, screen: &Screen) -> rune::Color {
    let rgb = match value {
        VtColor::Spec(v) => v,
        VtColor::Indexed(i) => {
            screen.term.colors()[i as usize].unwrap_or_else(|| palette(i as usize))
        }
        VtColor::Named(n) => screen.term.colors()[n].unwrap_or_else(|| palette(n as usize)),
    };
    rune::Color {
        r: rune::color::srgb_decode(rgb.r as f32 / 255.0),
        g: rune::color::srgb_decode(rgb.g as f32 / 255.0),
        b: rune::color::srgb_decode(rgb.b as f32 / 255.0),
        a: 1.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn terminal_ime_preedit_confirm_cancel_and_unicode_commit_are_sent_once(){
        for width in [900.0,1100.0]{
            let mut state=AppState::new();state.setup(Arc::new(||{}));state.phase=crate::state::Phase::Idle;state.cwd=TextEdit::new(r"C:\fixture");
            let (writer,reader)=mpsc::sync_channel(64);let mut tab=Tab::new("ime-fixture".into(),r"C:\fixture".into());tab.status=Status::Ready;tab.writer=Some(writer);
            state.workspace.tabs.push(tab);state.workspace.active=Some("ime-fixture".into());state.workspace.open=true;
            let mut runtime=rune::Runtime::new(state,crate::view::view,(width,650.0),rune::Env::new(false,1.0));
            for _ in 0..5{runtime.frame(1.0/60.0);}runtime.update(|_,tx|tx.focus("terminal-input",false));runtime.frame(0.0);
            let collect=||reader.try_iter().filter_map(|command|match command{Command::Input(value)=>Some(value),_=>None}).collect::<Vec<_>>();assert!(collect().is_empty());
            runtime.ime(rune::Ime::Preedit("zhongwen".into(),Some((8,8)),vec![]));runtime.frame(0.0);assert!(runtime.state.workspace.active().unwrap().input.is_composing());assert!(collect().is_empty());
            runtime.key(KeyEvent{key:Key::Enter,mods:Default::default()});runtime.frame(0.0);runtime.key_up(KeyEvent{key:Key::Enter,mods:Default::default()});assert!(collect().is_empty());
            runtime.ime(rune::Ime::Commit("中文🙂".into()));for _ in 0..3{runtime.frame(1.0/60.0);}assert_eq!(collect(),vec!["中文🙂"]);assert!(runtime.state.workspace.active().unwrap().input.text.is_empty());assert_eq!(runtime.presented_focus_key().as_deref(),Some("terminal-input"));
            for value in ["a","b","中"]{runtime.key(KeyEvent{key:Key::Text(value.into()),mods:Default::default()});runtime.frame(0.0);runtime.key_up(KeyEvent{key:Key::Text(value.into()),mods:Default::default()});assert_eq!(collect(),vec![value]);assert_eq!(runtime.presented_focus_key().as_deref(),Some("terminal-input"));}
            runtime.ime(rune::Ime::Preedit("cancel".into(),Some((6,6)),vec![]));runtime.frame(0.0);runtime.key(KeyEvent{key:Key::Escape,mods:Default::default()});runtime.frame(0.0);assert!(collect().is_empty());
            runtime.ime(rune::Ime::Preedit("".into(),None,vec![]));runtime.frame(0.0);runtime.key_up(KeyEvent{key:Key::Escape,mods:Default::default()});assert!(!runtime.state.workspace.active().unwrap().input.is_composing());assert!(collect().is_empty());assert_eq!(runtime.state.workspace.active().unwrap().status,Status::Ready);assert_eq!(runtime.presented_focus_key().as_deref(),Some("terminal-input"));
            runtime.key(KeyEvent{key:Key::Enter,mods:Default::default()});for _ in 0..3{runtime.frame(1.0/60.0);}assert_eq!(collect(),vec!["\r"],"width={width}, focus={:?}, open={}",runtime.presented_focus_key(),runtime.state.workspace.open);
        }
    }
    #[test]
    fn paste_matches_original_xterm_newlines_and_preserves_escape(){assert_eq!(paste_bytes("中文\r\nsecond\n\x1bTEXT",true),"\x1b[200~中文\rsecond\r\x1bTEXT\x1b[201~");assert_eq!(paste_bytes("\r\n\n\r\x1b",false),"\r\r\r\x1b");assert_eq!(paste_bytes("",true),"\x1b[200~\x1b[201~");}
    #[test]
    fn terminal_stream_follows_original_eventsource_retry_boundary(){for status in [204,400,401,403,404,410,429]{assert!(stream_is_final(&json!({"status":status,"headers":[["content-type","text/event-stream"]]})));}for status in [0,301,500,502,503]{assert!(!stream_is_final(&json!({"status":status,"headers":[]})));}assert!(!stream_is_final(&json!({"status":200,"headers":[["Content-Type","text/event-stream; charset=utf-8"]]})));assert!(stream_is_final(&json!({"status":200,"headers":[["content-type","application/json"]]})));}
    #[test]
    fn ansi_grid_handles_unicode_cursor_colors_and_alternate_screen() {
        let mut s = Screen::new(40, 10);
        for byte in "中文 é\x1b[31mRED\x1b[0m".as_bytes() {
            s.feed(&[*byte]);
        }
        assert!(s.text().contains("中文 eRED"));
        assert_eq!(
            s.term.grid()[Line(0)][Column(5)].zerowidth(),
            Some(&['́'][..])
        );
        assert_eq!(
            s.term.grid()[Line(0)][Column(6)].fg,
            VtColor::Named(NamedColor::Red)
        );
        s.feed(b"\x1b[2;3HXY");
        assert_eq!(s.term.grid()[Line(1)][Column(2)].c, 'X');
        s.feed(b"\x1b[?1049hALT");
        assert!(s.term.mode().contains(TermMode::ALT_SCREEN));
        s.feed(b"\x1b[?1049l");
        assert!(s.text().contains("中文"));
        assert!(s.feed(b"\x1b[6n").iter().any(|v| v.ends_with('R')));
        s.resize(Size { cols: 20, rows: 5 });
        assert_eq!(s.size.cols, 20);
    }
    #[test]
    fn input_matches_terminal_control_and_application_modes() {
        let key = |key, mods| KeyEvent { key, mods };
        assert_eq!(
            key_bytes(&key(Key::Enter, Default::default()), TermMode::empty()),
            Some("\r".into())
        );
        assert_eq!(
            key_bytes(&key(Key::Up, Default::default()), TermMode::APP_CURSOR),
            Some("\x1bOA".into())
        );
        assert_eq!(
            key_bytes(
                &key(
                    Key::Left,
                    rune::Mods {
                        ctrl: true,
                        ..Default::default()
                    }
                ),
                TermMode::empty()
            ),
            Some("\x1b[1;5D".into())
        );
        assert_eq!(
            key_bytes(
                &key(Key::Command('c'), Default::default()),
                TermMode::empty()
            ),
            Some("\x03".into())
        );
        assert_eq!(
            key_bytes(
                &key(Key::Command('v'), Default::default()),
                TermMode::empty()
            ),
            None
        );
    }
    #[test]
    fn terminal_output_deduplicates_offsets_and_rejects_previous_connection() {
        let mut state = AppState::new();
        let mut tab = Tab::new("fixture".into(), "C:/test".into());
        tab.stream_id = "stream-2".into();
        state.workspace.tabs.push(tab);
        state.terminal_event(TerminalEvent::Data(
            "stream-1".into(),
            json!({"type":"output","data":"STALE","offset":10}),
        ));
        state.terminal_event(TerminalEvent::Data(
            "stream-2".into(),
            json!({"type":"output","data":"OK","offset":2}),
        ));
        state.terminal_event(TerminalEvent::Data(
            "stream-2".into(),
            json!({"type":"output","data":"DUPLICATE","offset":2}),
        ));
        assert!(state.workspace.tabs[0].screen.text().contains("OK"));
        assert!(!state.workspace.tabs[0].screen.text().contains("STALE"));
        assert!(!state.workspace.tabs[0].screen.text().contains("DUPLICATE"));
    }
}
