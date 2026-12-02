use crate::bridge::{Client, encode_path};
use rune::{TextEdit, Waker};
use serde_json::{Value, json};
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
};

#[derive(Clone)]
pub struct Emitter {
    pub tx: mpsc::SyncSender<Event>,
    pub wake: Waker,
    stream: Option<u64>,
}
impl Emitter {
    pub fn for_stream(mut self, generation: u64) -> Self {
        self.stream = Some(generation);
        self
    }
    pub fn send(&self, event: Event) {
        let event = if let Some(generation) = self.stream {
            Event::Stream(generation, Box::new(event))
        } else {
            event
        };
        if self.tx.send(event).is_ok() {
            (self.wake)();
        }
    }
}

pub enum Event {
    Stream(u64, Box<Event>),
    IdleHistory(u64, Box<Event>),
    StreamChecked(crate::chat_stream::Checked),
    SessionActivity(crate::session_activity::Changed),
    HistoryPage(crate::chat_history::Page),
    QuestionDirectory(crate::chat_minimap::Directory),
    Boot(Result<(Arc<Client>, Value, Value, crate::preferences::Loaded), String>),
    Loaded(u64, Result<Value, String>),
    Sessions(Result<Value, String>),
    Started(u64, String),
    StartupUpdated(u64, u64, Result<String, String>),
    ThinkingChanged(u64, String, Result<Value, String>),
    Agent(u64, Value),
    Failed(u64, String),
    Finished(u64),
    Models(u64, String, Result<Value, String>),
    Browser(crate::browser::BrowserEvent),
    File(crate::files::FileEvent),
    Preview(u64, Value),
    Upload(crate::uploads::UploadEvent),
    Attachment(crate::attachments::AttachmentEvent),
    General(crate::general::Saved),
    Thought(crate::thoughts::Loaded),
    QuoteForked(crate::quotes::Forked),
    MessageAction(crate::message_actions::Done),
    MessageTimes(u64, Result<serde_json::Value, String>),
    NavigationSaved(u64, Result<(), String>),
    Maintenance(crate::maintenance::MaintenanceEvent),
    Settings(crate::settings::SettingsEvent),
    Plugin(crate::plugins::Changed),
    Skill(crate::skills::Changed),
    AgentSettings(crate::agents::Changed),
    AgentRuntime(crate::agent_runtime::Done),
    ModelFavoritesSaved(u64, Result<(), String>),
    ModelSwitched(u64, Result<Value, String>),
    ModelsConfig(crate::models_config::Done),
    Mcp(crate::mcp_runtime::Done),
    Automode(crate::automode_runtime::Done),
    Composer(crate::composer::Done),
    Slash(crate::slash::Changed),
    Queue(crate::queue::Done),
    QueueSubmitted(crate::queue::Submitted),
    ToolPreset(crate::tool_presets::Changed),
    SystemInfo(crate::system_info::Done),
    SoundSaved(u64, Result<(), String>),
    ChatCommand(crate::chat_commands::Changed),
    SessionInfo(crate::session_info::Done),
    MessageMetadata(crate::message_metadata::Done),
    ToolDisplay(crate::tool_calls::Done),
    Linked(crate::linked_files::Done),
    ChatLink(crate::chat_links::Done),
    Markdown(crate::markdown_display::Done),
    MarkdownImage(crate::markdown_images::Done),
    MarkdownImageWanted(crate::markdown_images::Wanted),
    ToolMedia(crate::tool_media::Done),
    TraySleep(crate::tray::SleepCheck),
    Worktrees(crate::worktrees::Done),
    Projects(crate::projects::Done),
    SessionSearch(crate::session_search::Done),
    Sidebar(crate::session_sidebar::Done),
    Branches(crate::branches::Done),
    Family(crate::agent_family::Done),
    ChatTrust(crate::chat_trust::Done),
    Shell(crate::chat_shell::Done),
    RunFeedback(crate::run_feedback::Done),
    ExtensionStatus(crate::extension_status::Done),
    ExtensionWidgets(crate::extension_widgets::Done),
    Grill(crate::grill::Done),
    CustomUi(crate::custom_ui::Done),
    AuthModels(crate::auth_models::Done),
    AuthLogin(crate::auth_login::LoginEvent),
    ModelDiagnostic(crate::model_diagnostics::Done),
    ProviderUsage(crate::provider_usage::Done),
    Terminal(crate::terminal::TerminalEvent),
    Answered(String, String, Result<Value, String>),
}

#[derive(PartialEq)]
pub enum Phase {
    Loading,
    Idle,
    Running,
}

pub struct AppState {
    pub tray: crate::tray::Lifecycle,
    pub worktrees:crate::worktrees::Worktrees,
    pub projects:crate::projects::Projects,
    pub client: Option<Arc<Client>>,
    pub emitter: Option<Emitter>,
    pub rx: mpsc::Receiver<Event>,
    tx: mpsc::SyncSender<Event>,
    pub sessions: Vec<Value>,
    pub sessions_version:u64,
    pub messages: Vec<Value>,
    pub entry_ids: Vec<String>,
    pub active_leaf: Option<String>,
    pub thoughts: crate::thoughts::Thoughts,
    pub quote: crate::quotes::Quote,
    pub actions: crate::message_actions::Actions,
    pub process_open: std::collections::HashMap<String, bool>,
    pub selected: String,
    pub revision: u64,
    pub phase: Phase,
    pub notice: String,
    pub notices: crate::notices::Notices,
    pub cwd: TextEdit,
    pub draft: TextEdit,
    pub composer: crate::composer::Composer,
    pub slash: crate::slash::Slash,
    pub queue: crate::queue::Queue,
    pub stream: crate::chat_stream::Stream,
    pub activity: crate::session_activity::Activity,
    pub startup: crate::session_startup::Startup,
    pub commands: crate::chat_commands::Commands,
    pub shell: crate::chat_shell::Shell,
    pub session_info: crate::session_info::SessionInfo,
    pub metadata:crate::message_metadata::Metadata,
    pub tool_cards:crate::tool_calls::Tools,
    pub links:crate::linked_files::Links,
    pub chat_links:crate::chat_links::ChatLinks,
    pub math:rune_kit::math::Client,
    pub documents:crate::markdown_display::Documents,
    pub markdown_pictures:crate::markdown_images::Pictures,
    pub feedback:crate::run_feedback::Feedback,
    pub drafts: std::collections::HashMap<String, TextEdit>,
    pub image_drafts: std::collections::HashMap<String, Vec<crate::attachments::Attachment>>,
    pub models: Vec<Value>,
    pub model_index: usize,
    pub thinking: String,
    pub thinking_pins: Value,
    pub thinking_levels: Value,
    pub thinking_maps: Value,
    pub thinking_open: bool,
    pub tools: crate::tool_presets::Tools,
    pub inspection: crate::system_info::Inspection,
    pub audio: crate::audio::Audio,
    pub dialog: Option<Value>,
    pub extension_dialog: crate::extension_dialog::DialogState,
    pub extension_status: crate::extension_status::StatusLine,
    pub widgets:crate::extension_widgets::Widgets,
    pub grill:crate::grill::Grill,
    pub custom_ui:crate::custom_ui::CustomUi,
    pub history: crate::chat_history::History,
    pub minimap: crate::chat_minimap::Minimap,
    pub answer: TextEdit,
    pub sidebar: rune_kit::shell::PaneState,
    pub sidebar_drag_origin: f32,
    pub browser: crate::browser::Browser,
    pub files: crate::files::Files,
    pub preview: crate::preview::Preview,
    pub uploads: crate::uploads::Uploads,
    pub images: crate::attachments::Attachments,
    pub workspace: crate::terminal::Workspace,
    pub settings_open: bool,
    pub settings: crate::settings::Settings,
    pub plugins: crate::plugins::Plugins,
    pub agents: crate::agents::Agents,
    pub skills: crate::skills::Skills,
    pub navigation: crate::navigation::Navigation,
    pub picker: crate::model_picker::Picker,
    pub models_config: crate::models_config::Models,
    pub mcp: crate::mcp_config::Mcp,
    pub auto: crate::automode::AutoMode,
    pub login: crate::auth_login::Login,
    pub usage: crate::provider_usage::Usage,
    pub theme: String,
    pub preferences: crate::preferences::Preferences,
    pub preferences_path: Option<std::path::PathBuf>,
    pub general: crate::general::General,
    pub maintenance: crate::maintenance::Maintenance,
    pub branches:crate::branches::Branches,
    pub family:crate::agent_family::Family,
    pub trust:crate::chat_trust::Trust,
    pub sidebar_actions:crate::session_sidebar::Sidebar,
    pub session_search:crate::session_search::Search,
    pub search_open: bool,
    pub search: TextEdit,
    pub tail: usize,
    pub has_more: bool,
    stream_stop: Arc<AtomicBool>,
}

impl AppState {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::sync_channel(64);
        let cwd = std::env::var("PI_NATIVE_CWD").unwrap_or_else(|_| {
            std::env::current_dir()
                .unwrap_or_default()
                .to_string_lossy()
                .into()
        });
        Self {
            client: None,
            emitter: None,
            rx,
            tx,
            sessions: vec![],
            sessions_version:0,
            messages: vec![],
            entry_ids: Vec::new(),
            active_leaf: None,
            thoughts: crate::thoughts::Thoughts::default(),
            quote: crate::quotes::Quote::default(),
            actions: Default::default(),
            process_open: Default::default(),
            selected: String::new(),
            revision: 0,
            sidebar_drag_origin: crate::theme::SIDEBAR_WIDTH,
            phase: Phase::Loading,
            notice: "正在启动后台…".into(),
            notices:Default::default(),
            cwd: TextEdit::new(cwd),
            draft: TextEdit::new(""),
            composer: Default::default(),
            slash: Default::default(),
            queue: Default::default(),
            stream: Default::default(),
            activity: Default::default(),
            startup: Default::default(),
            commands: Default::default(),
            shell: Default::default(),
            session_info: Default::default(),
            metadata:Default::default(),
            tool_cards:Default::default(),
            links:Default::default(),
            chat_links:Default::default(),
            math:Default::default(),
            documents:Default::default(),
            markdown_pictures:Default::default(),
            feedback:Default::default(),
            drafts: Default::default(),
            image_drafts: Default::default(),
            models: vec![],
            model_index: 0,
            thinking: "auto".into(),
            thinking_pins: json!({}),
            thinking_levels: json!({}),
            thinking_maps: json!({}),
            thinking_open: false,
            tools: Default::default(),
            inspection: Default::default(),
            audio: Default::default(),
            dialog: None,
            extension_dialog: Default::default(),
            extension_status: Default::default(),
            widgets:Default::default(),
            grill:Default::default(),
            custom_ui:Default::default(),
            history: Default::default(),
            minimap: Default::default(),
            answer: TextEdit::new(""),
            sidebar: rune_kit::shell::PaneState::new(crate::theme::SIDEBAR_WIDTH)
                .range(180.0, 420.0),
            browser: crate::browser::Browser::default(),
            files: crate::files::Files::default(),
            preview: crate::preview::Preview::default(),
            uploads: crate::uploads::Uploads::default(),
            images: crate::attachments::Attachments::default(),
            workspace: crate::terminal::Workspace::default(),
            settings_open: false,
            settings: crate::settings::Settings::default(),
            plugins: Default::default(),
            agents: Default::default(),
            skills: Default::default(),
            navigation: Default::default(),
            picker: Default::default(),
            models_config: Default::default(),
            mcp: Default::default(),
            auto: Default::default(),
            login: Default::default(),
            usage: Default::default(),
            theme: std::env::var("PI_NATIVE_THEME").unwrap_or_else(|_| "auto".into()),
            preferences: crate::preferences::Preferences::default(),
            preferences_path: None,
            general: crate::general::General::default(),
            maintenance: crate::maintenance::Maintenance::default(),
            branches:Default::default(),
            family:Default::default(),
            trust:Default::default(),
            sidebar_actions:Default::default(),
            session_search:Default::default(),
            search_open: false,
            search: TextEdit::new(""),
            tail: 50,
            has_more: false,
            stream_stop: Arc::new(AtomicBool::new(false)),
            tray:Default::default(),
            worktrees:Default::default(),
            projects:Default::default(),
        }
    }
    pub fn setup(&mut self, wake: Waker) {
        self.math.set_waker(wake.clone());
        self.markdown_pictures.setup(wake.clone());
        self.emitter = Some(Emitter {
            tx: self.tx.clone(),
            wake,
            stream: None,
        });
    }
    pub fn boot(&mut self) {
        let Some(emitter) = self.emitter.clone() else {
            return;
        };
        let cwd = self.cwd.text.clone();
        thread::spawn(move || {
            emitter.send(Event::Boot((|| {
                let client = Client::start()?;
                let sessions = client.http("/api/sessions", None)?;
                client.http("/api/cwd/validate", Some(json!({"cwd":cwd})))?;
                let models =
                    client.http(&format!("/api/models?cwd={}", encode_path(&cwd)), None)?;
                let info = client.call("app.info", json!({}))?;
                let preferences = crate::preferences::load(
                    info["agentDir"].as_str().ok_or("后台未返回用户目录")?,
                );
                Ok((client, sessions, models, preferences))
            })()))
        });
    }
    pub fn worker(&self, action: impl FnOnce(Arc<Client>, Emitter) + Send + 'static) {
        if let (Some(client), Some(emitter)) = (self.client.clone(), self.emitter.clone()) {
            thread::spawn(move || action(client, emitter));
        }
    }
    pub fn refresh(&self) {
        self.worker(|c, e| e.send(Event::Sessions(c.http("/api/sessions", None))));
    }
    pub fn info_panel(&mut self, tools: bool) {
        self.toggle_system_info(tools);
    }
    pub fn reload_models(&self) {
        let cwd = self.cwd.text.clone();
        let revision = self.revision;
        self.worker(move |c, e| {
            let result = c
                .http("/api/cwd/validate", Some(json!({"cwd":cwd})))
                .and_then(|_| c.http(&format!("/api/models?cwd={}", encode_path(&cwd)), None));
            e.send(Event::Models(revision, cwd, result));
        });
    }
    pub(crate) fn cancel_subscription(&mut self) {
        self.audio.dialog = None;
        self.stream_stop.store(true, Ordering::Relaxed);
        self.stream_stop = Arc::new(AtomicBool::new(false));
        self.stream.generation += 1;
        self.stream.submissions = 0;
        self.stream.assistant_live=false;
        self.stream_activity();
    }
    pub(crate) fn update_sessions(&mut self,sessions:Vec<Value>){if self.sessions!=sessions{self.sessions=sessions;self.sessions_version+=1;}}
    pub fn new_session(&mut self) {
        if self.actions.busy.is_some() {
            return;
        }
        if self.quote.busy {
            return;
        }
        if self.settings.busy || self.maintenance.manual_busy() {
            return;
        }
        if self.settings_open && self.general.dirty() {
            self.close_settings();
            return;
        }

        self.start_empty_session();
    }
    pub(crate) fn start_empty_session(&mut self){
        self.picker.target = None;
        self.picker.switching = false;
        self.picker.switch_error = None;
        self.cancel_subscription();
        self.revision += 1;
        if !self.selected.is_empty() {
            self.drafts
                .insert(self.selected.clone(), std::mem::take(&mut self.draft));
        }
        if !self.selected.is_empty() {
            self.image_drafts
                .insert(self.selected.clone(), self.images.items.clone());
        }
        self.draft = TextEdit::default();
        self.quote = Default::default();
        self.actions = Default::default();
        self.selected.clear();
        self.family=Default::default();
        self.reset_tool_view(true);
        self.inspection = Default::default();
        self.startup = Default::default();
        self.thinking = self
            .models
            .get(self.model_index)
            .and_then(|model| {
                self.thinking_pins[format!(
                    "{}/{}",
                    model["provider"].as_str().unwrap_or(""),
                    model["id"].as_str().unwrap_or("")
                )]
                .as_str()
            })
            .unwrap_or("auto")
            .into();
        self.session_info.open = false;
        self.active_leaf = None;
        self.process_open.clear();
        self.entry_ids.clear();
        self.thoughts = Default::default();
        self.branches=Default::default();
        self.close_settings();
        self.messages.clear();
        self.images.clear();
        self.images.sent.clear();
        self.dialog = None;
        self.extension_status = Default::default();
        self.widgets=Default::default();
        self.grill=Default::default();
        self.custom_ui=Default::default();
        self.history = Default::default();
        self.minimap = Default::default();
        self.phase = Phase::Idle;
        self.notice.clear();
        self.tail = 50;
        self.has_more = false;

        self.reload_models();
    }
    pub fn select(&mut self, id: String) {
        if self.actions.busy.is_some() {
            return;
        }
        if self.quote.busy {
            return;
        }
        if self.settings.busy || self.maintenance.manual_busy() {
            return;
        }
        if self.settings_open && self.general.dirty() {
            self.close_settings();
            return;
        }

        self.picker.target = None;
        self.picker.switching = false;
        self.picker.switch_error = None;
        self.cancel_subscription();
        self.revision += 1;
        if !self.selected.is_empty() {
            self.drafts
                .insert(self.selected.clone(), std::mem::take(&mut self.draft));
        }
        if !self.selected.is_empty() {
            self.image_drafts
                .insert(self.selected.clone(), self.images.items.clone());
        }
        self.draft = self.drafts.remove(&id).unwrap_or_default();
        self.quote = Default::default();
        self.actions = Default::default();
        self.family_selecting(&id);
        self.selected = id.clone();
        self.activity.mark_read(&id);
        self.reset_tool_view(false);
        self.inspection = Default::default();
        self.startup = Default::default();
        self.startup.promoted = true;
        self.session_info.open = false;
        self.active_leaf = None;
        self.process_open.clear();
        self.entry_ids.clear();
        self.thoughts = Default::default();
        self.branches=Default::default();
        self.phase = Phase::Loading;
        self.messages.clear();
        self.images.clear();
        self.images.sent.clear();
        self.dialog = None;
        self.extension_status = Default::default();
        self.widgets=Default::default();
        self.grill=Default::default();
        self.custom_ui=Default::default();
        self.history = Default::default();
        self.minimap = Default::default();
        self.tail = 50;
        self.has_more = false;

        self.close_settings();
        self.images.items = self.image_drafts.remove(&id).unwrap_or_default();
        self.load_history_scoped(id, false, true);
    }
    pub fn load_more(&mut self) {
        self.fetch_older_history();
    }
    pub(crate) fn load_history(&self, id: String) {
        self.load_history_scoped(id, false, false);
    }
    pub(crate) fn load_idle_history(&self) {
        self.load_history_scoped(self.selected.clone(), true, false);
    }
    fn load_history_scoped(&self, id: String, idle: bool, resume: bool) {
        let revision = self.revision;
        let generation = self.stream.generation;
        let activity = self.stream.activity;
        let tail = self.tail;
        let load_cwd = self.cwd.text.clone();
        let stop = self.stream_stop.clone();
        self.worker(move |c, e| {
            let e = if idle || resume {
                e.for_stream(generation)
            } else {
                e
            };
            let send = |event| {
                if idle {
                    e.send(Event::IdleHistory(activity, Box::new(event)));
                } else {
                    e.send(event);
                }
            };
            let mut history = c
                .http(
                    &format!("/api/sessions/{id}?tail={tail}&deferThinking=1&deferMedia=1"),
                    None,
                )
                .map(|mut value| {
                    if value["tree"].is_array(){match c.call("native.composer-ui",json!({"operation":"branches","tree":value["tree"],"activeLeaf":value["leafId"]})){Ok(mut display)=>{value["tree"]=display.as_object_mut().and_then(|v|v.remove("tree")).unwrap_or_else(||json!([]));value["_nativeBranches"]=display;},Err(error)=>{value["_nativeBranchError"]=error.into();value["tree"]=json!([]);}}}
                    let mut images = Vec::new();
                    if let Some(messages) = value["context"]["messages"].as_array_mut() {
                        for message in messages {
                            crate::attachments::prepare_message_images(message, &mut images);
                        }
                    }
                    send(Event::Attachment(
                        crate::attachments::AttachmentEvent::History(revision, images),
                    ));
                    value
                });
            let live = resume
                .then(|| c.http(&format!("/api/agent/{id}"), None))
                .and_then(Result::ok)
                .filter(|value| value["runtimeActive"] == true);
            if let Some(live) = &live {
                if history.is_err() {
                    history = Ok(json!({"context":{}}));
                }
                history.as_mut().unwrap()["_nativeRuntime"] = live["state"].clone();
            }
            if let Ok(value) = &mut history {
                value["_nativeSelectCwd"] = resume.into();
                value["_nativeLoadCwd"] = load_cwd.into();
                if idle { value["_nativeIdleHistory"] = true.into(); }
            }
            send(Event::Loaded(revision, history));
            if live.is_some() {
                let result = crate::chat_stream::watch_session(
                    &c, &e, &id, revision, generation, &stop, tail,
                );
                if let Err(error) = result {
                    e.send(Event::Failed(revision, error));
                }
                e.send(Event::Finished(revision));
            }
        });
    }
    pub fn send(&mut self) {
        if self.phase == Phase::Running {
            self.queue_submit("steer");
            return;
        }
        let message = crate::composer::js_trim(&self.draft.text).to_owned();
        if self.actions.busy.is_some() {
            return;
        }
        if self.run_builtin() || self.run_shell() {
            return;
        }
        if (message.is_empty() && self.images.items.is_empty())
            || self.images.pending > 0
            || self.phase != Phase::Idle
            || self.tools.switching
            || self.client.is_none()
        {
            return;
        }
        self.cancel_subscription();
        self.stream_stop = Arc::new(AtomicBool::new(false));
        let stop = self.stream_stop.clone();
        let revision = self.revision;
        let generation = self.stream.generation;
        let tail = self.tail;
        let id = self.selected.clone();
        let inspection = !self.startup.promoted;
        let (startup, startup_body) = self.startup_request();
        let images = self.images.items.clone();
        self.phase = Phase::Running;
        self.notice = "正在准备会话…".into();
        let mut job = self.begin_initial_submission(message, images);
        let mut fallback = job.clone();
        if !self.reserve_initial(move |c, e| {
            let stream_emitter = e.clone().for_stream(generation);
            let result = (|| -> Result<(), String> {
                let session = if id.is_empty() || inspection {
                    crate::session_startup::ensure(&c, &startup, startup_body)?
                } else {
                    c.http(
                        &format!("/api/agent/{id}"),
                        Some(json!({"type":"ensure_session"})),
                    )?;
                    id
                };
                job.set_session(session.clone());
                stream_emitter.send(Event::Started(revision, session.clone()));
                let (ready, connected) = mpsc::channel();
                let watch_client = c.clone();
                let watch_emitter = stream_emitter.clone();
                let watch_stop = stop.clone();
                std::thread::spawn(move || {
                    if let Err(error) = crate::chat_stream::watch_initial(
                        &watch_client,
                        &watch_emitter,
                        &session,
                        revision,
                        generation,
                        &watch_stop,
                        tail,
                        ready,
                    ) {
                        watch_emitter.send(Event::Failed(revision, error));
                    }
                    watch_emitter.send(Event::Finished(revision));
                });
                connected
                    .recv_timeout(std::time::Duration::from_secs(60))
                    .map_err(|_| "事件连接未就绪".to_owned())??;
                job.dispatch(&c);
                Ok(())
            })();
            if let Err(error) = result {
                stop.store(true, Ordering::Release);
                job.reject(error);
            }
            e.send(Event::QueueSubmitted(job));
        }) {
            fallback.reject("message.operationFailed".into());
            self.queue_submitted(fallback);
        }
    }
    pub fn abort(&mut self) {
        let id = self.selected.clone();
        if id.is_empty(){return;}
        let revision = self.revision;
        let kind=if crate::chat_shell::running(self){"abort_bash"}else{"abort"};
        self.worker(move |c, e| {
            if let Err(error) = c.http(&format!("/api/agent/{id}"), Some(json!({"type":kind}))) {
                e.send(Event::Failed(revision, error));
            }
        });
    }
    pub fn respond(&self, answer: Value) {
        let Some(dialog) = &self.dialog else {
            return;
        };
        let id = dialog["id"].as_str().unwrap_or("").to_owned();
        let sid = self.selected.clone();
        let mut command = answer;
        command["type"] = "extension_ui_response".into();
        command["id"] = id.clone().into();
        self.worker(move |c, e| {
            let result = c.http(&format!("/api/agent/{sid}"), Some(command));
            e.send(Event::Answered(sid, id, result))
        });
    }
    pub(crate) fn restore_context_choices(&mut self, context: &Value) {
        if context["toolNames"].is_array() {
            self.tools.current = crate::tool_presets::from_names(&context["toolNames"]);
        }
        let model = &context["model"];
        if let Some(index) = self.models.iter().position(|candidate| {
            candidate["provider"] == model["provider"] && candidate["id"] == model["modelId"]
        }) {
            self.model_index = index;
        }
        if let Some(level) = context["thinkingLevel"].as_str() {
            self.thinking = level.into();
        }
    }
    fn set_models(&mut self, value: Value) {
        let active = self
            .startup
            .promoted
            .then(|| {
                self.models
                    .get(self.model_index)
                    .map(|model| json!({"provider":model["provider"],"modelId":model["id"]}))
            })
            .flatten();
        self.models = value["modelList"].as_array().cloned().unwrap_or_default();
        self.thinking_pins = value["thinkingLevelPins"].clone();
        self.thinking_levels = value["thinkingLevels"].clone();
        self.thinking_maps = value["thinkingLevelMaps"].clone();
        let default = active
            .as_ref()
            .or(self
                .startup
                .model_override
                .as_ref()
                .filter(|_| !self.startup.promoted))
            .unwrap_or(&value["defaultModel"]);
        self.model_index = self
            .models
            .iter()
            .position(|m| m["provider"] == default["provider"] && m["id"] == default["modelId"])
            .unwrap_or(0);
        if !self.startup.promoted
            && self.selected.is_empty()
            && self.startup.thinking_override.is_none()
        {
            self.thinking = self
                .models
                .get(self.model_index)
                .and_then(|model| {
                    self.thinking_pins[format!(
                        "{}/{}",
                        model["provider"].as_str().unwrap_or(""),
                        model["id"].as_str().unwrap_or("")
                    )]
                    .as_str()
                })
                .unwrap_or("auto")
                .into();
        }
        if let Some(error) = value["modelError"].as_str() {
            self.notice = error.into();
        }
    }
    pub fn drain(&mut self) -> bool {
        let mut changed = false;
        for _ in 0..64 {
            let Ok(event) = self.rx.try_recv() else {
                break;
            };
            let Some(event) = crate::chat_stream::scope(
                event,
                self.stream.generation,
                self.stream.activity,
                self.phase == Phase::Idle && !self.commands.busy && self.actions.busy.is_none(),
            ) else {
                continue;
            };
            changed = true;
            match event {
                Event::StreamChecked(value) => self.stream_checked(value),
                Event::SessionActivity(value) => self.activity_changed(value),
                Event::ToolPreset(value) => self.tool_preset_changed(value),
                Event::SystemInfo(value) => self.system_info_done(value),
                Event::SoundSaved(revision, result) => self.sound_saved(revision, result),
                Event::Boot(Ok((client, sessions, models, mut preferences))) => {
                    self.client = Some(client);
                    self.update_sessions(sessions["sessions"].as_array().cloned().unwrap_or_default());
                    self.set_models(models);
                    if let Ok(theme) = std::env::var("PI_NATIVE_THEME") {
                        if crate::theme::THEMES.contains(&theme.as_str()) {
                            preferences.preferences.theme = theme;
                        }
                    }
                    if let Ok(locale) = std::env::var("PI_NATIVE_LOCALE") {
                        if crate::i18n::supported(&locale) {
                            preferences.preferences.locale = locale;
                        }
                    }
                    if !self.audio.dirty_before_boot() {
                        self.audio.enabled = preferences.sound_enabled;
                    }
                    self.tools.preferred = preferences.tool_preset;
                    self.tools.current = self.tools.preferred.clone();
                    self.activity.unread = preferences.unread_sessions;
                    self.navigation = preferences.navigation;
                    self.projects.load(&preferences.projects);
                    self.picker.favorites = preferences.model_favorites;
                    self.usage.snapshots = preferences.provider_usage;
                    self.maintenance.last = preferences.cleanup_times;
                    self.preferences = preferences.preferences;
                    self.theme = self.preferences.theme.clone();
                    self.preferences_path = Some(preferences.path);
                    self.general.open(&self.preferences);
                    self.phase = Phase::Idle;
                    self.notice = preferences.error;
                    self.reset_browser();
                    if self.settings_open {
                        let section = if self.settings.restore_on_boot {
                            self.navigation.section()
                        } else {
                            self.settings.section
                        };
                        self.show_settings(section);
                    }
                    if let Ok(id) = std::env::var("PI_NATIVE_SESSION") {
                        self.select(id);
                    }
                }
                Event::Boot(Err(error)) => {
                    self.phase = Phase::Idle;
                    self.notice = error;
                }
                Event::Sessions(Ok(value)) => {
                    self.update_sessions(value["sessions"].as_array().cloned().unwrap_or_default());
                }
                Event::Sessions(Err(error)) => self.notice = error,
                Event::Models(revision, cwd, Err(error))
                    if revision == self.revision && cwd == self.cwd.text =>
                {
                    self.notice = error
                }
                Event::Models(revision, cwd, Ok(value))
                    if revision == self.revision && cwd == self.cwd.text =>
                {
                    self.set_models(value)
                }
                Event::Loaded(rev, result) if rev == self.revision => {
                    let success = result.is_ok();
                    self.phase = Phase::Idle;
                    match result {
                        Ok(value) => {
                            self.startup.promoted = true;
                            let preserve = value["_nativeIdleHistory"] == true;
                            let context = if preserve {self.keep_older_history(&value["context"])} else {value["context"].clone()};
                            self.set_context_messages(&context);
                            self.active_leaf = value["leafId"].as_str().map(str::to_owned);
                            self.branches_loaded(&value);
                            self.history_loaded(&context, preserve);
                            self.session_info_loaded(&value);
                            self.images.retain_messages(&self.messages);
                            self.has_more = context["hasMore"] == true;
                            self.worktree_history_cwd(&value);
                            self.restore_context_choices(&value["context"]);
                            if let Some(runtime) = value.get("_nativeRuntime") {
                                self.feedback_runtime(runtime);
                                self.shell_runtime(runtime);
                                self.sync_extension_statuses(&runtime["extensionStatuses"]);
                                self.sync_extension_widgets(&runtime["extensionWidgets"]);
                                self.restore_context_choices(&json!({"model":{"provider":runtime["model"]["provider"],"modelId":runtime["model"]["id"]},"thinkingLevel":runtime["thinkingLevel"]}));
                                if runtime["isPromptRunning"] == true
                                    || runtime["isStreaming"] == true
                                    || runtime["isBashRunning"] == true
                                    || runtime["isCompacting"] == true
                                {
                                    self.phase = Phase::Running;
                                }
                            }
                            self.notice.clear();
                            if self.browser.root != self.cwd.text {
                                self.reset_browser();
                                self.reload_models();
                            }
                            if let Some(error) = self.picker.switch_error.take() {
                                self.notice = error;
                            }
                            self.restore_message_edit();
                            self.send_pending_quote();
                        }
                        Err(error) => self.notice = error,
                    }
                    self.restore_chat_command_notice(success);
                }
                Event::StartupUpdated(rev, choice, result)
                    if rev == self.revision && choice == self.startup.choice_revision =>
                {
                    match result {
                        Ok(id) if !self.startup.promoted => {
                            self.selected = id;
                            self.startup_ready();
                            self.refresh_open_system_info();
                        }
                        Err(error) => {
                            self.notice = error;
                            self.tools.switching = false;
                        }
                        _ => {}
                    }
                }
                Event::ThinkingChanged(rev, level, result)
                    if rev == self.revision && level == self.thinking =>
                {
                    if let Err(error) = result {
                        self.notice = error;
                    }
                }
                Event::Started(rev, id) if rev == self.revision => {
                    self.selected = id;
                    self.startup_ready();
                    self.notice = "正在等待回复…".into();
                }
                Event::Agent(rev, event) if rev == self.revision => self.agent(event),
                Event::Failed(rev, error) if rev == self.revision => {
                    self.notice = error;
                    self.tools.switching = false;
                    if self.selected.is_empty() {
                        self.phase = Phase::Idle;
                    } else {
                        self.stream_settled();
                    }
                }
                Event::Finished(rev) if rev == self.revision => {
                    if self.selected.is_empty() {
                        self.phase = Phase::Idle;
                    } else {
                        self.stream_settled();
                    }
                }
                Event::Browser(event) => self.browser.accept(event),
                Event::File(event) => self.file_event(event),
                Event::Preview(generation, value) => self.preview.event(generation, value),
                Event::Upload(event) => self.upload_event(event),
                Event::Attachment(event) => self.attachment_event(event),
                Event::General(event) => self.general_saved(event),
                Event::Thought(event) => self.thought_loaded(event),
                Event::QuoteForked(event) => self.quote_forked(event),
                Event::MessageAction(event) => self.message_action_done(event),
                Event::MessageTimes(revision, result) => self.message_times_done(revision, result),
                Event::NavigationSaved(version, result) => self.navigation.saved(version, result),
                Event::Maintenance(event) => self.accept_maintenance(event),
                Event::Terminal(event) => self.terminal_event(event),
                Event::Plugin(event) => self.plugin_changed(event),
                Event::Skill(event) => self.skill_changed(event),
                Event::AgentSettings(event) => self.agent_changed(event),
                Event::AgentRuntime(event) => self.agent_runtime_done(event),
                Event::ModelSwitched(revision, result) => self.model_switched(revision, result),
                Event::ModelsConfig(event) => self.model_config_done(event),
                Event::Mcp(event) => self.mcp_done(event),
                Event::Automode(event) => self.automode_done(event),
                Event::Composer(event) => self.composer_done(event),
                Event::Slash(event) => self.slash_done(event),
                Event::Queue(event) => self.queue_done(event),
                Event::QueueSubmitted(event) => self.queue_submitted(event),
                Event::ChatCommand(event) => self.chat_command_done(event),
                Event::SessionInfo(event) => self.session_info_done(event),
                Event::ExtensionStatus(event) => self.extension_status_done(event),
                Event::ExtensionWidgets(event) => self.extension_widgets_done(event),
                Event::Grill(event) => self.grill_done(event),
                Event::CustomUi(event)=>self.custom_done(event),
                Event::MessageMetadata(event)=>self.metadata_done(event),
                Event::ToolDisplay(event)=>self.tool_done(event),
                Event::Linked(event)=>self.linked_done(event),
                Event::ChatLink(event)=>self.chat_link_done(event),
                Event::Markdown(event)=>self.markdown_done(event),
                Event::MarkdownImage(event)=>self.markdown_image_done(event),
                Event::MarkdownImageWanted(event)=>self.markdown_image_wanted(event),
                Event::ToolMedia(event)=>self.tool_media_done(event),
                Event::TraySleep(event)=>self.tray_sleep_checked(event),
                Event::Worktrees(event)=>self.worktrees_done(event),
                Event::Projects(event)=>self.projects_done(event),
                Event::SessionSearch(event)=>self.session_search_done(event),
                Event::Sidebar(event)=>self.sidebar_done(event),
                Event::Branches(event)=>self.branches_done(event),
                Event::Family(event)=>self.family_done(event),
                Event::ChatTrust(event)=>self.chat_trust_done(event),
                Event::Shell(event)=>self.shell_done(event),
                Event::RunFeedback(event)=>self.feedback_done(event),
                Event::HistoryPage(page) => self.history_page(page),
                Event::QuestionDirectory(directory) => self.minimap_directory(directory),
                Event::AuthModels(event) => self.auth_models_done(event),
                Event::AuthLogin(event) => self.login_event(event),
                Event::ModelDiagnostic(event) => self.model_diagnostic_done(event),
                Event::ProviderUsage(event) => self.usage_done(event),
                Event::ModelFavoritesSaved(request, result) => {
                    if request == self.picker.request {
                        if let Err(error) = result {
                            self.notice = error;
                        }
                    }
                }
                Event::Settings(event) => {
                    if event.request == self.settings.request
                        && self.settings.section == crate::settings::Section::Automode
                    {
                        if let Ok(value) = &event.result {
                            self.automode_loaded(value);
                        }
                    }
                    if event.request == self.settings.request
                        && self.settings.section == crate::settings::Section::Mcp
                    {
                        if let Ok(value) = &event.result {
                            self.mcp_opened(value.clone());
                        }
                    }
                    if event.request == self.settings.request
                        && self.settings.section == crate::settings::Section::Models
                    {
                        if let Ok(value) = &event.result {
                            let remembered = self
                                .navigation
                                .selection(crate::settings::Section::Models, &self.cwd.text);
                            self.models_config.loaded(value, remembered);
                            self.ensure_auth_contexts();
                        }
                    }
                    if event.request == self.settings.request
                        && self.settings.section == crate::settings::Section::Agents
                    {
                        if let Ok(value) = &event.result {
                            let remembered = self
                                .navigation
                                .selection(crate::settings::Section::Agents, &self.cwd.text);
                            self.agents.loaded(&self.cwd.text, value, remembered);
                        }
                    }
                    if event.request == self.settings.request
                        && self.settings.section == crate::settings::Section::Skills
                    {
                        if let Ok(value) = &event.result {
                            self.skills.loaded(&self.cwd.text, value);
                        }
                    }
                    if event.request == self.settings.request
                        && self.settings.section == crate::settings::Section::Plugins
                    {
                        if let Ok(value) = &event.result {
                            self.plugins.loaded(&self.cwd.text, value);
                        }
                    }
                    if event.request == self.settings.request {
                        if let Ok(value) = &event.result {
                            self.restore_settings_selection(value);
                        }
                    }
                    let trusted = event.request == self.settings.request
                        && self.settings.trust_dialog
                        && event
                            .result
                            .as_ref()
                            .is_ok_and(|value| value["projectTrust"]["trusted"] == true);
                    if event.request == self.settings.request
                        && self.settings.section == crate::settings::Section::General
                    {
                        if let Ok(value) = &event.result {
                            self.general.loaded(value);
                        }
                    }
                    self.settings.accept(event);
                    if trusted {
                        self.settings.trust_dialog = false;
                        self.invalidate_chat_trust();
                        self.reload_models();
                    }
                }
                Event::Answered(session, id, result) if session == self.selected => match result {
                    Ok(value) if value["data"]["accepted"] != false => {
                        if self.dialog.as_ref().and_then(|d| d["id"].as_str()) == Some(&id) {
                            self.dialog = None;
                        }
                    }
                    Err(_) => {}
                    _ => {}
                },
                _ => {}
            }
        }
        changed
    }
    pub(crate) fn agent(&mut self, event: Value) {
        let settled_message = event["type"] == "message_end";
        self.feedback_event(&event);
        self.tool_event(&event);
        match event["type"].as_str().unwrap_or("") {
            "queue_update" => self.queue_event(&event),
            "native_connection_lost" => self.stream_settled(),
            "native_context" => {
                self.stream.assistant_live=event["isStreaming"]==true&&event["messages"].as_array().and_then(|messages|messages.last()).is_some_and(|message|message["role"]=="assistant")&&event["entryIds"].as_array().and_then(|ids|ids.last()).is_some_and(|id|id.as_str()==Some(""));
                self.stream_activity();
                let context = self.keep_older_history(&event);
                self.set_context_messages(&context);
                self.sync_extension_statuses(&event["extensionStatuses"]);
                self.sync_extension_widgets(&event["extensionWidgets"]);
                self.has_more = event["hasMore"] == true;
                self.images.retain_messages(&self.messages);
                if event["isStreaming"] == true {
                    self.phase = Phase::Running;
                    if self.messages.last().is_some_and(|message| {
                        message["role"] == "assistant" && !message_text(message).is_empty()
                    }) {
                        self.notice.clear();
                    }
                } else {
                    self.stream_settled();
                }
            }
            "message_start" => {
                if event["message"]["role"] == "assistant" {
                    self.stream.assistant_live=true;
                    self.messages.push(event["message"].clone());
                }
            }
            "message_update" => {
                let delta = &event["assistantMessageEvent"];
                self.tool_delta(delta);
                if delta["generationMetrics"].is_object(){if let Some(message)=self.messages.last_mut().filter(|message|message["role"]=="assistant"){message["generationMetrics"]=delta["generationMetrics"].clone();}}
                let kind = delta["type"].as_str().unwrap_or("");
                if kind == "text_delta" || kind == "thinking_delta" {
                    if self
                        .messages
                        .last()
                        .is_none_or(|m| m["role"] != "assistant")
                    {
                        self.messages.push(json!({"role":"assistant","content":[]}));
                    }
                    let message = self.messages.last_mut().unwrap();
                    let index = delta["contentIndex"].as_u64().unwrap_or(0) as usize;
                    if index > 1000 {
                        return;
                    }
                    if let Some(blocks) = message["content"].as_array_mut() {
                        while blocks.len() <= index {
                            blocks.push(json!({"type":if kind=="text_delta"{"text"}else{"thinking"},"text":"","thinking":""}));
                        }
                        let field = if kind == "text_delta" {
                            "text"
                        } else {
                            "thinking"
                        };
                        let previous = blocks[index][field].as_str().unwrap_or("");
                        let added = delta["delta"].as_str().unwrap_or("");
                        if previous.len() + added.len() < 4 * 1024 * 1024 {
                            blocks[index][field] = format!("{previous}{added}").into();
                        }
                    }
                }
            }
            "message_end" => {
                let message = &event["message"];
                if message["role"] == "assistant" {
                    self.stream.assistant_live=false;
                    if self
                        .messages
                        .last()
                        .is_some_and(|m| m["role"] == "assistant")
                    {
                        self.messages.pop();
                    }
                    self.messages.push(message.clone());
                } else if message["role"] == "user" {
                    self.startup.promoted = true;
                    // Only the adjacent optimistic submission is an echo; subsequent deliveries may have identical text.
                    if self.messages.last().is_some_and(|item| {
                        item["role"] == "user" && item["nativePendingEcho"] == true
                    }) {
                        self.messages.pop();
                    }
                    self.messages.push(message.clone());
                } else if message["role"] == "toolResult" {
                    self.messages.push(message.clone());
                }
            }
            "tool_execution_end" => {if event["toolName"]=="todo" && event["isError"]!=true {self.widgets.expand_todo=true;}}
            "tool_execution_start" => {
                self.notice = if crate::subagent_display::quiet(self)&&event["displayOrigin"]=="pi-subagents"{crate::i18n::t("chat.runningTool")}else{format!("正在执行 {}", event["toolName"].as_str().unwrap_or("工具"))}
            }
            "extension_ui_request" => {
                let method = event["method"].as_str().unwrap_or("");
                match method {
                    "confirm" | "select" | "input" | "editor" => {
                        self.receive_extension_dialog(event);
                        self.prepare_grill_request();
                    }
                    "setStatus" => self.receive_extension_status(&event),
                    "setWidget" => self.receive_extension_widget(&event),
                    "notify" => self.receive_notice(&event),
                    "custom"=>self.receive_custom_ui(event),
                    "setTitle"=>{if let Some(title)=event["title"].as_str().filter(|title|!title.is_empty()){self.custom_ui.pending_title=Some(title.into());}},
                    "set_editor_text"=>{if let Some(text)=event["text"].as_str(){self.extension_editor_text(text);}}
                    _ => {}
                }
            }
            "extension_ui_closed" => {
                if self.dialog.as_ref().is_some_and(|d| d["id"] == event["id"]) {
                    self.dialog = None;
                }
            }
            "prompt_error" | "startup_error" | "extension_error" => {
                self.notice = event["errorMessage"]
                    .as_str()
                    .or_else(|| event["error"].as_str())
                    .unwrap_or("运行失败")
                    .into()
            }
            "agent_start" => {
                self.stream_activity();
                self.phase = Phase::Running;
            }
            "agent_settled" => self.stream_settled(),
            _ => {}
        }
        if settled_message {
            self.minimap_changed();
            self.images.retain_messages(&self.messages);
        }
        if self.messages.len() > 1000 && !self.history.expanded && !self.history.wheel_up {
            let removed = self.messages.len() - 1000;
            self.messages.drain(..removed);
            self.entry_ids.drain(..removed.min(self.entry_ids.len()));
            self.has_more = true;
            self.history.cursor = self.entry_ids.first().filter(|id| !id.is_empty()).cloned();
            self.images.retain_messages(&self.messages);
        }
    }
}

#[cfg(test)]
mod session_navigation_tests {
    use super::*;
    #[test]
    fn switching_and_new_session_cancel_only_the_old_subscription_and_preserve_drafts() {
        let mut state = AppState::new();
        state.phase = Phase::Running;
        state.selected = "first".into();
        state.draft = TextEdit::new("draft one");
        let previous = state.stream_stop.clone();
        state.select("second".into());
        assert!(previous.load(Ordering::Relaxed));
        assert!(!state.stream_stop.load(Ordering::Relaxed));
        assert_eq!(state.selected, "second");
        assert_eq!(state.drafts["first"].text, "draft one");
        state.phase = Phase::Running;
        state.draft = TextEdit::new("draft two");
        state.new_session();
        assert!(state.phase == Phase::Idle);
        assert!(state.selected.is_empty());
        assert_eq!(state.drafts["second"].text, "draft two");
        state.select("first".into());
        assert_eq!(state.draft.text, "draft one");
    }
    #[test]
    fn old_panel_and_other_session_authorization_replies_do_not_replace_current_view() {
        let mut state = AppState::new();
        state.selected = "current".into();
        state.revision = 3;
        state.notice = "visible".into();
        state.inspection.prompt = Some("current tools".into());
        state.inspection.request = 1;
        state
            .tx
            .send(Event::SystemInfo(crate::system_info::Done {
                revision: 2,
                request: 1,
                choice: 0,
                result: Ok(json!({"state":{"systemPrompt":"old"}})),
            }))
            .unwrap();
        state
            .tx
            .send(Event::Answered(
                "other".into(),
                "q".into(),
                Err("old error".into()),
            ))
            .unwrap();
        state.drain();
        assert_eq!(state.inspection.prompt.as_deref(), Some("current tools"));
        assert_eq!(state.notice, "visible");
    }
    #[test]
    fn sdk_echo_then_late_initial_result_keeps_one_user_and_new_draft() {
        let mut state = AppState::new();
        let job = state.begin_initial_submission("submitted".into(), vec![]);
        state.draft = TextEdit::new("new draft");
        state.agent(json!({"type":"message_end","message":{"role":"user","content":"SDK expanded submitted","timestamp":100}}));
        state.queue_submitted(job);
        assert_eq!(state.messages.len(), 1);
        assert_eq!(state.messages[0]["content"], "SDK expanded submitted");
        assert_eq!(state.draft.text, "new draft");
    }
    #[test]
    fn late_background_success_preserves_same_text_typed_after_submission() {
        let mut state = AppState::new();
        state.selected = "background".into();
        let job = state.begin_initial_submission("submitted".into(), vec![]);
        state.selected = "current".into();
        state.revision += 1;
        state.stream.generation += 1;
        state.messages.clear();
        state
            .drafts
            .insert("background".into(), TextEdit::new("submitted"));
        state.draft = TextEdit::new("current draft");
        state.queue_submitted(job);
        assert_eq!(state.drafts["background"].text, "submitted");
        assert_eq!(state.draft.text, "current draft");
        assert!(state.messages.is_empty());
    }
}
#[cfg(test)]
mod model_refresh_tests {
    use super::*;
    fn catalog() -> Value {
        json!({"modelList":[{"provider":"p","id":"a"},{"provider":"p","id":"b"}],"defaultModel":{"provider":"p","modelId":"a"},"thinkingLevelPins":{"p/a":"high"}})
    }
    #[test]
    fn refreshing_models_preserves_active_identity_but_new_sessions_inherit_defaults() {
        let mut state = AppState::new();
        state.phase = Phase::Idle;
        state.cwd = TextEdit::new("project");
        state.set_models(catalog());
        state.model_index = 1;
        state.startup.promoted = true;
        state.selected = "saved".into();
        state.set_models(catalog());
        assert_eq!(state.model_index, 1);
        state.new_session();
        state.set_models(catalog());
        assert_eq!(state.model_index, 0);
        assert_eq!(state.thinking, "high");
        let (_, body) = state.startup_request();
        assert!(body.get("thinkingLevel").is_none());
        assert!(body.get("provider").is_none());
    }
    #[test]
    fn old_project_or_session_model_responses_are_ignored() {
        let mut state = AppState::new();
        state.phase = Phase::Idle;
        state.cwd = TextEdit::new("current");
        state.revision = 7;
        state
            .tx
            .send(Event::Models(6, "current".into(), Ok(catalog())))
            .unwrap();
        state
            .tx
            .send(Event::Models(7, "old-project".into(), Ok(catalog())))
            .unwrap();
        state.drain();
        assert!(state.models.is_empty());
        state
            .tx
            .send(Event::Models(7, "current".into(), Ok(catalog())))
            .unwrap();
        state.drain();
        assert_eq!(state.models.len(), 2);
    }
}
pub fn message_text(message: &Value) -> String {
    if let Some(text) = message["content"].as_str() {
        return text.to_owned();
    }
    let mut result = String::new();
    for block in message["content"].as_array().into_iter().flatten() {
        match block["type"].as_str().unwrap_or("") {
            "text" => {
                result.push_str(block["text"].as_str().unwrap_or(""));
                result.push('\n');
            }
            "toolCall" => {
                result.push_str(&format!(
                    "\n`{}`\n",
                    block["name"].as_str().unwrap_or("工具")
                ));
            }
            "image" if block["nativeImage"].is_null() => result.push_str("\n[图片]\n"),
            _ => {}
        }
    }
    result
}
