//! Fixed P0 value sets the generator picks from.
//!
//! Keeping the option space small and curated avoids self-contradicting
//! fingerprints (e.g. a mobile UA with a 1920x1080 desktop screen). P0 only
//! ships plausible Windows desktop personas:
//!
//! - Windows desktop UA only (no mobile, no macOS, no Linux).
//! - No extreme screen / CPU / memory combinations.

/// A coherent language + timezone + country bundle. `country` is the ISO 3166-1
/// alpha-2 code used for proxy-geo consistency checks.
#[derive(Debug, Clone, Copy)]
pub struct LanguageProfile {
    pub accept_language: &'static str,
    pub languages: &'static [&'static str],
    pub timezone: &'static str,
    pub country: &'static str,
}

/// A plausible desktop screen geometry.
#[derive(Debug, Clone, Copy)]
pub struct ScreenProfile {
    pub width: u32,
    pub height: u32,
    pub dpr: f32,
    pub taskbar_reserved_height: u32,
}

pub const DEFAULT_TASKBAR_RESERVED_HEIGHT: u32 = 40;

/// Chrome major versions to advertise. Kept current-ish; the exact value is
/// seed-derived for stability.
pub const CHROME_UA_MAJOR: &[u16] = &[124, 125, 126];

pub const LANG_PROFILES: &[LanguageProfile] = &[
    LanguageProfile {
        accept_language: "en-US,en;q=0.9",
        languages: &["en-US", "en"],
        timezone: "America/Los_Angeles",
        country: "US",
    },
    LanguageProfile {
        accept_language: "en-GB,en;q=0.9",
        languages: &["en-GB", "en"],
        timezone: "Europe/London",
        country: "GB",
    },
    LanguageProfile {
        accept_language: "de-DE,de;q=0.9,en;q=0.8",
        languages: &["de-DE", "de", "en"],
        timezone: "Europe/Berlin",
        country: "DE",
    },
];

pub const SCREEN_PROFILES: &[ScreenProfile] = &[
    ScreenProfile {
        width: 1920,
        height: 1080,
        dpr: 1.0,
        taskbar_reserved_height: DEFAULT_TASKBAR_RESERVED_HEIGHT,
    },
    ScreenProfile {
        width: 1366,
        height: 768,
        dpr: 1.0,
        taskbar_reserved_height: DEFAULT_TASKBAR_RESERVED_HEIGHT,
    },
    ScreenProfile {
        width: 1536,
        height: 864,
        dpr: 1.25,
        taskbar_reserved_height: DEFAULT_TASKBAR_RESERVED_HEIGHT,
    },
    ScreenProfile {
        width: 1440,
        height: 900,
        dpr: 1.0,
        taskbar_reserved_height: DEFAULT_TASKBAR_RESERVED_HEIGHT,
    },
];

pub const CPU_VALUES: &[u8] = &[4, 6, 8, 12, 16];

pub const MEMORY_VALUES: &[u8] = &[4, 8, 16];
