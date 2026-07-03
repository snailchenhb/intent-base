use intent_base_types::ProxyGeo;

/// Resolve basic geo information for a proxy exit IP.
///
/// Stage 3 ships the interface only and always returns `None`; geo lookup must
/// never affect the success/failure of a connectivity check. A later stage can
/// back this with a local mmdb or a self-hosted geoip service.
pub async fn lookup_geo(_exit_ip: &str) -> Option<ProxyGeo> {
    None
}
