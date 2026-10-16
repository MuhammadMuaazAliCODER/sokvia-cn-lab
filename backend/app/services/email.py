import asyncio
import logging
import smtplib
import ssl
from email.message import EmailMessage
from html import escape

from app.core.config import settings

logger = logging.getLogger("sokvia.email")


def render_email(kind: str, display_name: str, code: str | None = None) -> tuple[str, str, str]:
    safe_name = escape(display_name)
    content = {
        "verification": ("Verify your Sokvia email", "Confirm your email", "Use this code to finish creating your Sokvia account."),
        "password_reset": ("Reset your Sokvia password", "Password reset requested", "Use this code to continue resetting your password."),
        "welcome": ("Welcome to Sokvia", "You’re verified", "Your Sokvia account is ready. Connect. Communicate. Beyond."),
        "password_changed": ("Your Sokvia password changed", "Password updated", "Your password was changed. If this was not you, contact an administrator immediately."),
        "security": ("Sokvia security notice", "Account security update", "A security-sensitive change was made to your Sokvia account."),
    }[kind]
    subject, heading, message = content
    code_html = f'<div style="font-size:34px;letter-spacing:10px;font-weight:700;color:#101724;margin:24px 0">{escape(code or "")}</div>' if code else ""
    html = f'''<!doctype html><html><body style="margin:0;background:#eef3f7;font-family:Arial,sans-serif;color:#101724"><table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:36px 16px"><table width="560" style="max-width:100%;background:#fff;border-radius:20px"><tr><td style="padding:34px"><div style="font-size:24px;font-weight:800">Sokvia <span style="color:#087e70">●</span></div><p style="color:#536a80">Connect. Communicate. Beyond.</p><h1 style="font-size:26px">{heading}</h1><p>Hello {safe_name},</p><p style="line-height:1.6;color:#536a80">{message}</p>{code_html}<p style="font-size:13px;color:#708498">Never share this code. Sokvia staff will never ask for it.</p></td></tr></table></td></tr></table></body></html>'''
    text = f"Sokvia — {heading}\n\nHello {display_name},\n\n{message}"
    if code: text += f"\n\nYour six-digit code is: {code}\nIt expires in 10 minutes."
    text += "\n\nNever share this code."
    return subject, html, text


class EmailDeliveryError(RuntimeError):
    pass


class EmailService:
    @property
    def configured(self) -> bool:
        return bool(settings.smtp_user and settings.smtp_password and settings.email_from)

    async def send(self, recipient: str, kind: str, display_name: str, code: str | None = None) -> None:
        if not self.configured:
            raise EmailDeliveryError("SMTP is not configured")
        subject, html, text = render_email(kind, display_name, code)
        message = EmailMessage()
        message["Subject"] = subject
        message["From"] = settings.email_from
        message["To"] = recipient
        message.set_content(text)
        message.add_alternative(html, subtype="html")
        try:
            await asyncio.to_thread(self._send_sync, message)
            logger.info("email delivered kind=%s recipient_domain=%s", kind, recipient.rsplit("@", 1)[-1])
        except Exception as exc:
            logger.warning("email delivery failed kind=%s error=%s", kind, type(exc).__name__)
            raise EmailDeliveryError("Email delivery failed") from exc

    def _send_sync(self, message: EmailMessage) -> None:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
            smtp.ehlo()
            if settings.smtp_starttls:
                smtp.starttls(context=ssl.create_default_context())
                smtp.ehlo()
            smtp.login(settings.smtp_user, settings.smtp_password)
            smtp.send_message(message)


email_service = EmailService()
