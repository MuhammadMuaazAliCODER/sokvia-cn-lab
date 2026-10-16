# Sokvia media architecture

Chat media follows one production path:

```text
browser -> authenticated WebSocket -> native framed TCP server
        -> bounded temporary file -> authenticated Cloudinary asset
        -> MongoDB attachment/message metadata
```

The browser never receives Cloudinary API credentials or the signed private
provider URL. To read an attachment, an authenticated REST call first checks current
conversation membership and issues a five-minute, attachment-bound media token.
The backend proxy validates that token, rechecks membership, creates the private
Cloudinary signature server-side, and streams the bytes. Incoming `Range` is
forwarded and `Content-Range`, `Content-Length`, `ETag`, and `Last-Modified` are
preserved where supplied by Cloudinary.

Only attachment metadata is stored in MongoDB. Uploads are not reported complete
until provider storage and database persistence succeed. Deletion uses the reverse
ordering: provider deletion must succeed before the database is marked deleted.

Temporary files live under the operating-system temporary directory and are removed
after success, cancellation, connection loss, timeout, or error. E2E teardown also
removes scoped test assets from Cloudinary and the guarded `_e2e` database.
