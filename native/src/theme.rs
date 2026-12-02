use rune::{Color, TextStyle, color::hex};
use rune_kit::Kit;

pub const SIDEBAR_WIDTH: f32 = 260.0;
pub const TOOLBAR_HEIGHT: f32 = 36.0;
pub const CHAT_WIDTH: f32 = 820.0;
pub const THEMES: [&str; 6] = ["auto", "light", "dark", "mist", "rose", "pine"];
const CSS: &str = include_str!("../../public/theme.css");

pub struct Theme {
    pub kit: Kit,
    pub selected: Color,
    pub user: Color,
    pub tool: Color,
    pub subtle: Color,
}

fn css_color(value: &str) -> Option<Color> {
    if let Some(c) = hex(value) {
        return Some(c);
    }
    let parts = value
        .strip_prefix("rgba(")?
        .strip_suffix(')')?
        .split(',')
        .map(|s| s.trim().parse::<f32>().ok())
        .collect::<Option<Vec<_>>>()?;
    if parts.len() != 4 {
        return None;
    }
    Some(Color {
        r: rune::color::srgb_decode(parts[0] / 255.0),
        g: rune::color::srgb_decode(parts[1] / 255.0),
        b: rune::color::srgb_decode(parts[2] / 255.0),
        a: parts[3],
    })
}
pub fn build(preference: &str, system_dark: bool) -> Theme {
    let name = if preference == "auto" {
        if system_dark { "dark" } else { "light" }
    } else {
        preference
    };
    let dark = name == "dark" || name == "pine";
    let selector = format!("[data-theme=\"{name}\"]");
    let block = CSS
        .split_once(&selector)
        .and_then(|(_, s)| s.split_once('{'))
        .and_then(|(_, s)| s.split_once('}'))
        .map(|(s, _)| s)
        .unwrap_or("");
    let color = |name: &str| -> Color {
        let key = format!("--{name}:");
        block
            .split_once(&key)
            .and_then(|(_, s)| s.split_once(';'))
            .and_then(|(value, _)| css_color(value.trim()))
            .expect("Rust Pi theme color")
    };
    let bg = color("bg");
    let panel = color("bg-panel");
    let text = color("text");
    let muted = color("text-muted");
    let dim = color("text-dim");
    let border = color("border");
    let accent = color("accent");
    let hover = color("bg-hover");
    let selected = color("bg-selected");
    let contrast = color("accent-contrast");
    let mut k = Kit::neutral(dark);
    k.c.page = bg;
    k.c.bg_base = bg;
    k.c.bg_deep = panel;
    k.c.layer_01 = panel;
    k.c.layer_02 = hover;
    k.c.layer_03 = selected;
    k.c.bg_button_neutral = hover;
    k.c.bg_accent = accent;
    k.c.bg_contrast = accent;
    k.c.bg_icon_button_contrast = accent;
    k.c.submit_fg = contrast;
    k.c.submit_icon = contrast;
    k.c.text_base = text;
    k.c.text_strong = text;
    k.c.text_muted = muted;
    k.c.text_weak = muted;
    k.c.text_faint = dim;
    k.c.text_accent = accent;
    k.c.text_contrast = contrast;
    k.c.text_inverse = bg;
    k.c.icon_base = text;
    k.c.icon_muted = muted;
    k.c.icon_faint = dim;
    k.c.icon_accent = accent;
    k.c.border_base = border;
    k.c.border_muted = border;
    k.c.border_strong = border;
    k.c.border_weak = border;
    k.c.border_focus = accent;
    k.c.border_active = accent;
    k.c.hover = hover;
    k.c.pressed = selected;
    k.c.surface_base = panel;
    k.c.surface_weak = panel;
    k.c.surface_raised = bg;
    k.c.surface_raised_base = bg;
    k.c.surface_hover = hover;
    k.c.std_text = text;
    k.c.std_icon = muted;
    k.c.std_icon_strong = text;
    k.c.std_border = border;
    k.ty.ui = TextStyle::new(12.0, 400.0).lh(18.0);
    k.ty.ui_medium = TextStyle::new(12.0, 500.0).lh(18.0);
    k.ty.body = TextStyle::new(14.0, 400.0).lh(22.4);
    k.ty.body_medium = TextStyle::new(14.0, 500.0).lh(22.4);
    k.elevation.button_neutral.clear();
    k.radius.md = 7.0;
    k.radius.lg = 9.0;
    k.radius.xl = 14.0;
    Theme {
        kit: k,
        selected,
        user: color("user-bg"),
        tool: color("tool-bg"),
        subtle: color("bg-subtle"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn all_desktop_themes_have_native_colors() {
        for name in THEMES {
            let theme = build(name, false);
            assert_eq!(theme.kit.dark, name == "dark" || name == "pine");
        }
    }
    #[test]
    fn subtle_background_preserves_original_rgba_overlay() {
        let light = build("light", false).subtle;
        assert!((light.a - 0.035).abs() < 0.00001);
        assert!((light.r - rune::color::srgb_decode(37.0 / 255.0)).abs() < 0.00001);
        for name in ["dark", "mist", "rose", "pine"] {
            assert!((build(name, false).subtle.a - 0.04).abs() < 0.00001);
        }
    }
    #[test]
    fn light_theme_matches_desktop() {
        let t = build("light", false);
        assert_eq!(t.kit.c.bg_deep, hex("#f1f6fd").unwrap());
        assert_eq!(t.kit.c.text_accent, hex("#2563eb").unwrap());
    }
}
