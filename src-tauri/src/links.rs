//! Links the app opens. Kept in one place so the README, the tray menu, the About page and
//! the updater can never disagree.

pub const REPO: &str = "https://github.com/absxl/DAWcord";
pub const REPO_API: &str = "https://api.github.com/repos/absxl/DAWcord";
pub const WEBSITE: &str = "https://dawcord.carletti.work";
pub const DISCORD_INVITE: &str = "https://discord.gg/jeM65U49Rt";
pub const DONATE: &str = "https://ko-fi.com/absxl";

/// Whether a text is a web address: the only kind the app opens in a browser or keeps on a button.
pub fn is_web_url(text: &str) -> bool {
    text.starts_with("https://") || text.starts_with("http://")
}
