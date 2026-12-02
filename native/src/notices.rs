use crate::state::AppState;
use rune::{Color, El, TextStyle, Tx, col, row, text};
use rune_kit::Kit;
use serde_json::Value;
use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};

const LIMIT: usize = 5;
const VISIBLE: Duration = Duration::from_secs(5);
const MOTION: Duration = Duration::from_millis(180);

pub struct Notice {
    pub id: u64,
    pub message: String,
    pub kind: String,
    shown: Instant,
    exit: Option<Instant>,
}
pub struct Notices {
    pub visible: Vec<Notice>,
    pending: VecDeque<Notice>,
    sequence: u64,
    oldest: Option<u64>,
    remaining: Duration,
    last: Instant,
    hovered: Option<u64>,
    focused: Option<u64>,
    paint_at: Instant,
}
impl Default for Notices {
    fn default() -> Self {
        let now = Instant::now();
        Self {
            visible: Vec::new(),
            pending: VecDeque::new(),
            sequence: 0,
            oldest: None,
            remaining: VISIBLE,
            last: now,
            hovered: None,
            focused: None,
            paint_at: now,
        }
    }
}
impl Notices {
    fn paused(&self) -> bool {
        self.visible
            .iter()
            .any(|n| self.hovered == Some(n.id) || self.focused == Some(n.id))
    }
    fn accrue(&mut self, now: Instant) {
        let oldest = self.visible.first().map(|n| n.id);
        if oldest != self.oldest {
            self.oldest = oldest;
            self.remaining = VISIBLE;
        } else if oldest.is_some()
            && !self.paused()
            && !self.visible.iter().any(|n| n.exit.is_some())
        {
            self.remaining = self
                .remaining
                .saturating_sub(now.saturating_duration_since(self.last));
        }
        self.last = now;
        self.paint_at = now;
    }
    fn mark_exit(&mut self, now: Instant) {
        if !self.visible.iter().any(|n| n.exit.is_some()) {
            if let Some(first) = self.visible.first_mut() {
                first.exit = Some(now);
            }
        }
    }
    fn add(&mut self, message: &str, kind: &str, now: Instant) {
        let message = crate::composer::js_trim(message);
        if message.is_empty() {
            return;
        }
        self.advance(now);
        self.sequence += 1;
        let notice = Notice {
            id: self.sequence,
            message: message.to_owned(),
            kind: kind.to_owned(),
            shown: now,
            exit: None,
        };
        if self.visible.len() >= LIMIT || self.visible.iter().any(|n| n.exit.is_some()) {
            self.pending.push_back(notice);
            self.mark_exit(now);
        } else {
            self.visible.push(notice);
        }
        self.accrue(now);
    }
    fn pause(&mut self, id: u64, entered: bool, focus: bool, now: Instant) {
        self.advance(now);
        if entered && !self.visible.iter().any(|n| n.id == id) {
            return;
        }
        let slot = if focus {
            &mut self.focused
        } else {
            &mut self.hovered
        };
        if entered {
            *slot = Some(id);
        } else if *slot == Some(id) {
            *slot = None;
        }
        self.last = now;
    }
    fn advance(&mut self, now: Instant) -> bool {
        self.accrue(now);
        let mut changed = false;
        if let Some(index) = self.visible.iter().position(|n| {
            n.exit
                .is_some_and(|exit| now.saturating_duration_since(exit) >= MOTION)
        }) {
            let removed = self.visible.remove(index).id;
            if self.hovered == Some(removed) {
                self.hovered = None;
            }
            if self.focused == Some(removed) {
                self.focused = None;
            }
            while self.visible.len() < LIMIT {
                let Some(mut next) = self.pending.pop_front() else {
                    break;
                };
                next.shown = now;
                self.visible.push(next);
            }
            if !self.pending.is_empty() {
                self.mark_exit(now);
            }
            self.accrue(now);
            changed = true;
        }
        if !self.visible.is_empty()
            && !self.paused()
            && self.remaining.is_zero()
            && !self.visible.iter().any(|n| n.exit.is_some())
        {
            self.mark_exit(now);
            changed = true;
        }
        changed
    }
    fn animating(&self, now: Instant) -> bool {
        self.visible
            .iter()
            .any(|n| n.exit.is_some() || now.saturating_duration_since(n.shown) < MOTION)
    }
    fn next_wake(&self, now: Instant) -> Option<Duration> {
        if self.visible.is_empty() {
            return None;
        }
        if self.animating(now) {
            return Some(Duration::from_millis(16));
        }
        if self.paused() {
            None
        } else {
            Some(self.remaining)
        }
    }
}
impl AppState {
    pub fn receive_notice(&mut self, event: &Value) {
        if let Some(message) = event["message"].as_str() {
            self.notices.add(
                message,
                event["notifyType"].as_str().unwrap_or("info"),
                Instant::now(),
            );
        }
    }
    pub fn notices_tick(&mut self, tx: &mut Tx) -> bool {
        let now = Instant::now();
        let was_animating = self.notices.animating(self.notices.paint_at);
        let changed = self.notices.advance(now);
        if let Some(wake) = self.notices.next_wake(now) {
            tx.wake_after(wake);
        }
        changed || was_animating || self.notices.animating(now)
    }
}
fn pre_line(value: &str) -> String {
    value
        .split('\n')
        .map(|line| {
            line.split([' ', '\t', '\r', '\x0c'])
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect::<Vec<_>>()
        .join("\n")
}
fn ink(kind: &str, k: &Kit) -> Color {
    match kind {
        "error" => rune::color::hex("#ef4444").unwrap(),
        "warning" => rune::color::hex("#d97706").unwrap(),
        "success" => rune::color::hex("#10b981").unwrap(),
        _ => k.c.text_accent,
    }
}
pub fn view(s: &AppState, k: &Kit, reduced_motion: bool, layers: &mut Vec<El>) {
    if s.notices.visible.is_empty() {
        return;
    }
    let [x, y, w, _] = s.extension_dialog.bounds;
    if w <= 68.0 {
        return;
    }
    let mut shelf = col()
        .key("notice-shelf")
        .absolute(x + 16.0, y + 12.0)
        .w(w - 68.0)
        .items_end()
        .instant_changes()
        .transition_motion(rune::Anim::INSTANT, rune::Anim::INSTANT);
    for (index, notice) in s.notices.visible.iter().enumerate() {
        let now = s.notices.paint_at;
        let exiting = notice.exit.is_some();
        let age = now.saturating_duration_since(notice.exit.unwrap_or(notice.shown));
        let progress = (age.as_secs_f32() / MOTION.as_secs_f32()).clamp(0.0, 1.0);
        let animating = exiting || (!reduced_motion && age < MOTION);
        let amount = if reduced_motion {
            if exiting { 0.0 } else { 1.0 }
        } else if exiting {
            1.0 - rune::Easing::EASE_IN.eval(progress)
        } else {
            rune::Easing::EASE_OUT.eval(progress)
        };
        let id = notice.id;
        let content = col()
            .key(format!("notice-scroll-{id}"))
            .shrink()
            .min_w(0.0)
            .max_h(470.0)
            .py(14.0)
            .scroll(rune::ScrollSpec::default())
            .focusable(true)
            .role("group")
            .label(notice.message.clone())
            .on_focus_change(move |s: &mut AppState, focused, _| {
                s.notices.pause(id, focused, true, Instant::now())
            })
            .child(
                text(pre_line(&notice.message))
                    .key(format!("notice-text-{id}"))
                    .font(TextStyle::new(14.0, 400.0).lh(21.0))
                    .color(k.c.text_muted)
                    .wrap()
                    .selectable(true),
            );
        let mut card = row()
            .key(format!("notice-{id}"))
            .max_w((w - 68.0).min(620.0))
            .min_w(0.0)
            .min_h(60.0)
            .max_h(500.0)
            .gap(10.0)
            .px(12.0)
            .radius(14.0)
            .clip_rounded(14.0)
            .fill(k.c.bg_base)
            .border(1.0, k.c.border_weak.alpha(0.7))
            .shadow(1.0, 2.0, rune::color::hex("#0f172a").unwrap().alpha(0.05))
            .box_shadow(rune::Shadow {
                y: 10.0,
                blur: 28.0,
                spread: -14.0,
                color: rune::color::hex("#0f172a").unwrap().alpha(0.24),
                ..Default::default()
            })
            .opacity(amount)
            .offset(
                0.0,
                if exiting {
                    -5.0 * (1.0 - amount)
                } else {
                    -6.0 * (1.0 - amount)
                },
            )
            .scale(0.995 + 0.005 * amount)
            .hit()
            .transition_motion(rune::Anim::INSTANT, rune::Anim::INSTANT)
            .on_hover_change(move |s: &mut AppState, hovered, _| {
                s.notices.pause(id, hovered, false, Instant::now())
            })
            .child(
                col()
                    .w(7.0)
                    .min_w(7.0)
                    .pt(21.0)
                    .child(col().size(7.0, 7.0).radius(3.5).fill(ink(&notice.kind, k))),
            )
            .child(content);
        if animating {
            card = card.h(60.0 * amount).min_h(0.0).max_h(60.0 * amount);
        }
        shelf = shelf.child(card.mb(if index + 1 == s.notices.visible.len() {
            0.0
        } else {
            6.0 * if animating { amount } else { 1.0 }
        }));
    }
    layers.push(shelf);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn empty_js_whitespace_is_skipped_but_nel_and_duplicate_messages_survive() {
        let t = Instant::now();
        let mut q = Notices::default();
        q.add("\u{feff} \n", "info", t);
        assert!(q.visible.is_empty());
        q.add("\u{85}", "info", t);
        q.add("same", "warning", t);
        q.add("same", "error", t);
        assert_eq!(q.visible.len(), 3);
        assert_ne!(q.visible[1].id, q.visible[2].id);
        assert_eq!(q.visible[0].message, "\u{85}");
        assert_eq!(
            pre_line(" a \t b\n\n\u{a0}x\u{a0}\u{85}"),
            "a b\n\n\u{a0}x\u{a0}\u{85}"
        );
    }
    #[test]
    fn overflow_is_fifo_and_does_not_skip_pending_during_exit() {
        let t = Instant::now();
        let mut q = Notices::default();
        for i in 0..8 {
            q.add(&format!("n{i}"), "info", t);
        }
        assert_eq!(q.visible.len(), LIMIT);
        assert_eq!(q.pending.len(), 3);
        assert!(q.visible[0].exit.is_some());
        q.advance(t + MOTION);
        assert_eq!(
            q.visible
                .iter()
                .map(|n| n.message.as_str())
                .collect::<Vec<_>>(),
            vec!["n1", "n2", "n3", "n4", "n5"]
        );
        q.advance(t + MOTION + MOTION);
        q.advance(t + MOTION + MOTION + MOTION);
        assert_eq!(
            q.visible
                .iter()
                .map(|n| n.message.as_str())
                .collect::<Vec<_>>(),
            vec!["n3", "n4", "n5", "n6", "n7"]
        );
        assert!(q.pending.is_empty());
        assert!(q.visible.iter().all(|n| n.exit.is_none()));
    }
    #[test]
    fn hovering_any_visible_notice_pauses_remaining_time_without_resetting_it() {
        let t = Instant::now();
        let mut q = Notices::default();
        q.add("one", "info", t);
        q.add("two", "info", t);
        q.pause(2, true, false, t + Duration::from_secs(2));
        q.advance(t + Duration::from_secs(20));
        assert_eq!(q.remaining, Duration::from_secs(3));
        q.pause(2, false, false, t + Duration::from_secs(20));
        q.advance(t + Duration::from_secs(22));
        assert!(q.visible[0].exit.is_none());
        q.advance(t + Duration::from_secs(23));
        assert!(q.visible[0].exit.is_some());
        q.advance(t + Duration::from_secs(23) + MOTION);
        assert_eq!(q.visible[0].message, "two");
        assert_eq!(q.remaining, VISIBLE);
    }
    #[test]
    fn focus_survives_hover_exit_and_old_removal_cannot_unpause_new_focus() {
        let t = Instant::now();
        let mut q = Notices::default();
        q.add("one", "info", t);
        q.add("two", "info", t);
        q.pause(1, true, true, t);
        q.pause(2, true, false, t);
        q.pause(2, false, false, t);
        assert!(q.paused());
        q.pause(2, true, true, t);
        q.pause(1, false, true, t);
        assert_eq!(q.focused, Some(2));
        q.pause(99, true, false, t);
        assert_eq!(q.hovered, None);
        q.advance(t + VISIBLE);
        assert!(q.visible[0].exit.is_none());
    }
    #[test]
    fn oldest_expires_after_five_seconds_and_exit_is_not_paused() {
        let t = Instant::now();
        let mut q = Notices::default();
        q.add("one", "info", t);
        q.advance(t + VISIBLE);
        assert!(q.visible[0].exit.is_some());
        q.pause(1, true, false, t + VISIBLE);
        q.advance(t + VISIBLE + MOTION);
        assert!(q.visible.is_empty());
        assert!(q.next_wake(t + VISIBLE + MOTION).is_none());
    }
    #[test]
    fn long_notice_is_bounded_and_does_not_cover_sidebar_or_composer_at_both_sizes() {
        for width in [900.0, 1100.0] {
            let t = Instant::now();
            let mut s = AppState::new();
            s.selected = "fixture".into();
            s.phase = crate::state::Phase::Idle;
            s.messages = vec![
                serde_json::json!({"role":"assistant","content":[{"type":"text","text":"history ".repeat(300)}]}),
            ];
            s.notices.add(
                &("verylongword".repeat(200) + "\n" + &"line\n".repeat(80)),
                "warning",
                t,
            );
            s.notices.advance(t + MOTION);
            let mut rt = rune::Runtime::new(
                s,
                crate::view::view,
                (width, 650.0),
                rune::Env {
                    system_dark: false,
                    scale: 1.0,
                },
            );
            for _ in 0..12 {
                rt.frame(1.0 / 60.0);
            }
            let card = rt.presented("notice-1").expect("notice card").0;
            let viewport = rt.presented("notice-scroll-1").expect("scroll body").0;
            assert!(
                card[0] >= 260.0 && card[0] + card[2] <= width - 35.0,
                "{card:?}"
            );
            assert!(
                card[2] <= 620.1 && card[3] <= 500.1 && viewport[3] <= 470.1,
                "{card:?} {viewport:?}"
            );
            let body = rt.presented("notice-text-1").expect("wrapped text").0;
            assert!(
                body[2] <= viewport[2] + 0.1,
                "text exceeds its scroll viewport: {body:?} {viewport:?}"
            );
            assert!(rt.presented("composer").is_some());
        }
    }
    #[test]
    fn reduced_motion_shows_the_full_card_on_its_first_frame() {
        let t = Instant::now();
        let mut s = AppState::new();
        s.phase = crate::state::Phase::Idle;
        s.selected = "fixture".into();
        s.notices.add("line one\nline two\nline three", "info", t);
        let mut rt = rune::Runtime::new(
            s,
            |s: &AppState, cx: &mut rune::Cx<AppState>| {
                cx.reduced_motion(true);
                crate::view::view(s, cx)
            },
            (900.0, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..8 {
            rt.frame(1.0 / 60.0);
        }
        let (card, opacity) = rt.presented("notice-1").expect("reduced-motion card");
        assert_eq!(opacity, 1.0);
        assert!(card[3] > 60.0, "{card:?}");
    }
    #[test]
    fn native_notice_receipt_keeps_running_status_and_draft() {
        let mut s = AppState::new();
        s.notice = "正在执行 工具".into();
        s.draft = rune::TextEdit::new("new draft");
        s.receive_notice(
            &serde_json::json!({"message":"  original 中文  ","notifyType":"success"}),
        );
        assert_eq!(s.notices.visible[0].message, "original 中文");
        assert_eq!(s.notice, "正在执行 工具");
        assert_eq!(s.draft.text, "new draft");
    }
}
