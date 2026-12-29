//! Turns settings, the detected DAW and the transport state into a Discord Rich Presence activity.

use serde::Serialize;
use serde_json::Value;

use crate::config::{Button, ElapsedMode, Language, Settings, MAX_TEMPLATE_CHARS};
use crate::daw::DetectedDaw;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    /// The title line above everything else. Discord shows the application's own name there;
    /// a `name` in the payload replaces it, so for DAWcord's application this is the DAW in
    /// use. Empty means keep the application's name, which is what an own application wants.
    pub name: String,
    pub details: String,
    pub state: String,
    /// Unix time in seconds at which the elapsed timer starts. Absent when no timer is shown.
    pub start: Option<i64>,
    pub large_image: String,
    pub large_text: String,
    pub small_image: String,
    pub small_text: String,
    pub buttons: Vec<Button>,
}

/// Everything the builder needs about "now".
pub struct PresenceInput<'a> {
    pub settings: &'a Settings,
    pub daw: &'a DetectedDaw,
    /// Discord asset key (or image URL) for this DAW's artwork.
    pub large_image: &'a str,
    /// True while the status counts as playing.
    pub is_active: bool,
    pub now: i64,
    /// When the current project was opened.
    pub session_start: i64,
    /// When the transport last switched from idle to playing.
    pub active_since: i64,
}

/// Cuts `value` with an ellipsis. Discord counts UTF-16 code units, so a symbol outside the
/// Basic Multilingual Plane costs two of them.
fn truncate(value: &str, max_units: usize) -> String {
    if value.encode_utf16().count() <= max_units {
        return value.to_string();
    }
    let mut cut = String::new();
    let mut units = 1;
    for symbol in value.chars() {
        units += symbol.len_utf16();
        if units > max_units {
            break;
        }
        cut.push(symbol);
    }
    cut.push('…');
    cut
}

/// The project name as shown: nothing while it is hidden, the custom name when enabled, otherwise
/// the DAW's own name with or without its file extension.
fn project_display_name(settings: &Settings, daw: &DetectedDaw) -> String {
    let presence = &settings.presence;
    // Hiding comes first, so it wins over a custom name left switched on.
    if presence.hide_project_name {
        return String::new();
    }
    if presence.custom_project_enabled && !presence.custom_project_name.trim().is_empty() {
        return presence.custom_project_name.trim().to_string();
    }
    if presence.show_extension {
        return daw.file_name.clone().unwrap_or_else(|| daw.project.clone());
    }
    daw.project.clone()
}

/// The file name as shown. It is the project name with its extension, so it is hidden with it.
fn file_display_name(settings: &Settings, daw: &DetectedDaw) -> String {
    if settings.presence.hide_project_name {
        return String::new();
    }
    daw.file_name.clone().unwrap_or_else(|| daw.project.clone())
}

/// A preset in the UI language; custom statuses are used as typed.
pub fn status_text(status: &str, language: Language) -> String {
    const ITALIAN: [(&str, &str); 8] = [
        ("Creating", "Creazione"),
        ("Mixing", "Mixaggio"),
        ("Mastering", "Mastering"),
        ("Sound Design", "Sound Design"),
        ("Arranging", "Arrangiamento"),
        ("Composing", "Composizione"),
        ("Producing", "Produzione"),
        ("Editing", "Editing"),
    ];
    if language == Language::It {
        if let Some((_, italian)) = ITALIAN.iter().find(|(english, _)| *english == status) {
            return (*italian).to_string();
        }
    }
    status.to_string()
}

/// `h:mm:ss` past `since`, or `m:ss` under an hour, like Discord's own elapsed display.
pub fn elapsed_text(now: i64, since: i64) -> String {
    let seconds = (now - since).max(0);
    let (hours, minutes, secs) = (seconds / 3600, seconds % 3600 / 60, seconds % 60);
    if hours > 0 {
        format!("{hours}:{minutes:02}:{secs:02}")
    } else {
        format!("{minutes}:{secs:02}")
    }
}

struct TemplateContext {
    project: String,
    file: String,
    status: String,
    daw: &'static str,
    elapsed: String,
}

/// Replaces the `{project} {file} {status} {daw} {time}` placeholders. Unknown placeholders are
/// left as typed so a user can see the typo instead of losing text.
fn render(template: &str, context: &TemplateContext) -> String {
    let mut out = template.to_string();
    for (token, value) in [
        ("{project}", context.project.as_str()),
        ("{file}", context.file.as_str()),
        ("{status}", context.status.as_str()),
        ("{daw}", context.daw),
        ("{time}", context.elapsed.as_str()),
    ] {
        if out.contains(token) {
            out = out.replace(token, value);
        }
    }
    out
}

fn timer_start(elapsed: ElapsedMode, session_start: i64, active_since: i64) -> Option<i64> {
    match elapsed {
        ElapsedMode::Session => Some(session_start),
        ElapsedMode::Playing => Some(active_since),
        ElapsedMode::Off => None,
    }
}

/// A text field as Discord takes it. Discord refuses the whole activity over text that is empty
/// or a single character long, so blank text is left out and one character gets a space behind
/// it, which Discord does not trim.
fn text_field(text: &str) -> Option<String> {
    match text.chars().count() {
        0 => None,
        1 => Some(format!("{text} ")),
        _ => Some(text.to_string()),
    }
}

/// The payload sent to Discord, as a JSON object in the shape the IPC protocol expects. Nothing
/// in it is text Discord has been seen to refuse.
pub fn to_wire(activity: &Activity) -> Value {
    let mut value = serde_json::json!({ "type": 0 });
    // The title line, carried by the activity itself since Discord takes a `name` from the
    // payload. Empty leaves the application's registered name standing.
    if !activity.name.is_empty() {
        value["name"] = Value::String(activity.name.clone());
    }
    for (field, text) in [("details", &activity.details), ("state", &activity.state)] {
        if let Some(text) = text_field(text) {
            value[field] = Value::String(text);
        }
    }

    let mut assets = serde_json::Map::new();
    for (field, key) in [
        ("large_image", &activity.large_image),
        ("small_image", &activity.small_image),
    ] {
        if !key.is_empty() {
            assets.insert(field.into(), Value::String(key.clone()));
        }
    }
    for (field, text) in [
        ("large_text", &activity.large_text),
        ("small_text", &activity.small_text),
    ] {
        if let Some(text) = text_field(text) {
            assets.insert(field.into(), Value::String(text));
        }
    }
    value["assets"] = Value::Object(assets);

    if let Some(start) = activity.start {
        value["timestamps"] = serde_json::json!({ "start": start });
    }
    if !activity.buttons.is_empty() {
        value["buttons"] =
            serde_json::to_value(&activity.buttons).unwrap_or(serde_json::Value::Null);
    }
    value
}

pub fn build(input: &PresenceInput<'_>) -> Activity {
    let presence = &input.settings.presence;
    let project = project_display_name(input.settings, input.daw);
    let status = status_text(&presence.status, input.settings.general.language);
    let start = if input.is_active {
        timer_start(presence.elapsed, input.session_start, input.active_since)
    } else {
        None
    };

    let context = TemplateContext {
        project,
        file: file_display_name(input.settings, input.daw),
        status: status.clone(),
        daw: input.daw.def.name,
        elapsed: elapsed_text(input.now, start.unwrap_or(input.session_start)),
    };

    let (state, small_image, small_text) = if input.is_active {
        (
            render(&presence.state_template, &context),
            presence.small_image_playing.clone(),
            status,
        )
    } else {
        (
            render(&presence.idle_template, &context),
            presence.small_image_idle.clone(),
            "Idle".to_string(),
        )
    };

    Activity {
        name: if input.settings.discord.own_application() {
            input.daw.def.name.to_string()
        } else {
            String::new()
        },
        details: truncate(
            &render(&presence.details_template, &context),
            MAX_TEMPLATE_CHARS,
        ),
        state: truncate(&state, MAX_TEMPLATE_CHARS),
        start,
        large_image: input.large_image.to_string(),
        large_text: input.daw.def.name.to_string(),
        small_image,
        small_text,
        buttons: presence.buttons.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::daw::registry;

    fn daw() -> DetectedDaw {
        DetectedDaw {
            def: registry().iter().find(|def| def.id == "fl_studio").unwrap(),
            pid: 1,
            hwnd: 1,
            exe: "FL64.exe".into(),
            project: "geradaso".into(),
            file_name: Some("geradaso.flp".into()),
        }
    }

    fn input<'a>(
        settings: &'a Settings,
        daw: &'a DetectedDaw,
        is_active: bool,
    ) -> PresenceInput<'a> {
        PresenceInput {
            settings,
            daw,
            large_image: "fl_logo",
            is_active,
            now: 9_100,
            session_start: 9_000,
            active_since: 9_060,
        }
    }

    #[test]
    fn defaults_reproduce_the_original_apps_presence() {
        let settings = Settings::default();
        let activity = build(&input(&settings, &daw(), true));
        assert_eq!(activity.name, "FL Studio");
        assert_eq!(activity.details, "geradaso.flp");
        assert_eq!(activity.state, "Mixing");
        assert_eq!(activity.start, Some(9_000));
        assert_eq!(activity.large_image, "fl_logo");
        assert_eq!(activity.large_text, "FL Studio");
        assert_eq!(activity.small_image, "icon_play");
        assert_eq!(activity.small_text, "Mixing");
        // The only default button leads to the project's website.
        assert_eq!(activity.buttons.len(), 1);
        assert_eq!(activity.buttons[0].url, crate::links::WEBSITE);
    }

    /// The title line: DAWcord's own application names the card after the DAW in use, where
    /// before it stayed "FL Studio" whatever was running. An application of the user's own
    /// keeps its registered name, which is what it was brought in for.
    #[test]
    fn the_title_names_the_daw_on_dawcords_own_application() {
        let settings = Settings::default();
        assert_eq!(build(&input(&settings, &daw(), true)).name, "FL Studio");
        assert_eq!(
            to_wire(&build(&input(&settings, &daw(), true)))["name"],
            "FL Studio"
        );
        assert_eq!(
            build(&input(&settings, &daw(), false)).name,
            "FL Studio",
            "the idle card carries the name too"
        );

        let mut own = Settings::default();
        own.discord.client_id = "123456789012345678".into();
        let activity = build(&input(&own, &daw(), true));
        assert_eq!(activity.name, "", "an own application keeps its own name");
        assert!(
            to_wire(&activity).get("name").is_none(),
            "so nothing is sent that would replace it"
        );
    }

    #[test]
    fn idle_swaps_state_icon_and_drops_the_timer() {
        let settings = Settings::default();
        let activity = build(&input(&settings, &daw(), false));
        assert_eq!(activity.details, "geradaso.flp");
        assert_eq!(activity.state, "Idle in FL Studio");
        assert_eq!(activity.start, None);
        assert_eq!(activity.small_image, "icon_pause");
        assert_eq!(activity.small_text, "Idle");
    }

    #[test]
    fn custom_name_and_extension_toggle() {
        let mut settings = Settings::default();
        settings.presence.show_extension = false;
        assert_eq!(project_display_name(&settings, &daw()), "geradaso");

        settings.presence.custom_project_enabled = true;
        settings.presence.custom_project_name = "  Secret Mix  ".into();
        assert_eq!(project_display_name(&settings, &daw()), "Secret Mix");

        // Enabled but blank falls back to the real project, as the old app did.
        settings.presence.custom_project_name = "   ".into();
        assert_eq!(project_display_name(&settings, &daw()), "geradaso");
    }

    /// "Hide project name" leaves nothing of the project on the card. The file name is the
    /// project name with its extension, so it goes too, and a custom name does not come back
    /// in its place.
    #[test]
    fn a_hidden_project_name_leaves_nothing_on_the_card() {
        let mut settings = Settings::default();
        settings.presence.hide_project_name = true;
        settings.presence.details_template = "{project} · {status}".into();
        settings.presence.state_template = "{file} in {daw}".into();
        settings.presence.idle_template = "Idle in {daw}, was {file}".into();
        let activity = build(&input(&settings, &daw(), true));
        assert_eq!(activity.details, " · Mixing");
        assert_eq!(activity.state, " in FL Studio");
        assert_eq!(
            build(&input(&settings, &daw(), false)).state,
            "Idle in FL Studio, was "
        );

        // Switched on together, hiding wins over the custom name.
        settings.presence.custom_project_enabled = true;
        settings.presence.custom_project_name = "Secret Mix".into();
        assert_eq!(build(&input(&settings, &daw(), true)).details, " · Mixing");
        assert_eq!(project_display_name(&settings, &daw()), "");
        assert_eq!(file_display_name(&settings, &daw()), "");

        // With the default templates the first line is left out altogether, which is what
        // Discord does with blank text, and nothing on the wire names the project.
        let mut settings = Settings::default();
        settings.presence.hide_project_name = true;
        let wire = to_wire(&build(&input(&settings, &daw(), true)));
        assert!(wire.get("details").is_none());
        assert_eq!(wire["state"], "Mixing");
        assert_eq!(wire["name"], "FL Studio", "the DAW is still named");
        assert!(!wire.to_string().contains("geradaso"), "{wire}");
    }

    #[test]
    fn templates_and_tokens() {
        let mut settings = Settings::default();
        settings.presence.details_template = "{project} · {status}".into();
        settings.presence.state_template = "in {daw} for {time} on {file}".into();
        let activity = build(&input(&settings, &daw(), true));
        assert_eq!(activity.details, "geradaso.flp · Mixing");
        assert_eq!(activity.state, "in FL Studio for 1:40 on geradaso.flp");

        // Every occurrence is replaced and unknown placeholders are kept as typed.
        settings.presence.details_template = "{project} {unknown} and {project} again".into();
        assert_eq!(
            build(&input(&settings, &daw(), true)).details,
            "geradaso.flp {unknown} and geradaso.flp again"
        );
    }

    #[test]
    fn elapsed_modes_and_formatting() {
        let settings = Settings::default();
        assert_eq!(elapsed_text(9_100, 9_000), "1:40");
        assert_eq!(elapsed_text(9_100, 9_060), "0:40");
        assert_eq!(elapsed_text(9_100, 9_100), "0:00");
        assert_eq!(elapsed_text(9_000 + 3_723, 9_000), "1:02:03");
        assert_eq!(
            elapsed_text(8_000, 9_000),
            "0:00",
            "clock skew never shows negative time"
        );

        for (mode, expected) in [
            (ElapsedMode::Session, Some(9_000)),
            (ElapsedMode::Playing, Some(9_060)),
            (ElapsedMode::Off, None),
        ] {
            let mut settings = settings.clone();
            settings.presence.elapsed = mode;
            assert_eq!(
                build(&input(&settings, &daw(), true)).start,
                expected,
                "{mode:?}"
            );
        }
    }

    #[test]
    fn long_text_is_cut_to_discords_limit_with_an_ellipsis() {
        let mut settings = Settings::default();
        settings.presence.custom_project_enabled = true;
        settings.presence.custom_project_name = "♫".repeat(300);
        let activity = build(&input(&settings, &daw(), true));
        assert_eq!(activity.details.chars().count(), MAX_TEMPLATE_CHARS);
        assert!(activity.details.ends_with('…'));
    }

    #[test]
    fn buttons_and_art_carry_over_to_the_wire_format() {
        let mut settings = Settings::default();
        settings.presence.buttons = vec![Button {
            label: "Listen".into(),
            url: "https://example.com".into(),
        }];
        let activity = build(&input(&settings, &daw(), true));
        let wire = to_wire(&activity);
        assert_eq!(wire["buttons"][0]["label"], "Listen");
        assert_eq!(wire["buttons"][0]["url"], "https://example.com");
        assert_eq!(wire["timestamps"]["start"], 9_000);
        assert_eq!(wire["assets"]["large_image"], "fl_logo");
        assert_eq!(wire["type"], 0);

        let idle = to_wire(&build(&input(&settings, &daw(), false)));
        assert!(idle.get("timestamps").is_none());
        // No buttons configured, no buttons on the wire.
        let mut none = Settings::default();
        none.presence.buttons.clear();
        assert!(to_wire(&build(&input(&none, &daw(), true)))
            .get("buttons")
            .is_none());
    }

    #[test]
    fn text_discord_refuses_is_never_sent() {
        let mut settings = Settings::default();
        settings.presence.details_template.clear();
        settings.presence.state_template = "{project}".into();
        settings.presence.custom_project_enabled = true;
        settings.presence.custom_project_name = "A".into();
        let wire = to_wire(&build(&input(&settings, &daw(), true)));

        // Discord refuses the whole activity over an empty "details" or one shorter than two.
        assert!(wire.get("details").is_none());
        assert_eq!(wire["state"], "A ");
    }

    #[test]
    fn blank_art_and_icon_keys_are_left_out() {
        let mut activity = build(&input(&Settings::default(), &daw(), true));
        activity.large_image.clear();
        activity.small_image.clear();
        let assets = &to_wire(&activity)["assets"];
        assert!(assets.get("large_image").is_none());
        assert!(assets.get("small_image").is_none());
        assert_eq!(assets["large_text"], "FL Studio");
    }

    #[test]
    fn long_text_is_cut_the_way_discord_counts() {
        let mut settings = Settings::default();
        settings.presence.custom_project_enabled = true;
        settings.presence.custom_project_name = "𝄞".repeat(100);
        let activity = build(&input(&settings, &daw(), true));
        // Each of these notes is two UTF-16 code units, and Discord allows 128 in a field.
        // Counting characters instead would have let all 100 notes through as 200 units.
        let units = activity.details.encode_utf16().count();
        assert!(units <= MAX_TEMPLATE_CHARS, "{units} code units");
        assert!(
            units >= MAX_TEMPLATE_CHARS - 1,
            "the cut wastes nothing: {units}"
        );
        assert!(activity.details.ends_with('…'));
    }

    #[test]
    fn presets_are_localised_but_custom_statuses_are_not() {
        assert_eq!(status_text("Mixing", Language::En), "Mixing");
        assert_eq!(status_text("Mixing", Language::It), "Mixaggio");
        assert_eq!(status_text("Arranging", Language::It), "Arrangiamento");
        assert_eq!(status_text("Focus mode", Language::It), "Focus mode");

        let mut settings = Settings::default();
        settings.general.language = Language::It;
        assert_eq!(build(&input(&settings, &daw(), true)).state, "Mixaggio");
        assert_eq!(
            build(&input(&settings, &daw(), false)).state,
            "Idle in FL Studio"
        );
    }
}
