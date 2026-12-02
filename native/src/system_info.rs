use crate::{
    i18n::t as tr,
    state::{AppState, Event},
};
use rune::{El, ScrollSpec, TextStyle, col, row, text};
use rune_kit::Kit;
use serde_json::{Value, json};
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Tab {
    System,
    Tools,
}
#[derive(Default)]
pub struct Inspection {
    pub active: Option<Tab>,
    pub loading: bool,
    pub prompt: Option<String>,
    pub tools: Option<Vec<Value>>,
    pub selected: String,
    pub request: u64,
    pub error: Option<String>,
    signature: (u64, usize, String),
}
pub struct Done {
    pub revision: u64,
    pub request: u64,
    pub choice: u64,
    pub result: Result<Value, String>,
}
impl AppState {
    pub fn refresh_open_system_info(&mut self) {
        self.inspection.request += 1;
        self.inspection.loading = false;
        self.inspection.prompt = None;
        self.inspection.tools = None;
        self.inspection.error = None;
        if let Some(tab) = self.inspection.active.take() {
            self.toggle_system_info(tab == Tab::Tools);
        }
    }
    pub fn toggle_system_info(&mut self, tools: bool) {
        let tab = if tools { Tab::Tools } else { Tab::System };
        if self.inspection.active == Some(tab) {
            self.inspection.active = None;
            return;
        }
        self.inspection.active = Some(tab);
        self.branches.open=false;
        self.family.open=false;
        self.session_info.open = false;
        if self.inspection.loading {
            return;
        }
        self.inspection.loading = true;
        self.inspection.error = None;
        self.inspection.request += 1;
        let request = self.inspection.request;
        let revision = self.revision;
        let promoted = self.startup.promoted;
        let id = self.selected.clone();
        let (slot, body) = self.startup_request();
        let choice = self.startup.choice_revision;
        self.inspection.signature = (self.tools.request, self.model_index, self.thinking.clone());
        self.worker(move |client, emitter| {
            let result = (|| {
                let id = if promoted {
                    let ready = client.http(
                        &format!("/api/agent/{id}"),
                        Some(json!({"type":"ensure_session"})),
                    )?;
                    ready["data"]["sessionId"]
                        .as_str()
                        .unwrap_or(&id)
                        .to_owned()
                } else {
                    crate::session_startup::ensure(&client, &slot, body)?
                };
                let state = client.http(
                    &format!("/api/agent/{id}"),
                    Some(json!({"type":"get_state"})),
                )?;
                let tools = client.http(
                    &format!("/api/agent/{id}"),
                    Some(json!({"type":"get_tools"})),
                )?;
                let tools = client.call(
                    "native.composer-ui",
                    json!({"operation":"tool-definitions","tools":tools["data"]}),
                )?;
                Ok(json!({"sessionId":id,"state":state["data"],"tools":tools["tools"]}))
            })();
            emitter.send(Event::SystemInfo(Done {
                revision,
                request,
                choice,
                result,
            }));
        });
    }
    pub fn system_info_done(&mut self, done: Done) {
        if done.revision != self.revision || done.request != self.inspection.request {
            return;
        }
        self.inspection.loading = false;
        if (!self.startup.promoted && done.choice != self.startup.choice_revision)
            || self.inspection.signature
                != (self.tools.request, self.model_index, self.thinking.clone())
        {
            if let Some(tab) = self.inspection.active.take() {
                self.toggle_system_info(tab == Tab::Tools)
            }
            return;
        }
        match done.result {
            Ok(value) => {
                if !self.startup.promoted {
                    self.selected = value["sessionId"].as_str().unwrap_or("").into();
                    self.startup_ready();
                }
                self.inspection.prompt =
                    Some(value["state"]["systemPrompt"].as_str().unwrap_or("").into());
                let tools = value["tools"].as_array().cloned().unwrap_or_default();
                let active: Value = tools
                    .iter()
                    .filter(|tool| tool["active"] == true)
                    .map(|tool| tool["name"].clone())
                    .collect();
                self.tools.current = crate::tool_presets::from_names(&active);
                if !tools
                    .iter()
                    .any(|tool| tool["active"] == true && tool["name"] == self.inspection.selected)
                {
                    self.inspection.selected = tools
                        .iter()
                        .find(|tool| tool["active"] == true)
                        .and_then(|tool| tool["name"].as_str())
                        .unwrap_or("")
                        .into();
                }
                self.inspection.tools = Some(tools);
                self.restore_context_choices(&json!({"model":{"provider":value["state"]["model"]["provider"],"modelId":value["state"]["model"]["id"]}}));
            }
            Err(error) => self.inspection.error = Some(error),
        }
    }
}
fn label(value: impl Into<String>, size: f32, weight: f32) -> El {
    text(value)
        .font(TextStyle::new(size, weight).lh(size * 1.55))
        .wrap()
        .min_w(0.0)
}
fn code(value: impl Into<String>) -> El {
    text(value)
        .font(TextStyle::new(11.0, 400.0).mono().lh(15.95))
        .wrap()
        .min_w(0.0)
}
fn heading(key: &str, k: &Kit) -> El {
    label(tr(key), 11.0, 600.0).color(k.c.text_faint)
}
fn empty(key: &str, k: &Kit) -> El {
    let value = tr(key);
    let length = value.len();
    label(value, 12.0, 400.0)
        .color(k.c.text_muted)
        .spans(vec![rune::Span::new(0, length).italic()])
        .py(if key.starts_with("system.") {
            10.0
        } else {
            14.0
        })
        .px(if key.starts_with("system.") {
            0.0
        } else {
            12.0
        })
        .w_full()
}
fn description_display(name: &str, raw: &str) -> (String, Vec<std::ops::Range<usize>>) {
    if name != "Agent" || !raw.starts_with("Delegate a focused task to a configured subagent.") {
        return (raw.into(), Vec::new());
    }
    let mut output = String::new();
    let mut channels = Vec::new();
    for (index, line) in raw.split('\n').enumerate() {
        if index > 0 {
            output.push('\n')
        }
        let profile = line.starts_with("- ") && line.ends_with(')');
        let tools = line.find(" (Tools: ");
        let model = line.rfind("; Model: ");
        if let (true, Some(tools), Some(model)) = (profile, tools, model) {
            if tools > 0 && model > tools {
                let spec = &line[model + 9..line.len() - 1];
                let spec = spec.strip_prefix("desktop-v1:").unwrap_or(spec);
                if let Some((provider, name)) = spec
                    .split_once('/')
                    .filter(|(provider, name)| !provider.is_empty() && !name.is_empty())
                {
                    output.push_str(&line[..model + 9]);
                    output.push_str(name);
                    let start = output.len();
                    output.push('(');
                    output.push_str(provider);
                    output.push(')');
                    channels.push(start..output.len());
                    output.push(')');
                    continue;
                }
            }
        }
        output.push_str(line);
    }
    (output, channels)
}
fn description(tool: &Value, raw: &str, k: &Kit) -> El {
    let (value, channels) = description_display(tool["name"].as_str().unwrap_or(""), raw);
    let spans: Vec<_> = channels
        .iter()
        .map(|range| {
            rune::Span::new(range.start, range.end)
                .size(10.0)
                .weight(400.0)
                .color(k.c.text_faint)
        })
        .collect();
    let boxes = channels
        .into_iter()
        .map(|range| (range, rune::SpanBox::new().pad_x(8.0, 0.0)));
    label(value, 12.0, 400.0)
        .color(k.c.text_muted)
        .spans(spans)
        .span_boxes(boxes)
        .selectable(true)
        .key("tool-description")
}
fn detail(tool: &Value, k: &Kit, width: f32, small: bool) -> El {
    let mut content = col().w_full().gap(18.0).pt(14.0).px(16.0).pb(20.0);
    if let Some(description) = tool["description"].as_str().filter(|text| !text.is_empty()) {
        content = content.child(
            col()
                .w_full()
                .gap(7.0)
                .child(heading("tools.description", k))
                .child(self::description(tool, description, k)),
        );
    }
    let fields = tool["fields"].as_array().cloned().unwrap_or_default();
    let mut section = col().w_full().gap(7.0).child(
        row()
            .w_full()
            .justify_between()
            .child(heading("tools.parameters", k))
            .child(
                label(
                    tr("tools.parameterCount").replace("{count}", &fields.len().to_string()),
                    11.0,
                    400.0,
                )
                .color(k.c.text_faint),
            ),
    );
    let mut rows = col()
        .w_full()
        .border_sides([1.0, 0.0, 0.0, 0.0], k.c.border_weak);
    let field_width = ((width - 32.0 - if small { 9.0 } else { 12.0 })
        / if small { 2.0 / 0.7 } else { 3.0 })
    .max(if small { 74.0 } else { 88.0 });
    for field in fields {
        let mut values = col().grow(1.0).min_w(0.0).gap(3.0).child(
            code(field["type"].as_str().unwrap_or("unknown").to_owned())
                .color(k.c.text_base)
                .selectable(true),
        );
        if let Some(description) = field["description"]
            .as_str()
            .filter(|text| !text.is_empty())
        {
            values = values.child(
                label(description.to_owned(), 11.0, 400.0)
                    .color(k.c.text_muted)
                    .selectable(true),
            );
        }
        for (property, key) in [
            ("allowedValues", "tools.allowedValues"),
            ("defaultValue", "tools.defaultValue"),
        ] {
            if let Some(value) = field[property]
                .as_str()
                .filter(|text| !text.is_empty() || property == "defaultValue")
            {
                values = values.child({
                    let prefix = format!("{}: ", tr(key));
                    let full = format!("{prefix}{value}");
                    let length = full.len();
                    label(full, 11.0, 400.0)
                        .color(k.c.text_faint)
                        .spans(vec![
                            rune::Span::new(prefix.len(), length)
                                .mono()
                                .color(k.c.text_muted),
                        ])
                        .selectable(true)
                });
            }
        }
        let required = field["required"] == true;
        rows = rows.child(
            row()
                .w_full()
                .items_start()
                .gap(if small { 9.0 } else { 12.0 })
                .py(9.0)
                .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
                .child(
                    col()
                        .w(field_width)
                        .min_w(0.0)
                        .gap(3.0)
                        .child(
                            code(field["name"].as_str().unwrap_or("").to_owned())
                                .color(k.c.text_base)
                                .selectable(true),
                        )
                        .child(
                            label(
                                tr(if required {
                                    "tools.required"
                                } else {
                                    "tools.optional"
                                }),
                                10.0,
                                400.0,
                            )
                            .color(if required {
                                k.c.text_accent
                            } else {
                                k.c.text_faint
                            }),
                        ),
                )
                .child(values),
        );
    }
    section = section.child(
        if tool["fields"]
            .as_array()
            .is_some_and(|fields| !fields.is_empty())
        {
            rows
        } else {
            label(tr("tools.noParameters"), 11.0, 400.0)
                .color(k.c.text_faint)
                .pt(2.0)
                .pb(10.0)
        },
    );
    content = content.child(section);
    if let Some(guidelines) = tool["promptGuidelines"]
        .as_array()
        .filter(|items| !items.is_empty())
    {
        let mut list = col().w_full().pl(18.0);
        for guideline in guidelines.iter().filter_map(Value::as_str) {
            list = list.child(
                label(guideline.to_owned(), 11.0, 400.0)
                    .color(k.c.text_muted)
                    .selectable(true),
            );
        }
        content = content.child(
            col()
                .w_full()
                .gap(7.0)
                .child(heading("tools.guidelines", k))
                .child(list),
        );
    }
    content
}
pub fn toolbar(s: &AppState, k: &Kit, tools: bool) -> El {
    let selected = s.inspection.active == Some(if tools { Tab::Tools } else { Tab::System });
    let active = tools
        && s.inspection
            .tools
            .as_ref()
            .is_some_and(|items| items.iter().any(|tool| tool["active"] == true));
    row()
        .h(crate::theme::TOOLBAR_HEIGHT)
        .px(12.0)
        .gap(6.0)
        .center_y()
        .fill(if selected {
            k.c.layer_03
        } else {
            rune::Color::TRANSPARENT
        })
        .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
        .child(col().absolute(0.0, 0.0).w_full().h(2.0).fill(if selected {
            k.c.text_accent
        } else {
            rune::Color::TRANSPARENT
        }))
        .hover_fill(k.c.hover)
        .disabled(s.client.is_none())
        .checked(selected)
        .role("button")
        .label(tr(if tools {
            "tools.title"
        } else {
            "system.prompt"
        }))
        .focusable(true)
        .hit()
        .on_press(move |s: &mut AppState| s.info_panel(tools))
        .child(
            rune::icon(
                if tools {
                    &crate::icons::TOOLS
                } else {
                    &crate::icons::FILE
                },
                12.0,
            )
            .color(if active {
                k.c.text_accent
            } else {
                k.c.text_muted
            }),
        )
        .child(
            label(tr(if tools { "工具" } else { "系统" }), 12.0, 400.0).color(if selected {
                k.c.text_base
            } else {
                k.c.text_muted
            }),
        )
        .key(if tools { "tools-info" } else { "system-info" })
}
pub fn view(s: &AppState, k: &Kit, layers: &mut Vec<El>, selection: rune::Color) {
    let Some(tab) = s.inspection.active else {
        return;
    };
    let rect = s.session_info.rect;
    let width = rect[2].max(200.0);
    let height = (s.workspace.viewport[1] * 0.75)
        .min(600.0)
        .max(if tab == Tab::Tools { 240.0 } else { 220.0 });
    let body = if let Some(error) = s.inspection.error.as_ref() {
        col()
            .w_full()
            .padding(16.0)
            .child(label(error.clone(), 12.0, 400.0).color(k.c.text_muted))
    } else if tab == Tab::System {
        col()
            .w_full()
            .min_h(0.0)
            .grow(1.0)
            .scroll(ScrollSpec::default())
            .px(16.0)
            .py(12.0)
            .child(
                if let Some(prompt) = s.inspection.prompt.as_ref().filter(|text| !text.is_empty()) {
                    text(prompt.clone())
                        .font(TextStyle::new(12.0, 400.0).mono().lh(19.2))
                        .color(k.c.text_muted)
                        .wrap()
                        .w_full()
                        .selectable(true)
                        .key("system-prompt-text")
                } else {
                    empty(
                        if s.inspection.loading {
                            "system.loading"
                        } else if s.inspection.prompt.is_some() {
                            "system.empty"
                        } else {
                            "system.load"
                        },
                        k,
                    )
                    .key("system-prompt-state")
                },
            )
    } else {
        let sidebar_width = if s.workspace.viewport[0] <= 640.0 {
            112.0
        } else {
            (width * 0.26).clamp(112.0, 220.0)
        };
        let mut list = col().w_full();
        let active: Vec<&Value> = s
            .inspection
            .tools
            .as_ref()
            .into_iter()
            .flatten()
            .filter(|tool| tool["active"] == true)
            .collect();
        for tool in &active {
            let name = tool["name"].as_str().unwrap_or("").to_owned();
            let selected = name == s.inspection.selected;
            let value = name.clone();
            list = list.child(
                row()
                    .w_full()
                    .min_h(38.0)
                    .px(12.0)
                    .py(8.0)
                    .center_y()
                    .fill(if selected { selection } else { k.c.layer_01 })
                    .border_sides(
                        [0.0, 0.0, 1.0, if selected { 2.0 } else { 0.0 }],
                        if selected {
                            k.c.text_accent
                        } else {
                            k.c.border_weak
                        },
                    )
                    .hover_fill(k.c.hover)
                    .role("button")
                    .label(name.clone())
                    .checked(selected)
                    .focusable(true)
                    .hit()
                    .on_press(move |s: &mut AppState| s.inspection.selected = value.clone())
                    .child(
                        text(name.clone())
                            .font(TextStyle::new(11.0, 600.0).mono().lh(17.0))
                            .color(if selected {
                                k.c.text_base
                            } else {
                                k.c.text_muted
                            })
                            .wrap()
                            .w_full(),
                    )
                    .key(format!("tool-detail-{name}")),
            );
        }
        let key = if s.inspection.tools.is_some() {
            "tools.noTools"
        } else if s.inspection.loading {
            "tools.loading"
        } else {
            "tools.load"
        };
        if active.is_empty() {
            list = list.child(empty(key, k));
        }
        let selected = active
            .iter()
            .find(|tool| tool["name"] == s.inspection.selected)
            .copied()
            .or_else(|| active.first().copied());
        let detail_width = (width - sidebar_width).max(1.0);
        row()
            .w_full()
            .h_full()
            .min_h(0.0)
            .child(
                col()
                    .w(sidebar_width)
                    .h_full()
                    .min_h(0.0)
                    .fill(k.c.layer_01)
                    .border_sides([0.0, 1.0, 0.0, 0.0], k.c.border_weak)
                    .scroll(ScrollSpec::default())
                    .child(list)
                    .key("tool-definitions-list"),
            )
            .child(
                col()
                    .grow(1.0)
                    .min_w(0.0)
                    .h_full()
                    .min_h(0.0)
                    .scroll(ScrollSpec::default())
                    .child(if let Some(tool) = selected {
                        detail(tool, k, detail_width, s.workspace.viewport[0] <= 640.0)
                    } else {
                        col().w_full().px(16.0).py(14.0).child(empty(key, k))
                    })
                    .key("tool-definition-scroll"),
            )
    };
    layers.push(
        col()
            .w(width)
            .h(height)
            .clip_rounded(0.0)
            .fill(k.c.layer_01)
            .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_weak)
            .shadow(10.0, 28.0, rune::Color::BLACK.alpha(0.10))
            .child(body)
            .hit()
            .key("system-tools-panel")
            .absolute(rect[0], rect[1] + rect[3]),
    );
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn agent_channels_style_only_generated_profiles_and_keep_utf8_ranges() {
        let raw = "Delegate a focused task to a configured subagent.\n- 中文 (Tools: read; Model: desktop-v1:channel/group/model)\n- inherited (Tools: read; Model: inherit)";
        let (text, ranges) = description_display("Agent", raw);
        assert!(text.contains("Model: group/model(channel))"));
        assert!(text.ends_with("Model: inherit)"));
        assert_eq!(ranges.len(), 1);
        assert_eq!(&text[ranges[0].clone()], "(channel)");
        assert_eq!(description_display("custom", raw).0, raw);
        assert!(description_display("custom", raw).1.is_empty());
        assert_eq!(
            description_display("Agent", "extension raw provider/model").0,
            "extension raw provider/model"
        );
    }
    #[test]
    fn active_tools_keep_valid_selection_and_clear_disabled_selection() {
        let mut s = AppState::new();
        s.startup.promoted = true;
        s.thinking = "auto".into();
        s.inspection.selected = "custom".into();
        s.inspection.signature = (s.tools.request, s.model_index, s.thinking.clone());
        s.system_info_done(Done{revision:s.revision,request:s.inspection.request,choice:0,result:Ok(json!({"state":{"systemPrompt":"prompt"},"tools":[{"name":"read","active":true,"fields":[]},{"name":"custom","active":true,"fields":[]}]}))});
        assert_eq!(s.inspection.selected, "custom");
        assert_eq!(s.thinking, "auto");
        assert_eq!(s.inspection.prompt.as_deref(), Some("prompt"));
        s.inspection.signature = (s.tools.request, s.model_index, s.thinking.clone());
        s.system_info_done(Done {
            revision: s.revision,
            request: s.inspection.request,
            choice: 0,
            result: Ok(
                json!({"state":{"systemPrompt":""},"tools":[{"name":"custom","active":false}]}),
            ),
        });
        assert!(s.inspection.selected.is_empty());
        assert_eq!(s.inspection.prompt.as_deref(), Some(""));
    }
    #[test]
    fn changed_choices_invalidate_pending_metadata_without_replacing_current_state() {
        let mut s = AppState::new();
        s.startup.promoted = true;
        s.inspection.prompt = Some("current".into());
        s.inspection.signature = (s.tools.request, s.model_index, s.thinking.clone());
        s.tools.request += 1;
        s.system_info_done(Done {
            revision: s.revision,
            request: s.inspection.request,
            choice: 0,
            result: Ok(json!({"state":{"systemPrompt":"old"},"tools":[]})),
        });
        assert_eq!(s.inspection.prompt.as_deref(), Some("current"));
    }
    #[test]
    fn stale_responses_do_not_replace_selected_session_or_tool() {
        let mut s = AppState::new();
        s.revision = 3;
        s.inspection.request = 2;
        s.inspection.prompt = Some("current".into());
        s.system_info_done(Done {
            revision: 2,
            request: 2,
            choice: 0,
            result: Ok(json!({"state":{"systemPrompt":"old"}})),
        });
        assert_eq!(s.inspection.prompt.as_deref(), Some("current"));
        s.system_info_done(Done {
            revision: 3,
            request: 1,
            choice: 0,
            result: Err("old".into()),
        });
        assert!(s.inspection.error.is_none());
    }
}
