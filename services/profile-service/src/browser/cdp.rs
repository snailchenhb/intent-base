use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;

use crate::error::ServiceError;

const BROWSER_CLOSE_MESSAGE: &str = r#"{"id":1,"method":"Browser.close"}"#;

/// Ask Chromium to shut down gracefully by sending `Browser.close` over the
/// DevTools websocket.
///
/// This is a deliberately tiny hand-rolled websocket client: it performs the
/// HTTP upgrade handshake and writes a single masked text frame, which is all
/// `Browser.close` needs. The server response is not validated beyond the `101`
/// status because the browser begins shutting down immediately. Any failure is
/// surfaced as `CdpCloseFailed`; the caller falls back to killing the process.
pub async fn browser_close(ws_endpoint: &str, deadline: Duration) -> Result<(), ServiceError> {
    timeout(deadline, send_close(ws_endpoint))
        .await
        .map_err(|_| ServiceError::CdpCloseFailed("timed out".to_string()))?
}

async fn send_close(ws_endpoint: &str) -> Result<(), ServiceError> {
    let (host, port, path) = parse_ws_endpoint(ws_endpoint)?;

    let mut stream = TcpStream::connect((host.as_str(), port))
        .await
        .map_err(|err| ServiceError::CdpCloseFailed(format!("connect: {err}")))?;

    let key = ws_key();
    let request = format!(
        "GET {path} HTTP/1.1\r\n\
         Host: {host}:{port}\r\n\
         Upgrade: websocket\r\n\
         Connection: Upgrade\r\n\
         Sec-WebSocket-Key: {key}\r\n\
         Sec-WebSocket-Version: 13\r\n\r\n"
    );
    stream
        .write_all(request.as_bytes())
        .await
        .map_err(|err| ServiceError::CdpCloseFailed(format!("handshake write: {err}")))?;

    read_handshake_response(&mut stream).await?;

    let frame = masked_text_frame(BROWSER_CLOSE_MESSAGE.as_bytes());
    stream
        .write_all(&frame)
        .await
        .map_err(|err| ServiceError::CdpCloseFailed(format!("frame write: {err}")))?;
    stream
        .flush()
        .await
        .map_err(|err| ServiceError::CdpCloseFailed(format!("flush: {err}")))?;

    Ok(())
}

/// Read until the end of the HTTP upgrade response headers and confirm a `101`.
async fn read_handshake_response(stream: &mut TcpStream) -> Result<(), ServiceError> {
    let mut buf = Vec::with_capacity(256);
    let mut byte = [0u8; 1];
    loop {
        let n = stream
            .read(&mut byte)
            .await
            .map_err(|err| ServiceError::CdpCloseFailed(format!("handshake read: {err}")))?;
        if n == 0 {
            break;
        }
        buf.push(byte[0]);
        if buf.ends_with(b"\r\n\r\n") {
            break;
        }
        if buf.len() > 8192 {
            return Err(ServiceError::CdpCloseFailed(
                "handshake response too large".to_string(),
            ));
        }
    }

    let head = String::from_utf8_lossy(&buf);
    let first_line = head.lines().next().unwrap_or("");
    if !first_line.contains("101") {
        return Err(ServiceError::CdpCloseFailed(format!(
            "unexpected handshake response: {first_line}"
        )));
    }
    Ok(())
}

/// Parse `ws://host:port/path` into its parts.
fn parse_ws_endpoint(endpoint: &str) -> Result<(String, u16, String), ServiceError> {
    let rest = endpoint
        .strip_prefix("ws://")
        .ok_or_else(|| ServiceError::CdpCloseFailed(format!("not a ws url: {endpoint}")))?;
    let (authority, path) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    let (host, port) = authority
        .rsplit_once(':')
        .ok_or_else(|| ServiceError::CdpCloseFailed(format!("missing port: {endpoint}")))?;
    let port: u16 = port
        .parse()
        .map_err(|_| ServiceError::CdpCloseFailed(format!("invalid port: {endpoint}")))?;
    Ok((host.to_string(), port, path.to_string()))
}

/// A random `Sec-WebSocket-Key`: base64 of 16 random bytes.
fn ws_key() -> String {
    let bytes = *uuid::Uuid::new_v4().as_bytes();
    base64_encode(&bytes)
}

/// Build a client-to-server masked text frame for a small (<126 byte) payload.
fn masked_text_frame(payload: &[u8]) -> Vec<u8> {
    debug_assert!(payload.len() < 126, "payload fits in a 7-bit length");
    let mask = {
        let b = uuid::Uuid::new_v4().into_bytes();
        [b[0], b[1], b[2], b[3]]
    };
    let mut frame = Vec::with_capacity(6 + payload.len());
    frame.push(0x81); // FIN + text opcode
    frame.push(0x80 | (payload.len() as u8)); // mask bit + length
    frame.extend_from_slice(&mask);
    for (i, byte) in payload.iter().enumerate() {
        frame.push(byte ^ mask[i % 4]);
    }
    frame
}

/// Minimal standard base64 encoder with padding.
fn base64_encode(input: &[u8]) -> String {
    const ALPHABET: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(ALPHABET[((triple >> 18) & 0x3f) as usize] as char);
        out.push(ALPHABET[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(ALPHABET[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(ALPHABET[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ws_endpoint() {
        let (host, port, path) =
            parse_ws_endpoint("ws://127.0.0.1:52341/devtools/browser/abc").unwrap();
        assert_eq!(host, "127.0.0.1");
        assert_eq!(port, 52341);
        assert_eq!(path, "/devtools/browser/abc");
    }

    #[test]
    fn base64_matches_known_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn frame_is_masked_text() {
        let frame = masked_text_frame(b"hi");
        assert_eq!(frame[0], 0x81);
        assert_eq!(frame[1], 0x80 | 2);
        assert_eq!(frame.len(), 2 + 4 + 2);
        // Unmasking restores the payload.
        let mask = [frame[2], frame[3], frame[4], frame[5]];
        let decoded: Vec<u8> = frame[6..]
            .iter()
            .enumerate()
            .map(|(i, b)| b ^ mask[i % 4])
            .collect();
        assert_eq!(decoded, b"hi");
    }
}
