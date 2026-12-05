//! Incremental Server-Sent Events (SSE) adapter for long-lived HTTP streams.
//!
//! Browser fetch delivers partial lines across chunks. [`eventsource_stream`] reassembles
//! those chunks into one `data:` payload per event. Callers parse the JSON themselves.

use eventsource_stream::Eventsource;
use futures::Stream;
use futures::StreamExt;

use crate::Error;

/// Map a byte stream of SSE frames into UTF-8 JSON payload strings (one per event).
pub(crate) fn sse_json_payload_stream<S>(
    byte_stream: S,
) -> impl Stream<Item = Result<String, Error>> + Unpin
where
    S: Stream<Item = Result<bytes::Bytes, reqwest::Error>> + Unpin,
{
    Box::pin(
        byte_stream
            .eventsource()
            .map(|result| result.map(|event| event.data).map_err(Error::request)),
    )
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use bytes::Bytes;
    use futures::StreamExt;

    #[tokio::test]
    async fn split_data_line_yields_one_payload() {
        let chunks = futures::stream::iter([
            Ok::<_, reqwest::Error>(Bytes::from_static(b"data: {\"a\":")),
            Ok(Bytes::from_static(b"1}\n\n")),
        ]);

        let mut payloads = sse_json_payload_stream(chunks);
        let payload = payloads.next().await.expect("one event").expect("payload");
        assert_eq!(payload, r#"{"a":1}"#);
        assert!(payloads.next().await.is_none());
    }
}
