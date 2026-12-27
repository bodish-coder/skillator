// Modified by the skillator project for browse-tars, 2026-12-27. See browse-tars/UPSTREAM.md.
pub struct BrowserProfile {
    pub user_agent: &'static str,
    pub platform: &'static str,
    pub ua_platform: &'static str,
    pub ua_platform_version: &'static str,
}

/// The one profile: this program, on the platform it runs on.
pub fn select_profile() -> &'static BrowserProfile {
    const PLATFORM: (&str, &str) = if cfg!(target_os = "windows") {
        ("Win32", "Windows")
    } else if cfg!(target_os = "macos") {
        ("MacIntel", "macOS")
    } else {
        ("Linux", "Linux")
    };
    &BrowserProfile {
        user_agent: obscura_net::USER_AGENT,
        platform: PLATFORM.0,
        ua_platform: PLATFORM.1,
        ua_platform_version: "",
    }
}
