//! WebGL vendor/renderer derivation — mirrors `intentbase_webgl_override.cc` so
//! profile-service and the renderer agree on the same GPU identity for a seed.

#[derive(Clone, Copy)]
struct GpuIdentity {
    vendor: &'static str,
    renderer: &'static str,
}

const WINDOWS_GPUS: [GpuIdentity; 4] = [
    GpuIdentity {
        vendor: "Google Inc. (NVIDIA)",
        renderer: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002503) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    },
    GpuIdentity {
        vendor: "Google Inc. (Intel)",
        renderer: "ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    },
    GpuIdentity {
        vendor: "Google Inc. (AMD)",
        renderer: "ANGLE (AMD, AMD Radeon RX 580 Series (0x000067DF) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    },
    GpuIdentity {
        vendor: "Google Inc. (NVIDIA)",
        renderer: "ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F82) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    },
];

const MAC_GPUS: [GpuIdentity; 3] = [
    GpuIdentity {
        vendor: "Google Inc. (Apple)",
        renderer: "ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)",
    },
    GpuIdentity {
        vendor: "Google Inc. (Apple)",
        renderer: "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
    },
    GpuIdentity {
        vendor: "Google Inc. (Intel Inc.)",
        renderer: "ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics OpenGL Engine, OpenGL 4.1)",
    },
];

const LINUX_GPUS: [GpuIdentity; 3] = [
    GpuIdentity {
        vendor: "Google Inc. (Intel)",
        renderer: "ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6 (Core Profile) Mesa 22.0.5)",
    },
    GpuIdentity {
        vendor: "Google Inc. (NVIDIA Corporation)",
        renderer: "ANGLE (NVIDIA Corporation, NVIDIA GeForce GTX 1660/PCIe/SSE2, OpenGL 4.6.0)",
    },
    GpuIdentity {
        vendor: "Google Inc. (AMD)",
        renderer: "ANGLE (AMD, AMD Radeon RX 5700 (radeonsi navi10 LLVM 14.0.0), OpenGL 4.6 (Core Profile) Mesa 22.0.5)",
    },
];

fn gpu_table_for_platform(platform: &str) -> &'static [GpuIdentity] {
    if platform.contains("Mac") {
        return &MAC_GPUS;
    }
    if platform.contains("Linux") || platform.contains("X11") {
        return &LINUX_GPUS;
    }
    &WINDOWS_GPUS
}

const FNV_OFFSET: u64 = 14695981039346656037;
const FNV_PRIME: u64 = 1099511628211;

fn fnv1a64(data: &[u8]) -> u64 {
    let mut hash = FNV_OFFSET;
    for &byte in data {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(FNV_PRIME);
    }
    hash
}

fn hash_combine(hash: u64, value: u64) -> u64 {
    let mut out = hash;
    let mut v = value;
    for _ in 0..8 {
        out ^= v & 0xff;
        out = out.wrapping_mul(FNV_PRIME);
        v >>= 8;
    }
    out
}

/// Derive a platform-consistent WebGL vendor/renderer pair from `seed`.
pub fn derive_webgl_identity(seed: &str, platform: &str) -> (String, String) {
    let table = gpu_table_for_platform(platform);
    let hash = hash_combine(fnv1a64(seed.as_bytes()), fnv1a64(b"webgl.gpu"));
    let index = (hash as usize) % table.len();
    let gpu = &table[index];
    (gpu.vendor.to_string(), gpu.renderer.to_string())
}

/// Maps a derived renderer string to the deep-check GPU profile id (mirrors C++).
pub fn resolve_webgl_params_profile(renderer: &str) -> &'static str {
    if renderer.contains("Metal Renderer: Apple")
        || (renderer.contains("Apple") && renderer.contains("Metal"))
    {
        return "mac-metal";
    }
    if renderer.contains("Intel") {
        return "win-d3d11-integrated";
    }
    "win-d3d11-discrete"
}

pub fn validate_webgl_params_profile(
    profile: &str,
    renderer: &str,
) -> Result<(), String> {
    let expected = resolve_webgl_params_profile(renderer);
    if profile != expected {
        return Err(format!(
            "webglParamsProfile {profile:?} does not match renderer (expected {expected:?})"
        ));
    }
    Ok(())
}

/// F-014: vendor IHV must match renderer ANGLE prefix; backend must match platform.
pub fn validate_webgl_chain(
    vendor: &str,
    renderer: &str,
    platform: &str,
) -> Result<(), String> {
    if !vendor.starts_with("Google Inc.") {
        return Err("webglVendor must start with \"Google Inc.\"".to_string());
    }
    if !renderer.starts_with("ANGLE (") {
        return Err("webglRenderer must be an ANGLE GPU string".to_string());
    }

    let ihv = extract_vendor_ihv(vendor).ok_or_else(|| {
        "webglVendor must contain an IHV in parentheses, e.g. Google Inc. (NVIDIA)".to_string()
    })?;
    let renderer_ihv = renderer
        .strip_prefix("ANGLE (")
        .and_then(|tail| tail.split(',').next())
        .map(str::trim)
        .ok_or_else(|| "webglRenderer must start with ANGLE (<IHV>,".to_string())?;

    if !ihv_matches(ihv, renderer_ihv) {
        return Err(format!(
            "webglRenderer IHV {renderer_ihv:?} does not match webglVendor IHV {ihv:?}"
        ));
    }

    let platform_lower = platform.to_lowercase();
    if platform_lower.contains("win") {
        if !renderer.contains("Direct3D11") {
            return Err("Windows persona webglRenderer must use Direct3D11 backend".to_string());
        }
    } else if platform_lower.contains("mac") {
        if renderer.contains("Direct3D11") {
            return Err("macOS persona webglRenderer must not use Direct3D11".to_string());
        }
    } else if platform_lower.contains("linux") || platform_lower.contains("x11") {
        if renderer.contains("Direct3D11") {
            return Err("Linux persona webglRenderer must not use Direct3D11".to_string());
        }
    }

    Ok(())
}

fn extract_vendor_ihv(vendor: &str) -> Option<&str> {
    let start = vendor.rfind('(')? + 1;
    let end = vendor.rfind(')')?;
    if start >= end {
        return None;
    }
    Some(vendor[start..end].trim())
}

fn ihv_matches(vendor_ihv: &str, renderer_ihv: &str) -> bool {
    let v = vendor_ihv.to_ascii_lowercase();
    let r = renderer_ihv.to_ascii_lowercase();
    v == r
        || (v.contains("nvidia") && r.contains("nvidia"))
        || (v.contains("amd") && r.contains("amd"))
        || (v.contains("intel") && r.contains("intel"))
        || (v.contains("apple") && r.contains("apple"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic_for_same_seed() {
        let a = derive_webgl_identity("stable-seed", "Windows");
        let b = derive_webgl_identity("stable-seed", "Windows");
        assert_eq!(a, b);
    }

    #[test]
    fn different_seeds_can_differ() {
        let a = derive_webgl_identity("seed-a", "Windows");
        let b = derive_webgl_identity("seed-b", "Windows");
        assert_ne!(a.0, b.0);
    }

    #[test]
    fn windows_uses_d3d11_renderer() {
        let (_, renderer) = derive_webgl_identity("seed-windows", "Windows");
        assert!(renderer.contains("Direct3D11"));
    }

    #[test]
    fn mac_avoids_d3d11() {
        let (_, renderer) = derive_webgl_identity("seed-mac", "MacIntel");
        assert!(!renderer.contains("Direct3D11"));
        assert!(renderer.contains("ANGLE"));
    }

    #[test]
    fn validate_chain_accepts_generated_windows() {
        let (vendor, renderer) = derive_webgl_identity("seed-win", "Windows");
        assert!(validate_webgl_chain(&vendor, &renderer, "Windows").is_ok());
    }

    #[test]
    fn validate_chain_rejects_ihv_mismatch() {
        assert!(validate_webgl_chain(
            "Google Inc. (NVIDIA)",
            "ANGLE (AMD, AMD Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)",
            "Windows"
        )
        .is_err());
    }

    #[test]
    fn resolve_profile_discrete_and_integrated() {
        assert_eq!(
            resolve_webgl_params_profile(
                "ANGLE (AMD, AMD Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)"
            ),
            "win-d3d11-discrete"
        );
        assert_eq!(
            resolve_webgl_params_profile(
                "ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)"
            ),
            "win-d3d11-integrated"
        );
    }
}
