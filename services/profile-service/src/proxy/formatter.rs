use crate::error::ServiceError;
use crate::proxy::model::ResolvedProxyConfig;

/// Chromium proxy command-line arguments derived from a Profile's proxy config.
///
/// Credentials are intentionally NOT embedded in `--proxy-server`: the command
/// line is visible to other processes, so proxy authentication is handled
/// elsewhere (page/network layer in later stages).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChromiumProxyArgs {
    pub proxy_server_arg: String,
    pub proxy_bypass_arg: Option<String>,
}

/// Build the `--proxy-server` (and optional `--proxy-bypass-list`) flags.
pub fn to_chromium_proxy_args(
    config: &ResolvedProxyConfig,
) -> Result<ChromiumProxyArgs, ServiceError> {
    if config.host.trim().is_empty() {
        return Err(ServiceError::ProfileValidation {
            code: "PROXY_INVALID_CONFIG",
            message: "proxy host is empty".to_string(),
        });
    }
    if config.port == 0 {
        return Err(ServiceError::ProfileValidation {
            code: "PROXY_INVALID_CONFIG",
            message: "proxy port is zero".to_string(),
        });
    }

    let proxy_server_arg = format!(
        "--proxy-server={}://{}:{}",
        config.proxy_type.scheme(),
        config.host,
        config.port
    );

    let rules: Vec<String> = config
        .bypass_list
        .iter()
        .map(|rule| rule.trim().to_string())
        .filter(|rule| !rule.is_empty())
        .collect();
    let proxy_bypass_arg = if rules.is_empty() {
        None
    } else {
        Some(format!("--proxy-bypass-list={}", rules.join(";")))
    };

    Ok(ChromiumProxyArgs {
        proxy_server_arg,
        proxy_bypass_arg,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::proxy::model::Secret;
    use intent_base_types::ProxyType;

    fn cfg(proxy_type: ProxyType, bypass: &[&str]) -> ResolvedProxyConfig {
        ResolvedProxyConfig {
            proxy_type,
            host: "127.0.0.1".to_string(),
            port: 1080,
            username: Some("user".to_string()),
            password: Some(Secret::new("secret".to_string())),
            bypass_list: bypass.iter().map(|s| s.to_string()).collect(),
        }
    }

    #[test]
    fn socks5_scheme_and_no_credentials() {
        let args = to_chromium_proxy_args(&cfg(ProxyType::Socks5, &[])).unwrap();
        assert_eq!(args.proxy_server_arg, "--proxy-server=socks5://127.0.0.1:1080");
        assert!(!args.proxy_server_arg.contains("user"));
        assert!(!args.proxy_server_arg.contains("secret"));
        assert!(args.proxy_bypass_arg.is_none());
    }

    #[test]
    fn http_scheme() {
        let args = to_chromium_proxy_args(&cfg(ProxyType::Http, &[])).unwrap();
        assert_eq!(args.proxy_server_arg, "--proxy-server=http://127.0.0.1:1080");
    }

    #[test]
    fn bypass_rules_are_joined() {
        let args = to_chromium_proxy_args(&cfg(ProxyType::Https, &["<-loopback>", "*.test"])).unwrap();
        assert_eq!(
            args.proxy_bypass_arg.as_deref(),
            Some("--proxy-bypass-list=<-loopback>;*.test")
        );
    }

    #[test]
    fn rejects_empty_host() {
        let mut c = cfg(ProxyType::Http, &[]);
        c.host = "  ".to_string();
        assert!(to_chromium_proxy_args(&c).is_err());
    }
}
