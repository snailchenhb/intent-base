//! Canvas dither preset validation — mirrors C++ preset table.

use intent_base_types::canvas_dither_presets_generated::{
    is_valid_canvas_dither_preset, DEFAULT_CANVAS_DITHER_PRESET,
};

pub fn validate_canvas_dither_preset(preset: &str) -> Result<(), String> {
    if is_valid_canvas_dither_preset(preset) {
        Ok(())
    } else {
        Err(format!(
            "canvasDitherPreset {preset:?} is unknown (expected one of {:?})",
            intent_base_types::canvas_dither_presets_generated::CANVAS_DITHER_PRESET_IDS
        ))
    }
}

pub fn default_canvas_dither_preset() -> &'static str {
    DEFAULT_CANVAS_DITHER_PRESET
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_preset_is_valid() {
        validate_canvas_dither_preset(DEFAULT_CANVAS_DITHER_PRESET).unwrap();
    }
}
