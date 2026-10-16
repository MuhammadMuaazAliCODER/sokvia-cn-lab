# SMTP email setup

For Gmail development, enable two-step verification and create an app password. Do not use the normal Google account password.

```text
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_STARTTLS=true
SMTP_USER=user@gmail.com
SMTP_PASSWORD=<app-password>
EMAIL_FROM=Sokvia <user@gmail.com>
```

The service negotiates STARTTLS, authenticates after TLS, uses a 15-second timeout, and sends multipart plain-text/HTML email. Delivery occurs outside the FastAPI event loop. Codes, passwords, tokens, and credentials are not logged.
