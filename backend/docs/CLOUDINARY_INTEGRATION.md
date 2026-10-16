# Cloudinary integration

Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` only
in `backend/.env`. Never put them in `VITE_` variables.

Assets are uploaded with authenticated delivery beneath
`sokvia/<category>/<owner-id>/`. The previous `auth_token` URL approach was removed
because it requires a separately provisioned CDN authentication-token key. Sokvia
now uses Cloudinary's supported signed authenticated-resource URL server-side and
an authorized backend proxy, so the browser sees neither provider secrets nor the
private upstream URL.

The application returns an explicit `503` when storage is not configured or the
provider is unavailable. Provider upload/delete failures do not create successful
database state. Use the integration test below to validate real credentials:

```bash
pytest -q -m integration tests/integration/test_cloudinary_media.py
```
