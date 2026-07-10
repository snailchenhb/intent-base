//! Persona vs proxy-geo consistency checks.
//!
//! Stage 4 only *reports* mismatches as warnings; it never rewrites the persona
//! or blocks creation/launch. A later stage can decide whether to enforce them.

use intent_base_types::{PersonaConsistencyWarning, PersonaV1, ProxyGeo};

use crate::persona::distributions::LANG_PROFILES;

pub const MISSING_PROXY_GEO: &str = "MISSING_PROXY_GEO";
pub const TIMEZONE_PROXY_COUNTRY_MISMATCH: &str = "TIMEZONE_PROXY_COUNTRY_MISMATCH";
pub const LANGUAGE_PROXY_COUNTRY_MISMATCH: &str = "LANGUAGE_PROXY_COUNTRY_MISMATCH";
pub const CHROMIUM_VERSION_MISMATCH: &str = "CHROMIUM_VERSION_MISMATCH";

/// A single non-fatal consistency warning.
#[derive(Debug, Clone, PartialEq)]
pub struct ConsistencyWarning {
    pub code: String,
    pub message: String,
}

impl ConsistencyWarning {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }

    pub fn to_dto(&self) -> PersonaConsistencyWarning {
        PersonaConsistencyWarning {
            code: self.code.clone(),
            message: self.message.clone(),
        }
    }
}

/// Compare the persona against the proxy exit geo. Returns an empty vector when
/// everything lines up.
pub fn check_proxy_geo_consistency(
    persona: &PersonaV1,
    proxy_geo: Option<&ProxyGeo>,
) -> Vec<ConsistencyWarning> {
    let mut warnings = Vec::new();

    let Some(geo) = proxy_geo else {
        warnings.push(ConsistencyWarning::new(
            MISSING_PROXY_GEO,
            "no proxy geo available; persona could not be cross-checked",
        ));
        return warnings;
    };

    if let Some(tz) = geo.timezone.as_deref().filter(|s| !s.is_empty()) {
        if tz != persona.timezone_id {
            warnings.push(ConsistencyWarning::new(
                TIMEZONE_PROXY_COUNTRY_MISMATCH,
                format!(
                    "persona timezone {} differs from proxy timezone {tz}",
                    persona.timezone_id
                ),
            ));
        }
    }

    if let Some(country) = geo.country.as_deref().filter(|s| !s.is_empty()) {
        if let Some(persona_country) = persona_country_code(persona) {
            if !persona_country.eq_ignore_ascii_case(country) {
                warnings.push(ConsistencyWarning::new(
                    LANGUAGE_PROXY_COUNTRY_MISMATCH,
                    format!(
                        "persona locale country {persona_country} differs from proxy country {country}"
                    ),
                ));
            }
        }
    }

    warnings
}

/// Warn when persona UA major differs from the installed Chromium manifest.
pub fn check_chromium_version_consistency(
    persona: &PersonaV1,
    chrome_exe: &std::path::Path,
) -> Vec<ConsistencyWarning> {
    let Some(bound) =
        crate::persona::validator::chromium_binary_mismatch(persona, chrome_exe)
    else {
        return Vec::new();
    };
    let ua_major = crate::chromium_version::chrome_major_from_ua(&persona.ua)
        .map(|m| m.to_string())
        .unwrap_or_else(|| "?".to_string());
    vec![ConsistencyWarning::new(
        CHROMIUM_VERSION_MISMATCH,
        format!(
            "persona Chrome major {ua_major} differs from installed Chromium major {}",
            bound.major
        ),
    )]
}

/// Best-effort ISO country for the persona: match its timezone against the
/// curated table, else parse the region from the primary `languages` entry
/// (e.g. `en-US` -> `US`).
fn persona_country_code(persona: &PersonaV1) -> Option<String> {
    if let Some(profile) = LANG_PROFILES
        .iter()
        .find(|p| p.timezone == persona.timezone_id)
    {
        return Some(profile.country.to_string());
    }
    persona
        .languages
        .first()
        .and_then(|lang| lang.split('-').nth(1))
        .map(|region| region.to_uppercase())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::persona::generator::{PersonaGenerator, PersonaHints};

    fn geo(country: Option<&str>, timezone: Option<&str>) -> ProxyGeo {
        ProxyGeo {
            country: country.map(str::to_string),
            region: None,
            city: None,
            timezone: timezone.map(str::to_string),
            asn: None,
        }
    }

    #[test]
    fn missing_geo_warns() {
        let persona = PersonaGenerator::generate("seed-c", &PersonaHints::default()).unwrap();
        let warnings = check_proxy_geo_consistency(&persona, None);
        assert_eq!(warnings.len(), 1);
        assert_eq!(warnings[0].code, MISSING_PROXY_GEO);
    }

    #[test]
    fn timezone_mismatch_warns() {
        let hints = PersonaHints {
            proxy_geo: Some(geo(None, Some("America/Los_Angeles"))),
        };
        let persona = PersonaGenerator::generate("seed-c", &hints).unwrap();
        // Cross-check against a different proxy timezone.
        let warnings = check_proxy_geo_consistency(&persona, Some(&geo(None, Some("Europe/Berlin"))));
        assert!(warnings
            .iter()
            .any(|w| w.code == TIMEZONE_PROXY_COUNTRY_MISMATCH));
    }

    #[test]
    fn aligned_geo_has_no_warnings() {
        let hints = PersonaHints {
            proxy_geo: Some(geo(Some("DE"), Some("Europe/Berlin"))),
        };
        let persona = PersonaGenerator::generate("seed-c", &hints).unwrap();
        let warnings =
            check_proxy_geo_consistency(&persona, Some(&geo(Some("DE"), Some("Europe/Berlin"))));
        assert!(warnings.is_empty(), "unexpected warnings: {warnings:?}");
    }
}
