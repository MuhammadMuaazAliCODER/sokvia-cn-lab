from app.services.email import render_email


def test_verification_email_has_html_and_plain_text():
    subject, html, text = render_email("verification", "Maya <Chen>", "123456")
    assert "Verify" in subject
    assert "123456" in html and "123456" in text
    assert "Maya &lt;Chen&gt;" in html
    assert "Never share" in text


def test_password_changed_email_does_not_include_credentials():
    _, html, text = render_email("password_changed", "Maya")
    assert "password was changed" in html
    assert "token" not in text.lower()
