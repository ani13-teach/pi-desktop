use crate::{
    i18n::{format, t},
    icons,
    state::AppState,
};
use rune::{El, ScrollSpec, TextStyle, col, icon, row, text};
use rune_kit::{Kit, TextInput};
static UP: rune::Icon = rune::Icon {
    name: "LINKED_UP",
    view: 24.0,
    body: r#"<path d="m6 12 6-6 6 6M12 6v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>"#,
};
fn action(
    label: &str,
    glyph: &'static rune::Icon,
    key: &str,
    disabled: bool,
    handler: impl Fn(&mut AppState) + 'static,
    k: &Kit,
) -> El {
    row()
        .size(30.0, 30.0)
        .center()
        .radius(4.0)
        .border(1.0, k.c.border_base)
        .fill(k.c.bg_base)
        .hover_fill(k.c.hover)
        .role("button")
        .label(t(label))
        .help(t(label))
        .focusable(true)
        .press_on_return()
        .hit()
        .on_press(handler)
        .disabled(disabled)
        .opacity(if disabled { 0.4 } else { 1.0 })
        .child(icon(glyph, 16.0).color(k.c.text_base))
        .key(key)
}
pub fn panel(s: &AppState, k: &Kit) -> El {
    let Some(tab) = s.files.active() else {
        return col();
    };
    let Some(data) = &tab.location else {
        return col();
    };
    let selected = data.selected.as_ref().and_then(|name| {
        data.entries
            .iter()
            .find(|entry| entry["name"].as_str() == Some(name) && entry["isDir"] == false)
    });
    let parent = data.parent.clone();
    let path = selected
        .and_then(|entry| entry["name"].as_str())
        .map(|name| format!("{}/{}", data.directory.trim_end_matches('/'), name));
    let source = tab.session.clone();
    let controls = row()
        .w_full()
        .center_y()
        .gap(6.0)
        .px(8.0)
        .py(8.0)
        .border_sides([0.0, 0.0, 1.0, 0.0], k.c.border_base)
        .child(action(
            "files.parentDirectory",
            &UP,
            "linked-parent",
            data.loading || parent.is_empty(),
            move |s| s.load_linked(parent.clone()),
            k,
        ))
        .child(
            TextInput::new(&data.address)
                .label(t("files.location"))
                .plain()
                .width(None)
                .height(30.0)
                .text_style(TextStyle::new(12.0, 400.0))
                .on_edit(|s: &mut AppState| {
                    &mut s
                        .files
                        .active_mut()
                        .unwrap()
                        .location
                        .as_mut()
                        .unwrap()
                        .address
                })
                .on_submit(|s: &mut AppState, _| {
                    let path = s
                        .files
                        .active()
                        .and_then(|tab| tab.location.as_ref())
                        .map(|data| data.address.text.clone());
                    if let Some(path) = path {
                        s.load_linked(path);
                    }
                })
                .build(k)
                .grow(1.0)
                .min_w(0.0)
                .px(8.0)
                .radius(4.0)
                .fill(k.c.bg_deep)
                .border(1.0, k.c.border_base)
                .key("linked-address"),
        )
        .child(action(
            "i18n.refresh",
            &icons::REFRESH,
            "linked-refresh",
            false,
            |s| s.linked_refresh(),
            k,
        ))
        .child(action(
            "files.viewContents",
            &icons::FILE,
            "linked-contents",
            data.loading || !data.error.is_empty() || path.is_none(),
            move |s| {
                if let Some(path) = &path {
                    s.open_file_path(path.clone(), Some(source.clone()), None);
                }
            },
            k,
        ));
    let mut body = col()
        .w_full()
        .gap(0.0)
        .role("listbox")
        .label(t("files.explorer"))
        .key(format!("linked-list-{}", tab.id));
    if data.loading || !data.error.is_empty() || data.entries.is_empty() {
        body = body.child(
            text(if data.loading {
                t("files.loading")
            } else if !data.error.is_empty() {
                t(&data.error)
            } else {
                t("files.emptyDirectory")
            })
            .font(TextStyle::new(12.0, 400.0))
            .color(if data.error.is_empty() {
                k.c.text_muted
            } else {
                rune::color::hex("#f87171").unwrap()
            })
            .wrap()
            .px(8.0)
            .py(8.0)
            .role(if data.error.is_empty() {
                "status"
            } else {
                "alert"
            }),
        );
    } else {
        for (index, entry) in data.entries.iter().enumerate() {
            let name = entry["name"].as_str().unwrap_or("").to_owned();
            let is_dir = entry["isDir"] == true;
            let path = format!("{}/{}", data.directory.trim_end_matches('/'), name);
            let full = path.clone();
            let session = tab.session.clone();
            let active = data.selected.as_deref() == Some(&name);
            body = body.child(
                row()
                    .w_full()
                    .h(32.0)
                    .px(8.0)
                    .gap(8.0)
                    .center_y()
                    .radius(4.0)
                    .fill(if active {
                        k.c.pressed
                    } else {
                        rune::Color::TRANSPARENT
                    })
                    .role("option")
                    .label(name.clone())
                    .checked(active)
                    .help(path.clone())
                    .focusable(true)
                    .press_on_return()
                    .hit()
                    .on_press(move |s: &mut AppState| {
                        if is_dir {
                            s.load_linked(path.clone());
                        } else if let Some(data) =
                            s.files.active_mut().and_then(|tab| tab.location.as_mut())
                        {
                            data.selected = Some(name.clone());
                        }
                    })
                    .on_double_press_tx(move |s: &mut AppState, _| {
                        if !is_dir {
                            s.linked_reveal(full.clone(), session.clone());
                        }
                    })
                    .child(crate::file_icons::view(
                        entry["icon"]
                            .as_str()
                            .unwrap_or(if is_dir { "_folder" } else { "_file" }),
                        16.0,
                        k,
                    ))
                    .child(
                        text(entry["name"].as_str().unwrap_or(""))
                            .font(TextStyle::new(12.0, 400.0))
                            .color(k.c.text_base)
                            .truncate()
                            .min_w(0.0)
                            .grow(1.0),
                    )
                    .key(format!("linked-entry-{}-{index}", tab.id)),
            );
        }
    }
    col()
        .w_full()
        .grow(1.0)
        .min_h(0.0)
        .role("region")
        .label(t("files.explorer"))
        .child(controls)
        .child(
            col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .scroll(ScrollSpec::default())
                .px(8.0)
                .py(8.0)
                .child(body)
                .key(format!("linked-scroll-{}", tab.id)),
        )
        .key("linked-explorer")
}
pub fn written(s: &AppState, index: usize, k: &Kit) -> El {
    let mut list = row()
        .w_full()
        .flex_wrap()
        .gap(6.0)
        .center_y()
        .mt(-2.0)
        .role("group")
        .label(t("chat.filesWritten"));
    {
        for (file_index, file) in s.written_files(index).iter().enumerate() {
            let path = file["filePath"].as_str().unwrap_or("").to_owned();
            let name = file["name"].as_str().unwrap_or("");
            let session = s.selected.clone();
            let reveal = path.clone();
            let reveal_session = session.clone();
            list = list.child(
                row()
                    .center_y()
                    .gap(4.0)
                    .px(8.0)
                    .py(2.0)
                    .radius(6.0)
                    .border(1.0, k.c.border_base)
                    .fill(crate::theme::build(&s.theme, k.dark).subtle)
                    .role("button")
                    .label(format("chat.openWrittenFile", &[("name", name)]))
                    .help(format!("{path}\n{}", t("chat.localFileOpenHint")))
                    .focusable(true)
                    .press_on_return()
                    .hit()
                    .on_press_tx(move |s: &mut AppState, tx| {
                        s.linked_click(path.clone(), session.clone(), tx)
                    })
                    .on_double_press_tx(move |s: &mut AppState, _| {
                        s.linked_reveal(reveal.clone(), reveal_session.clone())
                    })
                    .child(crate::file_icons::view(
                        file["icon"].as_str().unwrap_or("_file"),
                        12.0,
                        k,
                    ))
                    .child(
                        text(name)
                            .font(TextStyle::new(12.0, 400.0).mono().lh(18.0))
                            .color(k.c.text_base),
                    )
                    .key(format!("written-{index}-{file_index}")),
            );
        }
    }
    list
}
