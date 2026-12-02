use super::*;
use crate::state::Phase;
fn state() -> AppState {
    let mut s = AppState::new();
    s.selected = "fixture".into();
    s.revision = 3;
    s.phase = Phase::Idle;
    s.models = vec![json!({"provider":"p","id":"m"})];
    s.messages = vec![
        json!({"role":"assistant","timestamp":1000,"content":[{"type":"toolCall","id":"call-1","name":"bash","arguments":{"command":"echo 中文","private":"HIDDEN"}}]}),
        json!({"role":"toolResult","toolCallId":"call-1","content":[{"type":"text","text":"OUTPUT"}],"isError":false,"timestamp":4000}),
    ];
    s.entry_ids = vec!["assistant".into(), "result".into()];
    s.tool_scope();
    s
}
fn accept(s: &mut AppState, row: Value) {
    s.tool_cards.working = Some(7);
    s.tool_done(Done {
        revision: s.revision,
        session: s.selected.clone(),
        request: 7,
        source: source(s),
        result: Ok(json!({"items":[row]})),
    });
}
#[test]
fn collapsed_projection_omits_output_and_nonpreview_arguments_and_open_keeps_full_body() {
    let mut s = state();
    let value = source(&s);
    assert_eq!(
        value["items"][0]["block"]["arguments"],
        json!({"command":"echo 中文"})
    );
    assert_eq!(value["items"][0]["result"]["content"], json!([]));
    s.tool_cards.expanded.insert(key(&s, 0, 0));
    let value = source(&s);
    assert_eq!(value["items"][0]["block"]["arguments"]["private"], "HIDDEN");
    assert_eq!(value["items"][0]["result"]["content"][0]["text"], "OUTPUT");
}
#[test]
fn collapsed_custom_tool_input_keeps_streaming_marker_without_large_raw_copy() {
    let mut s = state();
    s.messages[0]["content"][0] = json!({"type":"toolCall","id":"custom","name":"custom","arguments":{"unrelated":1,"script":"x".repeat(100000)},"customInput":{"property":"script"}});
    let value = source(&s);
    assert_eq!(value["items"][0]["block"]["rawInput"], "");
    assert!(value.to_string().len() < 1000);
}
#[test]
fn cache_drops_changed_inputs_prepends_and_foreign_session_receipts() {
    let mut s = state();
    accept(&mut s, json!({"index":0,"blockIndex":0,"name":"bash"}));
    assert!(s.tool_display(0, 0).is_some());
    s.messages[0]["content"][0]["arguments"]["command"] = "changed".into();
    assert!(s.tool_display(0, 0).is_none());
    s.tool_cards.working = Some(10);
    s.tool_done(Done {
        revision: 1,
        session: "old".into(),
        request: 10,
        source: Value::Null,
        result: Ok(json!({"items":[]})),
    });
    assert_eq!(s.tool_cards.working, Some(10));
    s.selected = "other".into();
    assert!(s.tool_display(0, 0).is_none());
    assert!(s.tool_scope());
    assert!(s.tool_cards.rows.is_empty());
}
#[test]
fn tool_input_stream_matches_start_delta_end_without_clobbering_prior_text() {
    let mut s = state();
    s.messages = vec![json!({"role":"assistant","content":[{"type":"text","text":"retain"}]})];
    s.tool_delta(&json!({"type":"toolcall_start","contentIndex":1,"id":"live","toolName":"read","displayOrigin":"pi-subagents"}));
    s.tool_delta(&json!({"type":"toolcall_delta","contentIndex":1,"id":"live","toolName":"read","delta":"{\"path\":\"中文"}));
    assert_eq!(s.messages[0]["content"][0]["text"], "retain");
    assert_eq!(s.messages[0]["content"][1]["rawInput"], "{\"path\":\"中文");
    s.tool_delta(&json!({"type":"toolcall_end","contentIndex":1,"toolCall":{"id":"live","name":"read","arguments":{"path":"中文.txt"}}}));
    assert!(s.messages[0]["content"][1]["rawInput"].is_null());
    assert_eq!(s.messages[0]["content"][1]["arguments"]["path"], "中文.txt");
}
#[test]
fn partial_outputs_follow_original_shell_only_rule_and_actual_result_wins() {
    let mut s = state();
    s.tool_event(&json!({"type":"tool_execution_update","toolCallId":"call-1","toolName":"read","partialResult":{"content":[{"type":"text","text":"READ"}]}}));
    assert!(s.tool_cards.partial.is_empty());
    s.tool_event(&json!({"type":"tool_execution_update","toolCallId":"call-1","toolName":"bash","partialResult":{"content":[{"type":"text","text":"PARTIAL"}]}}));
    assert_eq!(s.tool_cards.partial.len(), 1);
    assert_eq!(results(&s)["call-1"]["content"][0]["text"], "OUTPUT");
    s.tool_event(&json!({"type":"tool_execution_end","toolCallId":"call-1"}));
    assert!(s.tool_cards.partial.is_empty());
    s.selected = "other".into();
    s.tool_event(&json!({"type":"tool_execution_update","toolCallId":"new","toolName":"powershell","partialResult":{"content":[]}}));
    assert_eq!(s.tool_cards.context, (s.revision, "other".into()));
    assert_eq!(s.tool_cards.partial.len(), 1);
}
#[test]
fn failure_retries_after_delay_and_new_source_does_not_apply_stale_output() {
    let mut s = state();
    s.tool_cards.working = Some(5);
    let before = Instant::now();
    s.tool_done(Done {
        revision: s.revision,
        session: s.selected.clone(),
        request: 5,
        source: source(&s),
        result: Err("offline".into()),
    });
    assert!(s.tool_cards.dirty);
    assert!(s.tool_cards.due.unwrap().duration_since(before) >= Duration::from_secs(4));
    let old = source(&s);
    s.messages[1]["isError"] = true.into();
    s.tool_cards.working = Some(6);
    s.tool_done(Done {
        revision: s.revision,
        session: s.selected.clone(),
        request: 6,
        source: old,
        result: Ok(json!({"items":[]})),
    });
    assert!(s.tool_cards.rows.is_empty());
    assert!(s.tool_cards.dirty);
}
#[test]
fn written_files_use_only_final_answer_turn_and_keep_path_fields_when_closed(){
    let mut s=state();s.messages=vec![json!({"role":"user","content":[{"type":"text","text":"turn"}]}),json!({"role":"assistant","content":[{"type":"toolCall","id":"w","name":"write","arguments":{"content":"HIDDEN".repeat(1000),"path":"中文.ts","file_path":"also.ts"}}]}),json!({"role":"toolResult","toolCallId":"w","content":[{"type":"text","text":"OUTPUT"}],"isError":false}),json!({"role":"assistant","content":[{"type":"text","text":"done"}]})];s.entry_ids=(0..4).map(|i|format!("entry-{i}")).collect();let projected=source(&s);assert_eq!(projected["writtenTurns"],json!([{"index":3,"tools":[{"index":1,"blockIndex":0}]}]));assert_eq!(projected["items"][0]["block"]["arguments"]["path"],"中文.ts");assert_eq!(projected["items"][0]["block"]["arguments"]["file_path"],"also.ts");assert_eq!(projected["items"][0]["result"]["content"],json!([]));
    s.tool_cards.working=Some(1);s.tool_done(Done{revision:s.revision,session:s.selected.clone(),request:1,source:projected,result:Ok(json!({"items":[],"written":[{"index":3,"files":[{"filePath":"C:/中文.ts","name":"中文.ts","icon":"typescript"}]}]}))});assert_eq!(s.written_files(3).len(),1);s.entry_ids[3]="other-entry".into();assert!(s.written_files(3).is_empty());s.entry_ids[3]="entry-3".into();s.revision+=1;assert!(s.written_files(3).is_empty());
}
#[test]
fn card_keyboard_and_original_result_limit_fit_both_windows() {
    for width in [900.0, 1100.0] {
        let mut s = state();
        s.messages.truncate(1);
        s.entry_ids.truncate(1);
        accept(
            &mut s,
            json!({"index":0,"blockIndex":0,"name":"bash","preview":"echo 中文","isError":false,"showInput":true,"hasResult":true}),
        );
        let mut rt = rune::Runtime::new(
            s,
            crate::view::view,
            (width, 650.0),
            rune::Env {
                system_dark: false,
                scale: 1.0,
            },
        );
        for _ in 0..4 {
            rt.frame(1.0 / 60.0);
        }
        assert!(rt.presented("tool-card-0-0").is_some());
        assert!(rt.find("tool-result-0-0").is_none());
        rt.update(|_, tx| tx.focus("tool-toggle-0-0", true));
        rt.frame(0.0);
        assert_eq!(rt.presented_focus_key(), Some("tool-toggle-0-0"));
        rt.key(rune::KeyEvent {
            key: rune::Key::Enter,
            mods: rune::Mods::default(),
        });
        rt.frame(0.0);
        rt.update(|s,_|{assert!(s.tool_cards.expanded.contains(&key(s,0,0)));accept(s,json!({"index":0,"blockIndex":0,"name":"bash","preview":"echo 中文","showInput":true,"input":"{ 中文 }","hasResult":true,"text":(0..100).map(|n|format!("result {n}\n")).collect::<String>(),"images":[],"isEmpty":false}));});
        for _ in 0..4 {
            rt.frame(1.0 / 60.0);
        }
        let result = rt.presented("tool-result-0-0").unwrap().0;
        assert!(result[3] <= 400.1, "{width}: {result:?}");
    }
}
