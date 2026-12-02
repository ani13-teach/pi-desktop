use serde_json::{Value, json};
use std::time::{Duration, Instant};

const SAVE_DELAY: Duration = Duration::from_millis(200);
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Fault {
    Unavailable,
    Conflict,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Read {
    Initial,
    Remote,
    Retry,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Read(Read),
    Write,
}
#[derive(Clone, Debug)]
struct Pending {
    token: u64,
    kind: Kind,
    version: u64,
    draft: Value,
}
#[derive(Clone, Debug)]
pub struct Work {
    pub token: u64,
    pub command: Value,
}
pub struct Draft {
    request: String,
    revision: String,
    client: String,
    seq: u64,
    ticket: u64,
    pub value: Value,
    pub stamp: Value,
    pub loaded: bool,
    pub fault: Option<Fault>,
    version: u64,
    saved: u64,
    due: Option<Instant>,
    read: Option<Read>,
    pending: Option<Pending>,
}
fn valid(value: &Value) -> bool {
    value["text"]
        .as_str()
        .is_some_and(|text| text.encode_utf16().count() <= 4000)
        && value.get("option").is_none_or(|option| {
            option
                .as_str()
                .is_some_and(|option| option.encode_utf16().count() <= 1024)
        })
}
impl Draft {
    pub fn new(request: String, revision: String, client: String) -> Self {
        Self {
            request,
            revision,
            client,
            seq: 0,
            ticket: 0,
            value: json!({"text":""}),
            stamp: Value::Null,
            loaded: false,
            fault: None,
            version: 0,
            saved: 0,
            due: None,
            read: Some(Read::Initial),
            pending: None,
        }
    }
    pub fn loading(&self) -> bool {
        self.read.is_some()
            || self
                .pending
                .as_ref()
                .is_some_and(|pending| matches!(pending.kind, Kind::Read(_)))
    }
    pub fn busy(&self) -> bool {
        self.pending.is_some()
    }
    pub fn edit(&mut self, value: Value, now: Instant) -> bool {
        if !value["text"]
            .as_str()
            .is_some_and(|text| text.encode_utf16().count() <= 4000)
            || value
                .get("option")
                .is_some_and(|option| !option.is_string())
            || self.value == value
        {
            return false;
        }
        self.value = value;
        self.version += 1;
        self.due.get_or_insert(now + SAVE_DELAY);
        true
    }
    pub fn flush(&mut self, now: Instant) {
        if self.saved != self.version {
            self.due = Some(now);
        }
    }
    pub fn ready(&self) -> bool {
        self.loaded
            && self.fault.is_none()
            && !self.loading()
            && !self.busy()
            && self.saved == self.version
    }
    pub fn next_due(&self) -> Option<Instant> {
        if self.busy() || self.loading() || !self.loaded || self.fault.is_some() {
            None
        } else {
            self.due
        }
    }
    pub fn retry(&mut self) -> bool {
        if self.busy() || self.fault == Some(Fault::Conflict) {
            return false;
        }
        self.read = Some(Read::Retry);
        true
    }
    pub fn load_remote(&mut self) -> bool {
        if self.busy() {
            return false;
        }
        self.read = Some(Read::Remote);
        true
    }
    fn command(&mut self, action: &str) -> Value {
        self.seq += 1;
        json!({"type":"grill_draft","action":action,"requestId":self.request,"revision":self.revision,"clientId":self.client,"editSeq":self.seq,"expectedStamp":self.stamp})
    }
    pub fn clear_command(&mut self, expected: Value) -> Value {
        let mut command = self.command("clear");
        command["expectedStamp"] = expected;
        command
    }
    pub fn poll(&mut self, now: Instant) -> Option<Work> {
        if self.busy() {
            return None;
        }
        let kind = if let Some(read) = self.read.take() {
            Kind::Read(read)
        } else {
            if self.fault.is_some() || !self.loaded || self.due.is_none_or(|due| now < due) {
                return None;
            }
            self.due = None;
            Kind::Write
        };
        let mut command = self.command(if matches!(kind, Kind::Read(_)) {
            "read"
        } else {
            "write"
        });
        if kind == Kind::Write {
            command["draft"] = self.value.clone();
        }
        self.ticket += 1;
        let token = self.ticket;
        self.pending = Some(Pending {
            token,
            kind,
            version: self.version,
            draft: self.value.clone(),
        });
        Some(Work { token, command })
    }
    pub fn finish(&mut self, token: u64, result: Result<Value, String>, now: Instant) -> bool {
        if self
            .pending
            .as_ref()
            .is_none_or(|pending| pending.token != token)
        {
            return false;
        }
        let pending = self.pending.take().unwrap();
        let value = match result {
            Ok(value) => value,
            Err(_) => {
                self.fault = Some(Fault::Unavailable);
                return true;
            }
        };
        if value["conflict"] == true {
            self.fault = Some(Fault::Conflict);
            return true;
        }
        if !valid(&value["current"])
            || value.get("stamp").is_none()
            || (!value["stamp"].is_null() && !value["stamp"].is_string())
            || !value["conflict"].is_boolean()
        {
            self.fault = Some(Fault::Unavailable);
            return true;
        }
        match pending.kind {
            Kind::Read(Read::Initial | Read::Remote) => {
                self.stamp = value["stamp"].clone();
                self.loaded = true;
                self.fault = None;
                // A remote read never writes or refreshes the store's stamp.
                if self.version == pending.version {
                    self.value = value["current"].clone();
                    self.saved = self.version;
                    self.due = None;
                }
            }
            Kind::Read(Read::Retry) => {
                if value["stamp"] != self.stamp && value["current"] != pending.draft {
                    self.fault = Some(Fault::Conflict);
                    return true;
                }
                self.stamp = value["stamp"].clone();
                self.loaded = true;
                self.fault = None;
                self.due = Some(now);
            }
            Kind::Write => {
                self.stamp = value["stamp"].clone();
                self.saved = pending.version;
                self.loaded = true;
                self.fault = None;
                if self.saved == self.version {
                    self.due = None;
                } else {
                    self.due.get_or_insert(now);
                }
            }
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn result(text: &str, stamp: Value) -> Value {
        json!({"current":{"text":text},"stamp":stamp,"conflict":false})
    }
    fn fresh(t: Instant) -> Draft {
        let mut d = Draft::new("request".into(), "revision".into(), "client".into());
        let work = d.poll(t).unwrap();
        assert_eq!(work.command["action"], "read");
        d.finish(work.token, Ok(result("", Value::Null)), t);
        d
    }
    #[test]
    fn long_original_option_stays_selected_when_the_store_rejects_it() {
        let t = Instant::now();
        let mut d = fresh(t);
        let option = "x".repeat(1025);
        assert!(d.edit(json!({"text":"","option":option}), t));
        d.flush(t);
        let work = d.poll(t).unwrap();
        assert_eq!(work.command["draft"]["option"], option);
        d.finish(work.token, Err("Invalid draft".into()), t);
        assert_eq!(d.value["option"], option);
        assert_eq!(d.fault, Some(Fault::Unavailable));
        assert!(!d.ready());
    }
    #[test]
    fn reading_never_rewrites_the_remote_stamp_or_creates_a_save() {
        let t = Instant::now();
        let mut d = Draft::new("r".into(), "v".into(), "c".into());
        assert!(d.loading());
        let w = d.poll(t).unwrap();
        assert_eq!(w.command["editSeq"], 1);
        d.finish(w.token, Ok(result("restored", json!("old-stamp"))), t);
        assert_eq!(d.value["text"], "restored");
        assert_eq!(d.stamp, "old-stamp");
        assert!(d.ready());
        assert!(d.poll(t + Duration::from_secs(10)).is_none());
    }
    #[test]
    fn rapid_edits_use_a_fixed_window_and_write_the_last_character_once() {
        let t = Instant::now();
        let mut d = fresh(t);
        for i in 0..50 {
            d.edit(
                json!({"text":format!("typed-{i}")}),
                t + Duration::from_millis(i * 3),
            );
        }
        assert!(!d.ready());
        assert!(d.poll(t + Duration::from_millis(199)).is_none());
        let w = d.poll(t + SAVE_DELAY).unwrap();
        assert_eq!(w.command["draft"]["text"], "typed-49");
        assert_eq!(w.command["expectedStamp"], Value::Null);
        assert_eq!(w.command["editSeq"], 2);
        d.finish(w.token, Ok(result("typed-49", json!("saved"))), t);
        assert!(d.ready());
        assert!(d.poll(t + Duration::from_secs(10)).is_none());
    }
    #[test]
    fn explicit_flush_awaits_the_latest_save_and_preserves_edits_during_a_write() {
        let t = Instant::now();
        let mut d = fresh(t);
        d.edit(json!({"text":"first"}), t);
        d.flush(t);
        let first = d.poll(t).unwrap();
        d.edit(json!({"text":"last 中文🙂"}), t);
        assert!(d.poll(t + SAVE_DELAY).is_none());
        d.finish(
            first.token,
            Ok(result("first", json!("one"))),
            t + SAVE_DELAY,
        );
        assert!(!d.ready());
        let last = d.poll(t + SAVE_DELAY).unwrap();
        assert_eq!(last.command["draft"]["text"], "last 中文🙂");
        assert_eq!(last.command["expectedStamp"], "one");
        d.finish(last.token, Ok(result("last 中文🙂", json!("two"))), t);
        assert!(d.ready());
        assert_eq!(d.value["text"], "last 中文🙂");
    }
    #[test]
    fn failed_saves_keep_visible_input_and_require_explicit_retry_before_submission() {
        let t = Instant::now();
        let mut d = fresh(t);
        d.edit(json!({"text":"keep"}), t);
        d.flush(t);
        let w = d.poll(t).unwrap();
        d.finish(w.token, Err("disk error".into()), t);
        assert!(!d.ready());
        assert_eq!(d.fault, Some(Fault::Unavailable));
        assert_eq!(d.value["text"], "keep");
        assert!(d.poll(t + Duration::from_secs(100)).is_none());
        assert!(d.retry());
        let read = d.poll(t).unwrap();
        d.finish(read.token, Ok(result("", Value::Null)), t);
        let write = d.poll(t).unwrap();
        assert_eq!(write.command["draft"]["text"], "keep");
        d.finish(write.token, Ok(result("keep", json!("saved"))), t);
        assert!(d.ready());
    }
    #[test]
    fn a_retry_detects_remote_changes_and_never_silently_overwrites_them() {
        let t = Instant::now();
        let mut d = fresh(t);
        d.edit(json!({"text":"local"}), t);
        d.flush(t);
        let w = d.poll(t).unwrap();
        d.finish(w.token, Err("disk".into()), t);
        d.retry();
        let r = d.poll(t).unwrap();
        d.finish(r.token, Ok(result("remote", json!("new"))), t);
        assert_eq!(d.fault, Some(Fault::Conflict));
        assert_eq!(d.value["text"], "local");
        assert!(!d.retry());
        assert!(d.poll(t + Duration::from_secs(20)).is_none());
        assert!(d.load_remote());
        let r = d.poll(t).unwrap();
        d.finish(r.token, Ok(result("remote", json!("new"))), t);
        assert_eq!(d.value["text"], "remote");
        assert!(d.ready());
        assert!(d.poll(t + Duration::from_secs(20)).is_none());
    }
    #[test]
    fn an_uncertain_write_can_retry_when_the_remote_already_contains_the_exact_local_draft() {
        let t = Instant::now();
        let mut d = fresh(t);
        d.edit(json!({"text":"same"}), t);
        d.flush(t);
        let w = d.poll(t).unwrap();
        d.finish(w.token, Err("lost reply".into()), t);
        d.retry();
        let r = d.poll(t).unwrap();
        d.finish(r.token, Ok(result("same", json!("accepted"))), t);
        assert_eq!(d.fault, None);
        let w = d.poll(t).unwrap();
        assert_eq!(w.command["expectedStamp"], "accepted");
    }
    #[test]
    fn stale_completions_do_not_consume_new_work_or_overwrite_its_draft() {
        let t = Instant::now();
        let mut d = fresh(t);
        d.edit(json!({"text":"new"}), t);
        d.flush(t);
        let w = d.poll(t).unwrap();
        assert!(!d.finish(w.token - 1, Ok(result("obsolete", json!("obsolete"))), t));
        assert!(d.busy());
        assert_eq!(d.value["text"], "new");
        assert!(!d.retry());
        assert!(!d.load_remote());
        d.finish(w.token, Ok(result("new", json!("correct"))), t);
        assert!(d.ready());
    }
    #[test]
    fn compare_and_clear_uses_the_stamp_captured_before_submission() {
        let t = Instant::now();
        let mut d = fresh(t);
        d.stamp = json!("submitted");
        let submitted = d.stamp.clone();
        d.stamp = json!("other-window");
        let clear = d.clear_command(submitted);
        assert_eq!(clear["expectedStamp"], "submitted");
        assert_eq!(clear["requestId"], "request");
        assert_eq!(clear["revision"], "revision");
        assert_eq!(clear["clientId"], "client");
        assert_eq!(clear["editSeq"], 2);
    }
    #[test]
    fn invalid_remote_or_local_values_cannot_replace_the_draft_or_be_sent() {
        let t = Instant::now();
        let mut d = fresh(t);
        assert!(!d.edit(json!({"text":"🙂".repeat(2001)}), t));
        assert!(!d.edit(json!({"text":"ok","option":12}), t));
        assert!(d.ready());
        d.load_remote();
        let r = d.poll(t).unwrap();
        d.finish(
            r.token,
            Ok(json!({"current":{"text":5},"stamp":"new","conflict":false})),
            t,
        );
        assert_eq!(d.fault, Some(Fault::Unavailable));
        assert_eq!(d.value, json!({"text":""}));
    }
}
