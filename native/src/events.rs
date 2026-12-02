use serde_json::Value;

const MAX_EVENT_BYTES: usize = 4 * 1024 * 1024;

pub struct NamedEvent {
    pub event: String,
    pub data: Value,
}

pub struct EventDecoder {
    pending: Vec<u8>,
    scanned: usize,
    limit: usize,
}
impl Default for EventDecoder {
    fn default() -> Self {
        Self {
            pending: Vec::new(),
            scanned: 0,
            limit: MAX_EVENT_BYTES,
        }
    }
}
impl EventDecoder {
    pub fn agent() -> Self {
        Self {
            limit: 160 * 1024 * 1024,
            ..Self::default()
        }
    }
    fn oversized(&self) -> String {
        format!("事件超过 {} MiB", self.limit / (1024 * 1024))
    }
    pub fn push(&mut self, chunk: &[u8]) -> Result<Vec<Value>, String> {
        Ok(self
            .push_named(chunk)?
            .into_iter()
            .map(|e| e.data)
            .collect())
    }
    pub fn push_named(&mut self, chunk: &[u8]) -> Result<Vec<NamedEvent>, String> {
        self.pending.extend_from_slice(chunk);
        let mut events = Vec::new();
        loop {
            let start = self.scanned.saturating_sub(3);
            let end = (start..self.pending.len()).find_map(|i| {
                let rest = &self.pending[i..];
                if rest.starts_with(b"\n\n") {
                    Some((i, 2))
                } else if rest.starts_with(b"\r\n\r\n") {
                    Some((i, 4))
                } else {
                    None
                }
            });
            let Some((end, delimiter)) = end else {
                break;
            };
            if end > self.limit {
                return Err(self.oversized());
            }
            let text = std::str::from_utf8(&self.pending[..end]).map_err(|e| e.to_string())?;
            let data = text
                .lines()
                .filter_map(|line| {
                    line.strip_prefix("data:")
                        .map(|s| s.strip_prefix(' ').unwrap_or(s))
                })
                .collect::<Vec<_>>()
                .join("\n");
            if !data.is_empty() {
                events.push(NamedEvent {
                    event: text
                        .lines()
                        .filter_map(|line| line.strip_prefix("event:"))
                        .last()
                        .unwrap_or("message")
                        .trim()
                        .to_owned(),
                    data: serde_json::from_str(&data).map_err(|e| e.to_string())?,
                });
            }
            self.pending.drain(..end + delimiter);
            self.scanned = 0;
        }
        if self.pending.len() > self.limit {
            return Err(self.oversized());
        }
        if self.pending.is_empty() && self.pending.capacity() > MAX_EVENT_BYTES {
            self.pending = Vec::new();
        }
        self.scanned = self.pending.len();
        Ok(events)
    }
    pub fn finish(&self) -> Result<(), String> {
        if self.pending.iter().all(u8::is_ascii_whitespace) {
            Ok(())
        } else {
            Err("事件连接在消息接收完成前关闭".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unicode_events_survive_every_split_and_crlf() {
        let wire="data: {\"type\":\"message\",\"text\":\"中文🙂\"}\r\n\r\n: heartbeat\n\ndata: {\"type\":\"agent_settled\"}\n\n".as_bytes();
        for split in 0..=wire.len() {
            let mut decoder = EventDecoder::default();
            let mut values = decoder.push(&wire[..split]).unwrap();
            values.extend(decoder.push(&wire[split..]).unwrap());
            decoder.finish().unwrap();
            assert_eq!(values.len(), 2);
            assert_eq!(values[0]["text"], "中文🙂");
        }
        let mut decoder = EventDecoder::default();
        let values = wire
            .iter()
            .flat_map(|byte| decoder.push(&[*byte]).unwrap())
            .collect::<Vec<_>>();
        assert_eq!(values.len(), 2);
        decoder.finish().unwrap();
    }
    #[test]
    fn named_file_watch_events_survive_byte_boundaries() {
        let wire = "event: connected\ndata: {\"filePath\":\"中文.txt\"}\n\nevent: change\r\ndata: {\"size\":6}\r\n\r\n: ping\n\n";
        let mut decoder = EventDecoder::default();
        let events = wire
            .bytes()
            .flat_map(|b| decoder.push_named(&[b]).unwrap())
            .collect::<Vec<_>>();
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].event, "connected");
        assert_eq!(events[0].data["filePath"], "中文.txt");
        assert_eq!(events[1].event, "change");
        decoder.finish().unwrap();
    }
    #[test]
    fn agent_images_accept_large_byte_split_events_and_release_buffer() {
        let event = serde_json::json!({"type":"message_end","message":{"role":"user","content":[{"type":"image","data":"A".repeat(5*1024*1024),"mimeType":"image/png"}]}});
        let wire = format!("data: {event}\n\n").into_bytes();
        let mut decoder = EventDecoder::agent();
        let mut values = Vec::new();
        for chunk in wire.chunks(256 * 1024) {
            values.extend(decoder.push(chunk).unwrap());
        }
        assert_eq!(values, vec![event]);
        assert!(decoder.pending.capacity() <= MAX_EVENT_BYTES);
        decoder.finish().unwrap();
        assert!(EventDecoder::default().push(&wire).is_err());
    }
    #[test]
    fn rejects_incomplete_and_oversized_events() {
        let mut decoder = EventDecoder::default();
        decoder.push(b"data: {\"type\":").unwrap();
        assert!(decoder.finish().is_err());
        assert!(
            EventDecoder::default()
                .push(&vec![b'x'; MAX_EVENT_BYTES + 1])
                .is_err()
        );
        assert!(EventDecoder::default().push(b"data: invalid\n\n").is_err());
    }
}
