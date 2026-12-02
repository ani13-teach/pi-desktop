#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent_runtime;
mod agents;
mod attachments;
mod audio;
mod auth_login;
mod auth_models;
mod automode;
mod automode_runtime;
mod automode_view;
mod bridge;
mod browser;
mod chat_commands;
mod chat_history;
mod chat_minimap;
mod chat_stream;
mod composer;
mod events;
mod extension_dialog;
mod extension_status;
mod extension_widgets;
mod grill_draft;
mod grill;
mod grill_view;
mod custom_ui;
mod message_metadata;
mod compaction_message;
mod run_feedback;
mod custom_ui_view;
mod files;
mod files_view;
mod file_icons;
mod linked_files;
mod chat_links;
mod linked_files_view;
mod general;
mod home;
mod i18n;
mod icons;
mod maintenance;
mod mcp_config;
mod mcp_runtime;
mod mcp_view;
mod message_actions;
mod message_groups;
mod model_diagnostics;
mod model_options;
mod model_picker;
mod models_config;
mod navigation;
mod notices;
mod platform;
mod plugins;
mod preferences;
mod preview;
mod provider_icons;
mod provider_usage;
mod queue;
mod quotes;
mod session_activity;
mod session_info;
mod session_startup;
mod settings;
mod skills;
mod slash;
mod state;
mod system_info;
mod terminal;
mod terminal_view;
mod theme;
mod thinking;
mod thoughts;
mod tool_presets;
mod tool_calls;
mod tool_media;
mod tray;
mod worktrees;
mod worktree_view;
mod projects;
mod projects_view;
mod session_search;
mod session_sidebar;
mod branches;
mod branches_view;
mod agent_family;
mod agent_family_view;
mod markdown_display;
mod markdown_images;
mod branding;
mod keyboard;
mod chat_shell;
mod chat_shell_view;
mod chat_trust;
mod chat_trust_view;
mod subagent_display;
mod tool_call_view;
mod uploads;
mod view;

use rune::{App, AppSpec};
use state::AppState;

#[cfg(test)]
mod tests;

fn main() {
    if !rune::is_headless()&&!rune::single_instance(&crate::tray::instance_id()){return;}
    let mut app = App::new(AppSpec {
        min_size: Some((900.0, 650.0)),
        setup: Some(AppState::setup),
        poll: Some(|state, time, tx| {
            let changed = state.drain();
            let math_changed=state.math.changed();
            let markdown_changed=state.markdown_tick(changed,tx);
            state.markdown_images_tick();
            state.tray_tick(tx);
            state.worktrees_tick(tx);
            state.sidebar_tick(tx);
            let projects_changed=state.projects_tick(tx);
            if changed {state.metadata.dirty=true;state.tool_cards.dirty=true;}
            let metadata_changed=state.metadata_tick(tx);
            let tools_changed=state.tool_tick(tx);
            let chat_links_changed=state.chat_links_tick(tx);
            let linked_changed=state.linked_tick(tx);
            let feedback_changed=state.feedback_tick(tx);
            state.history_tick(tx);
            let session_search_changed=state.session_search_tick(tx);
            let branches_changed=state.branches_tick(tx);
            let family_changed=state.family_tick(tx);
            let trust_changed=state.chat_trust_tick(tx);
            let models_changed = state.model_config_tick();
            let mcp_changed = state.mcp_tick(tx);
            let automode_changed = state.automode_tick(tx);
            let command_changed = state.chat_commands_tick(tx);
            let stats_changed = state.session_info_tick(tx);
            let minimap_changed = state.minimap_tick(tx);
            let dialog_changed = state.extension_dialog_tick(tx);
            let status_changed = state.extension_status_tick(tx);
            let widgets_changed=state.extension_widgets_tick(tx);
            let grill_changed=state.grill_tick(tx);
            let custom_changed=state.custom_tick(tx);
            let notices_changed=state.notices_tick(tx);
            let composer_changed = state.composer_tick(tx);
            let queue_changed = state.queue_tick(tx);
            let stream_changed = state.stream_tick(tx);
            let actions_changed = state.message_actions_tick(tx);
            state.activity_tick(tx);
            state.tool_preset_tick(tx);
            state.sound_tick(tx);
            state.navigation_tick(tx);
            state.picker_tick(tx);
            state.login_tick(tx);
            state.model_config_focus(tx);
            state.usage_tick();
            let usage_changed = state.usage_feedback_tick(tx);
            let file_changed = state.file_tick(tx);
            let browser_changed = state.browser_tick(tx);
            let preview_changed = state.preview_tick(tx);
            let maintenance_changed = state.maintenance_tick(tx);
            state.terminal_tick(time, tx)
                || math_changed
                || markdown_changed
                || usage_changed
                || models_changed
                || mcp_changed
                || automode_changed
                || command_changed
                || stats_changed
                || session_search_changed
                || branches_changed
                || family_changed
                || trust_changed
                || projects_changed
                || metadata_changed
                || tools_changed
                || linked_changed
                || chat_links_changed
                || feedback_changed
                || minimap_changed
                || dialog_changed
                || status_changed
                || widgets_changed
                || grill_changed
                || custom_changed
                || notices_changed
                || composer_changed
                || queue_changed
                || stream_changed
                || actions_changed
                || maintenance_changed
                || preview_changed
                || file_changed
                || browser_changed
                || changed
        }),
        ..AppSpec::new(crate::branding::NAME, (1100.0, 650.0), AppState::new, view::view)
    });
    crate::tray::attach(&mut app);
    let app=if crate::tray::enabled(){app.keep_running().release_gpu_when_closed()}else{app};
    let handle = app.handle();
    app.on_ready(move |window| {
        let window = window.clone();
        handle.update(move |state, _| {
            state.preview.window = Some(window);
            state.tray_install();
            if state.tray.sleeping{state.tray.sleeping=false;}else if state.client.is_none(){state.boot();}
        });
    })
    .on_reopen(|state,_,_|{state.tray_restore();true})
    .on_close_request(|state,_|state.tray_close_request())
    .on_close(|state, tx|{state.preview.close();if !state.tray.sleeping{state.shutdown();tx.quit();}})
    .on_quit(|state,_|state.shutdown())
    .run();
}
