//! Windows font profile selection — mirrors C++ `fonts_profiles_generated` rules.

pub const FONT_PROFILE_WIN_10: &str = "win-10";
pub const FONT_PROFILE_WIN_11: &str = "win-11";

pub const PLATFORM_VERSION_WIN_10: &str = "10.0.0";
pub const PLATFORM_VERSION_WIN_11: &str = "15.0.0";

/// Curated font profile metadata for generator / validator.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FontProfileSpec {
    pub id: &'static str,
    pub platform_version: &'static str,
}

pub const FONT_PROFILES: &[FontProfileSpec] = &[
    FontProfileSpec {
        id: FONT_PROFILE_WIN_10,
        platform_version: PLATFORM_VERSION_WIN_10,
    },
    FontProfileSpec {
        id: FONT_PROFILE_WIN_11,
        platform_version: PLATFORM_VERSION_WIN_11,
    },
];

/// ~70% Win10 / ~30% Win11 (bytes ending 0–2 → Win11).
pub fn pick_font_profile(byte: u8) -> &'static FontProfileSpec {
    if byte % 10 < 3 {
        &FONT_PROFILES[1]
    } else {
        &FONT_PROFILES[0]
    }
}

pub fn platform_version_major(platform_version: &str) -> u32 {
    platform_version
        .split('.')
        .next()
        .and_then(|part| part.parse().ok())
        .unwrap_or(10)
}

/// Derive profile id from UA-CH platformVersion (major >= 13 → Win11).
pub fn font_profile_for_platform_version(platform_version: &str) -> &'static str {
    if platform_version_major(platform_version) >= 13 {
        FONT_PROFILE_WIN_11
    } else {
        FONT_PROFILE_WIN_10
    }
}

pub fn validate_font_profile_id(id: &str) -> Result<(), String> {
    if FONT_PROFILES.iter().any(|profile| profile.id == id) {
        Ok(())
    } else {
        Err(format!(
            "fontProfileId {id:?} is unknown (expected {FONT_PROFILE_WIN_10} or {FONT_PROFILE_WIN_11})"
        ))
    }
}

pub fn validate_font_profile_chain(
    font_profile_id: &str,
    platform_version: &str,
) -> Result<(), String> {
    validate_font_profile_id(font_profile_id)?;
    let expected = font_profile_for_platform_version(platform_version);
    if font_profile_id != expected {
        return Err(format!(
            "fontProfileId {font_profile_id} inconsistent with platformVersion {platform_version} (expected {expected})"
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pick_font_profile_is_mostly_win10() {
        let win11 = (0u8..=255)
            .filter(|byte| pick_font_profile(*byte).id == FONT_PROFILE_WIN_11)
            .count();
        assert_eq!(win11, 77); // bytes % 10 in 0..3
    }

    #[test]
    fn platform_version_maps_to_profile() {
        assert_eq!(
            font_profile_for_platform_version("10.0.0"),
            FONT_PROFILE_WIN_10
        );
        assert_eq!(
            font_profile_for_platform_version("15.0.0"),
            FONT_PROFILE_WIN_11
        );
    }
}
