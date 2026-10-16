# Cloudinary setup

Create a Cloudinary product environment and copy its cloud name, API key, and API secret into backend-only environment variables. Never add the API secret to a `VITE_` variable.

```text
CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...
```

Assets use the `sokvia/<category>/<owner>/` namespace and authenticated delivery. The database stores only metadata and Cloudinary identifiers. A real image/audio/video test must be run after credentials are configured. Socket-mediated attachment chunks are still pending; current authenticated media endpoints are not represented as final chat-transfer completion.
