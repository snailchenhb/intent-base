//! Deterministic `seed -> PersonaV1` derivation.
//!
//! Every field is a pure function of the seed (and, for language/timezone, an
//! optional proxy-geo hint). The same seed always yields a byte-identical
//! persona: no system clock, no machine RNG.

use intent_base_types::{
    PersonaScreen, PersonaV1, ProxyGeo, UserAgentBrandVersion, UserAgentMetadata, WebRtcPolicy,
};
use sha2::{Digest, Sha256};

use crate::error::ServiceError;
use crate::persona::distributions::{
    LanguageProfile, CHROME_UA_MAJOR, CPU_VALUES, LANG_PROFILES, MEMORY_VALUES, SCREEN_PROFILES,
};
use crate::persona::hash::hex_encode;
use crate::persona::schema::PERSONA_SCHEMA_VERSION;
use crate::persona::webgl::derive_webgl_identity;

/// Optional inputs that nudge (but never force) the derivation. Stage 4 only
/// uses the proxy exit geo to prefer a same-region language/timezone.
#[derive(Debug, Clone, Default)]
pub struct PersonaHints {
    pub proxy_geo: Option<ProxyGeo>,
}

pub struct PersonaGenerator;

impl PersonaGenerator {
    /// Derive a complete persona from `seed`.
    pub fn generate(seed: &str, hints: &PersonaHints) -> Result<PersonaV1, ServiceError> {
        if seed.trim().is_empty() {
            return Err(ServiceError::PersonaGenerationFailed(
                "seed must not be empty".to_string(),
            ));
        }

        let base = Sha256::digest(format!("intent-base:persona:v1:{seed}").as_bytes());

        let language = pick_language_profile(&base, hints);
        let screen = pick(SCREEN_PROFILES, base[1]);
        let cpu = *pick(CPU_VALUES, base[2]);
        let memory = *pick(MEMORY_VALUES, base[3]);
        let chrome_major = *pick(CHROME_UA_MAJOR, base[4]);

        let canvas_noise_seed = derive_channel_seed(seed, "canvas");
        let audio_noise_seed = derive_channel_seed(seed, "audio");
        let fonts_seed = derive_channel_seed(seed, "fonts");
        let ua_metadata = build_ua_metadata(chrome_major);
        let (webgl_vendor, webgl_renderer) =
            derive_webgl_identity(seed, &ua_metadata.platform);

        let persona = PersonaV1 {
            schema_version: PERSONA_SCHEMA_VERSION,
            seed: seed.to_string(),
            ua: build_ua(chrome_major),
            ua_metadata,
            accept_language: language.accept_language.to_string(),
            languages: language.languages.iter().map(|s| s.to_string()).collect(),
            timezone_id: language.timezone.to_string(),
            screen: PersonaScreen {
                width: screen.width,
                height: screen.height,
                device_scale_factor: screen.dpr,
            },
            hardware_concurrency: cpu,
            device_memory: memory,
            canvas_noise_seed,
            audio_noise_seed,
            fonts_seed,
            webgl_vendor,
            webgl_renderer,
            webrtc_policy: WebRtcPolicy::DisableNonProxiedUdp,
        };

        Ok(persona)
    }
}

/// Choose a language profile. When the proxy exit geo reports a timezone or
/// country we can match against the curated set, prefer that bundle so the
/// persona stays coherent with the proxy. Otherwise fall back to the stable
/// seed-derived pick.
fn pick_language_profile(base: &[u8], hints: &PersonaHints) -> &'static LanguageProfile {
    if let Some(geo) = &hints.proxy_geo {
        if let Some(tz) = geo.timezone.as_deref().filter(|s| !s.is_empty()) {
            if let Some(found) = LANG_PROFILES.iter().find(|p| p.timezone == tz) {
                return found;
            }
        }
        if let Some(country) = geo.country.as_deref().filter(|s| !s.is_empty()) {
            if let Some(found) = LANG_PROFILES
                .iter()
                .find(|p| p.country.eq_ignore_ascii_case(country))
            {
                return found;
            }
        }
    }
    pick(LANG_PROFILES, base[0])
}

/// Index into a fixed table by a single hash byte. Tables are always non-empty.
fn pick<T>(table: &[T], byte: u8) -> &T {
    let index = (byte as usize) % table.len();
    &table[index]
}

/// `hex(sha256(seed + ":" + label))` — a stable 64-char per-channel noise seed.
pub fn derive_channel_seed(seed: &str, label: &str) -> String {
    let digest = Sha256::digest(format!("{seed}:{label}").as_bytes());
    hex_encode(&digest)
}

fn build_ua(chrome_major: u16) -> String {
    format!(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) \
         Chrome/{chrome_major}.0.0.0 Safari/537.36"
    )
}

fn build_ua_metadata(chrome_major: u16) -> UserAgentMetadata {
    let major = chrome_major.to_string();
    let full = format!("{chrome_major}.0.0.0");
    UserAgentMetadata {
        platform: "Windows".to_string(),
        platform_version: "10.0.0".to_string(),
        architecture: "x86".to_string(),
        bitness: "64".to_string(),
        mobile: false,
        brands: vec![
            UserAgentBrandVersion {
                brand: "Not/A)Brand".to_string(),
                version: "8".to_string(),
            },
            UserAgentBrandVersion {
                brand: "Chromium".to_string(),
                version: major.clone(),
            },
            UserAgentBrandVersion {
                brand: "Google Chrome".to_string(),
                version: major,
            },
        ],
        full_version_list: vec![
            UserAgentBrandVersion {
                brand: "Not/A)Brand".to_string(),
                version: "8.0.0.0".to_string(),
            },
            UserAgentBrandVersion {
                brand: "Chromium".to_string(),
                version: full.clone(),
            },
            UserAgentBrandVersion {
                brand: "Google Chrome".to_string(),
                version: full,
            },
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::persona::distributions::{CPU_VALUES, MEMORY_VALUES};
    use crate::persona::hash::persona_hash;

    #[test]
    fn same_seed_is_identical() {
        let a = PersonaGenerator::generate("seed-1", &PersonaHints::default()).unwrap();
        let b = PersonaGenerator::generate("seed-1", &PersonaHints::default()).unwrap();
        assert_eq!(a, b);
        assert_eq!(persona_hash(&a).unwrap(), persona_hash(&b).unwrap());
    }

    #[test]
    fn different_seed_differs() {
        let a = PersonaGenerator::generate("seed-1", &PersonaHints::default()).unwrap();
        let b = PersonaGenerator::generate("seed-2", &PersonaHints::default()).unwrap();
        assert_ne!(persona_hash(&a).unwrap(), persona_hash(&b).unwrap());
    }

    #[test]
    fn values_land_in_allowed_sets() {
        for i in 0..256 {
            let seed = format!("seed-{i}");
            let p = PersonaGenerator::generate(&seed, &PersonaHints::default()).unwrap();
            assert!(CPU_VALUES.contains(&p.hardware_concurrency));
            assert!(MEMORY_VALUES.contains(&p.device_memory));
            assert!(!p.languages.is_empty());
            assert!(!p.timezone_id.is_empty());
            assert!(p.canvas_noise_seed.len() >= 16);
            assert!(p.audio_noise_seed.len() >= 16);
            assert!(p.fonts_seed.len() >= 16);
            assert_ne!(p.canvas_noise_seed, p.audio_noise_seed);
            assert_ne!(p.fonts_seed, p.canvas_noise_seed);
            assert!(!p.webgl_vendor.is_empty());
            assert!(!p.webgl_renderer.is_empty());
            assert!(p.webgl_renderer.starts_with("ANGLE ("));
            assert!(p.screen.width >= 800 && p.screen.height >= 600);
        }
    }

    #[test]
    fn empty_seed_is_rejected() {
        assert!(PersonaGenerator::generate("  ", &PersonaHints::default()).is_err());
    }

    #[test]
    fn proxy_geo_timezone_steers_language() {
        let hints = PersonaHints {
            proxy_geo: Some(ProxyGeo {
                country: None,
                region: None,
                city: None,
                timezone: Some("Europe/Berlin".to_string()),
                asn: None,
            }),
        };
        let p = PersonaGenerator::generate("any-seed", &hints).unwrap();
        assert_eq!(p.timezone_id, "Europe/Berlin");
        assert_eq!(p.languages.first().map(String::as_str), Some("de-DE"));
    }
}
