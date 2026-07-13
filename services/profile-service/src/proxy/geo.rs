use intent_base_types::ProxyGeo;
use std::net::IpAddr;

/// Default GeoIP lookup template. `{ip}` is replaced with the exit address.
/// Set `INTENT_BASE_GEO_LOOKUP_ENDPOINT=off` to disable lookups.
pub const DEFAULT_GEO_LOOKUP_TEMPLATE: &str =
    "http://ip-api.com/json/{ip}?fields=status,message,countryCode,regionName,city,timezone,as";

const GEO_LOOKUP_TIMEOUT_MS: u64 = 4_000;

/// Resolve basic geo information for a proxy exit IP.
///
/// Geo lookup must never affect the success/failure of a connectivity check.
/// Failures are logged at debug level and return `None`.
pub async fn lookup_geo(exit_ip: &str) -> Option<ProxyGeo> {
    if should_skip_ip(exit_ip) {
        return None;
    }

    let template = std::env::var("INTENT_BASE_GEO_LOOKUP_ENDPOINT")
        .unwrap_or_else(|_| DEFAULT_GEO_LOOKUP_TEMPLATE.to_string());
    if template.trim().is_empty() || template.eq_ignore_ascii_case("off") {
        return None;
    }

    let url = template.replace("{ip}", exit_ip);
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_millis(GEO_LOOKUP_TIMEOUT_MS))
        .build()
    {
        Ok(c) => c,
        Err(err) => {
            tracing::debug!("geo lookup client build failed: {err}");
            return None;
        }
    };

    let body = match client.get(&url).send().await {
        Ok(resp) if resp.status().is_success() => match resp.json::<serde_json::Value>().await {
            Ok(json) => json,
            Err(err) => {
                tracing::debug!("geo lookup json parse failed for {exit_ip}: {err}");
                return None;
            }
        },
        Ok(resp) => {
            tracing::debug!(
                "geo lookup HTTP {} for {exit_ip}",
                resp.status().as_u16()
            );
            return None;
        }
        Err(err) => {
            tracing::debug!("geo lookup request failed for {exit_ip}: {err}");
            return None;
        }
    };

    parse_geo_response(&body)
}

fn should_skip_ip(ip: &str) -> bool {
    let Ok(addr) = ip.parse::<IpAddr>() else {
        return true;
    };
    match addr {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => v6.is_loopback() || v6.is_unique_local(),
    }
}

fn parse_geo_response(body: &serde_json::Value) -> Option<ProxyGeo> {
    if body.get("status").and_then(|v| v.as_str()) != Some("success") {
        return None;
    }

    let country = body.get("countryCode").and_then(|v| non_empty_str(v));
    let region = body.get("regionName").and_then(|v| non_empty_str(v));
    let city = body.get("city").and_then(|v| non_empty_str(v));
    let timezone = body.get("timezone").and_then(|v| non_empty_str(v));
    let asn = body.get("as").and_then(|v| non_empty_str(v));

    if country.is_none() && timezone.is_none() {
        return None;
    }

    Some(ProxyGeo {
        country,
        region,
        city,
        timezone,
        asn,
    })
}

fn non_empty_str(value: &serde_json::Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_successful_ip_api_response() {
        let body = serde_json::json!({
            "status": "success",
            "countryCode": "GB",
            "regionName": "England",
            "city": "London",
            "timezone": "Europe/London",
            "as": "AS12345 Example ISP"
        });
        let geo = parse_geo_response(&body).expect("geo");
        assert_eq!(geo.country.as_deref(), Some("GB"));
        assert_eq!(geo.timezone.as_deref(), Some("Europe/London"));
    }

    #[test]
    fn parse_failure_status_returns_none() {
        let body = serde_json::json!({ "status": "fail", "message": "private range" });
        assert!(parse_geo_response(&body).is_none());
    }

    #[test]
    fn skip_private_ips() {
        assert!(should_skip_ip("127.0.0.1"));
        assert!(should_skip_ip("10.0.0.1"));
        assert!(should_skip_ip("192.168.1.1"));
        assert!(!should_skip_ip("8.8.8.8"));
    }
}
