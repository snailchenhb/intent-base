//! Built-in profile templates shipped with the service.

use intent_base_types::{PersonaV1, ProfileTemplateV1, ProxyGeo};

use crate::error::ServiceError;
use crate::persona::generator::{PersonaGenerator, PersonaHints};

const TEMPLATE_SCHEMA_VERSION: u32 = 1;

fn gb_hints() -> PersonaHints {
    PersonaHints {
        proxy_geo: Some(ProxyGeo {
            country: Some("GB".to_string()),
            region: None,
            city: None,
            timezone: Some("Europe/London".to_string()),
            asn: None,
        }),
    }
}

fn us_hints() -> PersonaHints {
    PersonaHints {
        proxy_geo: Some(ProxyGeo {
            country: Some("US".to_string()),
            region: None,
            city: None,
            timezone: Some("America/Los_Angeles".to_string()),
            asn: None,
        }),
    }
}

fn template(
    id: &str,
    name: &str,
    description: &str,
    seed: &str,
    persona: PersonaV1,
) -> ProfileTemplateV1 {
    ProfileTemplateV1 {
        schema_version: TEMPLATE_SCHEMA_VERSION,
        id: id.to_string(),
        name: name.to_string(),
        description: description.to_string(),
        seed: seed.to_string(),
        tags: vec![format!("template:{id}")],
        persona,
        proxy: None,
        builtin: true,
        updated_at: None,
    }
}

/// Curated templates for v1.0.0.
pub fn builtin_templates() -> Result<Vec<ProfileTemplateV1>, ServiceError> {
    let gb = PersonaGenerator::generate("template:win-en-gb-desktop:v1", &gb_hints())?;
    let us = PersonaGenerator::generate("template:win-en-us-mobile:v1", &us_hints())?;

    Ok(vec![
        template(
            "win-en-gb-desktop",
            "Windows EN-GB Desktop",
            "UK English desktop browser with Europe/London timezone.",
            "template:win-en-gb-desktop:v1",
            gb,
        ),
        template(
            "win-en-us-mobile",
            "Windows EN-US Compact",
            "US English profile with compact laptop screen geometry.",
            "template:win-en-us-mobile:v1",
            us,
        ),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_templates_have_expected_locales() {
        let items = builtin_templates().unwrap();
        assert_eq!(items.len(), 2);
        let gb = items.iter().find(|t| t.id == "win-en-gb-desktop").unwrap();
        assert_eq!(gb.persona.languages.first().map(String::as_str), Some("en-GB"));
        let us = items.iter().find(|t| t.id == "win-en-us-mobile").unwrap();
        assert_eq!(us.persona.languages.first().map(String::as_str), Some("en-US"));
    }
}
