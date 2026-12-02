use rune::Icon;
pub fn brand(size: f32) -> rune::El {
    static PIXELS: std::sync::LazyLock<rune::Pixels> = std::sync::LazyLock::new(|| {
        let image = image::load_from_memory(include_bytes!("../../public/icons/icon-192.png"))
            .expect("application icon")
            .to_rgba8();
        let pixels = rune::Pixels::new();
        pixels.set(image.width(), image.height(), image.into_raw());
        pixels
    });
    rune::row()
        .size(size, size)
        .pixels_fit(&PIXELS, rune::SurfaceFit::Fit)
}
pub static STEER: Icon = Icon {
    name: "STEER",
    view: 10.0,
    body: r#"<path d="M5 1 L9 5 L5 9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M1 5H9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>"#,
};
pub static FOLLOW_UP: Icon = Icon {
    name: "FOLLOW_UP",
    view: 10.0,
    body: r#"<path d="M5 1V6M2.5 3.5 5 1 7.5 3.5M2 9H8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>"#,
};
pub static STOP: Icon = Icon {
    name: "STOP",
    view: 10.0,
    body: r#"<rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill="currentColor"/>"#,
};
macro_rules! icon {
    ($name:ident,$path:expr) => {
        pub static $name: Icon = Icon {
            name: stringify!($name),
            view: 24.0,
            body: $path,
        };
    };
}
icon!(
    SHIELD,
    r#"<path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="m8.5 12 2.5 2.5 4.5-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    RECALL,
    r#"<polyline points="9 14 4 9 9 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 20v-7a4 4 0 0 0-4-4H4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    REFRESH,
    r#"<path d="M20 7v5h-5M20 12a8 8 0 1 0-2.3 5.7M20 12l-4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    PLUS,
    r#"<path d="M12 4v16M4 12h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>"#
);
icon!(
    SEARCH,
    r#"<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-4-4" stroke="currentColor" stroke-width="2"/>"#
);
icon!(
    SIDEBAR,
    r#"<rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 3v18" stroke="currentColor" stroke-width="2"/>"#
);
icon!(
    FOLDER,
    r#"<path d="M3 5h6l2 3h10v12H3Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>"#
);
icon!(
    CLOCK,
    r#"<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    HISTORY,
    r#"<path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v6l4 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    TOOLS,
    r#"<path d="M14 6a5 5 0 0 0-6 6L3 17a3 3 0 0 0 4 4l5-5a5 5 0 0 0 6-6l-3 3-4-4Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    FILE,
    r#"<path d="M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6M9 17h6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>"#
);
icon!(
    THINKING,
    r#"<path d="M9.5 2A5.5 5.5 0 0 0 4 7.5c0 1.7.78 3.21 2 4.21V14a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1v-2.29c1.22-1 2-2.51 2-4.21A5.5 5.5 0 0 0 9.5 2zM7 18h5M8 21h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    THINKING_ACTIVE,
    r##"<path d="M9.5 2A5.5 5.5 0 0 0 4 7.5c0 1.7.78 3.21 2 4.21V14a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1v-2.29c1.22-1 2-2.51 2-4.21A5.5 5.5 0 0 0 9.5 2z" fill="#facc15" fill-opacity="0.18" stroke="#d4a017" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 18h5M8 21h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>"##
);
icon!(
    IMAGE,
    r#"<rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8" cy="8" r="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m3 17 6-6 4 4 3-3 5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>"#
);
icon!(
    SEND,
    r#"<path d="M3 12h17M14 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    TERMINAL,
    r#"<path d="m4 6 6 6-6 6M12 18h8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    CLOSE,
    r#"<path d="m6 6 12 12M6 18 18 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>"#
);
icon!(
    CHANGES,
    r#"<path d="M3 6h18M3 18h18" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8" cy="6" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="16" cy="18" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/>"#
);
icon!(
    UPLOAD,
    r#"<path d="M12 16V4m-5 5 5-5 5 5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    DOWNLOAD,
    r#"<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    WRAP,
    r#"<path d="M3 6h18M3 12h15a3 3 0 1 1 0 6h-4m2-2-2 2 2 2M3 18h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    MENTION,
    r#"<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    SUN,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.42-1.41M17.66 6.34l1.41-1.41"/></g>"#
);
icon!(
    MOON,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></g>"#
);
icon!(
    MONITOR,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></g>"#
);
icon!(
    PINE,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c-.9 2.5-2.3 4.2-4.5 6h3c-1 2.1-2.6 3.7-5 5.3h4c-.7 2-1.9 3.8-3.7 5.4h12.4c-1.8-1.6-3-3.4-3.7-5.4h4c-2.4-1.6-4-3.2-5-5.3h3c-2.2-1.8-3.6-3.5-4.5-6ZM12 20v2"/></g>"#
);
icon!(
    MIST,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3S6 10 6 14a6 6 0 0 0 12 0c0-4-6-11-6-11ZM9 15c.5 1.4 1.5 2.2 3 2.5"/></g>"#
);
icon!(
    ROSE,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 13.5c-3.2 0-5.5-1.8-5.5-4.6S8.6 4.2 11.8 4.2c2.7 0 4.8 1.7 4.8 4.2 0 2.2-1.6 3.7-3.8 3.7-1.8 0-3-1-3-2.4 0-1.2.9-2 2-2 1 0 1.6.5 1.6 1.3M12 13.5v7.5M12 18c-1.7-1.8-3.6-2.2-5.2-1.2 1.1 1.9 3.1 2.6 5.2 1.2ZM12 17c1.3-2 3.3-2.4 5-1.5-1.1 1.8-3 2.4-5 1.5Z"/></g>"#
);
icon!(
    PALETTE,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.4-3.4 1.5 1.5 0 0 1 1.1-2.6H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8Z"/><path d="M7 10h.01M10 6.5h.01M15 7h.01M17 10.5h.01" stroke-width="3"/></g>"#
);
icon!(
    CHAT,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5ZM8 11h.01M12 11h.01M16 11h.01"/></g>"#
);
icon!(
    INFO,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/></g>"#
);
icon!(
    MODEL,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 15h3M1 9h3M1 15h3"/></g>"#
);
icon!(
    SKILL,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 2-10 5 10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5"/></g>"#
);
icon!(
    AGENT,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="7" width="14" height="11" rx="2"/><path d="M9 11h.01M15 11h.01M9 15h6M12 7V4M10 4h4"/></g>"#
);
icon!(
    CHECK,
    r#"<polyline points="20 6 9 17 4 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>"#
);
icon!(
    EDIT_FROM,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 10 20 15 15 20"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/></g>"#
);
icon!(
    FORK,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="3" r="2"/><path d="M6 5v12M6 9h8a4 4 0 0 1 4 4v4"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></g>"#
);
icon!(
    COPY,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></g>"#
);
icon!(
    PLUG,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7V2M15 7V2M6 13V8a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v5a6 6 0 0 1-12 0ZM12 19v3"/></g>"#
);
icon!(
    MCP_CUBE,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5v8l-9 5-9-5V8l9-5Z"/><path d="m3 8 9 5 9-5M12 13v8M7.5 5.5l9 5"/></g>"#
);
icon!(
    GLOBE,
    r#"<g fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></g>"#
);
icon!(
    GEAR,
    r#"<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m9 3 6 0 1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>"#
);
