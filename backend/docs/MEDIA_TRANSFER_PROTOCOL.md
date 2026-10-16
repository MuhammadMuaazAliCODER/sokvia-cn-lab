# Media transfer protocol

After WebSocket/TCP authentication, the client sends `file.start` with a UUID
transfer ID, conversation/client IDs, safe filename, MIME type, byte length,
SHA-256, and category (`chat` or `voice`). The server validates metadata,
membership, concurrency, and size, then returns `file.ready`.

Each binary packet uses the normal four-byte TCP frame length and this payload:

```text
SKFC | transfer UUID (36 ASCII bytes) | sequence (uint32 BE) | raw bytes
```

The client waits for `file.progress { transferId, received, total }` before sending
the next chunk. After `file.complete`, the server verifies final size/checksum,
stores the private asset, persists the message, and responds with the authoritative
message. `file.cancel` is acknowledged by `file.cancelled`; stable failures arrive
as `file.error { transferId, code }`.

Limits are configured with `MAX_UPLOAD_BYTES`, `MEDIA_CHUNK_BYTES`, and
`MEDIA_TRANSFER_TIMEOUT_SECONDS`. The server permits three active transfers per
user and never trusts client-provided sender identity, extension, progress, or IDs.
