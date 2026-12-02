use crate::state::AppState;
use serde_json::Value;
pub fn quiet(s: &AppState) -> bool {
    !s.sessions
        .iter()
        .any(|session| session["id"] == s.selected && session["relation"]["kind"] == "subagent")
}
pub fn hidden_tool(s: &AppState, block: &Value) -> bool {
    if !quiet(s) || block["type"] != "toolCall" {
        return false;
    }
    let name = block["name"]
        .as_str()
        .or_else(|| block["toolName"].as_str())
        .unwrap_or("");
    if !matches!(
        name,
        "Agent" | "get_subagent_result" | "steer_subagent" | "subagent_tasks" | "SubagentWorkflow"
    ) {
        return false;
    }
    if block["displayOrigin"] == "pi-subagents" {
        return true;
    }
    let id = block["id"]
        .as_str()
        .or_else(|| block["toolCallId"].as_str())
        .unwrap_or("");
    s.messages
        .iter()
        .rev()
        .find(|message| message["role"] == "toolResult" && message["toolCallId"] == id)
        .is_some_and(|result| {
            matches!(
                result["details"]["kind"].as_str(),
                Some("pi-subagents" | "pi-desktop-subagent")
            )
        })
}
pub fn hidden_message(s: &AppState, message: &Value) -> bool {
    if !quiet(s) || message["role"] != "custom" || !message["details"].is_object() {
        return false;
    }
    let details = &message["details"];
    let kind = message["customType"].as_str().unwrap_or("");
    if kind == "subagent-notification"
        && details["id"]
            .as_str()
            .is_some_and(|id| id.starts_with("wf_"))
    {
        return false;
    }
    if details["displayOrigin"] == "pi-subagents"
        && matches!(kind, "subagent-notification" | "subagent-task-state")
    {
        return true;
    }
    kind == "subagent-notification"
        && details["id"].is_string()
        && details["description"].is_string()
        && details["status"].is_string()
        && details["toolUses"].is_number()
        && details["durationMs"].is_number()
        && details["resultPreview"].is_string()
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn origin_and_historical_result_hide_only_controls_in_parent_chat() {
        let mut s = AppState::new();
        s.selected = "parent".into();
        let mut block = json!({"type":"toolCall","name":"Agent","id":"call"});
        assert!(!hidden_tool(&s, &block));
        block["displayOrigin"] = "pi-subagents".into();
        assert!(hidden_tool(&s, &block));
        block["name"] = "read".into();
        assert!(!hidden_tool(&s, &block));
        block["name"] = "Agent".into();
        block.as_object_mut().unwrap().remove("displayOrigin");
        for kind in ["pi-subagents", "pi-desktop-subagent"] {
            s.messages =
                vec![json!({"role":"toolResult","toolCallId":"call","details":{"kind":kind}})];
            assert!(hidden_tool(&s, &block));
        }
        s.sessions = vec![json!({"id":"parent","relation":{"kind":"subagent"}})];
        assert!(!hidden_tool(&s, &block));
    }
    #[test]
    fn notifications_preserve_legacy_workflows_unrelated_extensions_and_child_chat() {
        let mut s = AppState::new();
        s.selected = "parent".into();
        let notice = json!({"role":"custom","customType":"subagent-notification","details":{"displayOrigin":"pi-subagents"}});
        assert!(hidden_message(&s, &notice));
        let mut legacy = notice.clone();
        legacy["details"]["id"] = "wf_legacy".into();
        assert!(!hidden_message(&s, &legacy));
        legacy["details"] = json!({"id":"child","description":"task","status":"running","toolUses":2,"durationMs":3,"resultPreview":"result"});
        assert!(hidden_message(&s, &legacy));
        legacy["details"] = json!({"origin":"third-party"});
        assert!(!hidden_message(&s, &legacy));
        s.sessions = vec![json!({"id":"parent","relation":{"kind":"subagent"}})];
        assert!(!hidden_message(&s, &notice));
    }
}
