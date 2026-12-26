from __future__ import annotations

import asyncio
import base64
from email.message import EmailMessage
from functools import lru_cache
import html
import logging
import os
from pathlib import Path
import smtplib
from typing import Any

import httpx

logger = logging.getLogger("rankup.email")

RESEND_API_URL = "https://api.resend.com/emails"
DEFAULT_FROM_EMAIL = "Rank Up <onboarding@resend.dev>"
DEFAULT_APP_URL = "http://localhost:3000"
ASSETS_DIR = Path(__file__).resolve().parent / "assets"
LOGO_PATH = ASSETS_DIR / "rankup-logo.png"

_INLINE_ASSET_SPECS: tuple[tuple[str, str, str, str], ...] = (
    ("rankup-logo", "rankup-logo-anim.gif", "gif", "rankup-logo.png"),
    ("mascot-hepi", "mascot-hepi-pop.gif", "gif", ""),
    ("mascot-exie", "mascot-exie-pop.gif", "gif", ""),
)

_WELCOME_HIGHLIGHTS: tuple[tuple[str, str, str], ...] = (
    (
        "Personalized Exam Prep",
        "Focused practice for JEE Main, JEE Advanced, NEET UG, BITSAT, VITEEE, TS & AP EAMCET.",
        "#e60099",
    ),
    (
        "Daily Goals & Study Streaks",
        "Set your daily question target and keep your practice streak alive every day.",
        "#085cf6",
    ),
    (
        "PYQs, Mock Tests & Formula Sheets",
        "Chapter-wise previous year papers, mock tests, exam countdowns, and quick formula revision.",
        "#ffbd08",
    ),
    (
        "Trick Bits & Rankiee",
        "Short exam-day tricks and Rankiee support whenever you need help solving a question.",
        "#a855f7",
    ),
)


def is_configured() -> bool:
    return bool(os.getenv("RESEND_API_KEY", "").strip())


def is_smtp_configured() -> bool:
    user = os.getenv("GMAIL_SMTP_USER", "").strip()
    app_password = os.getenv("GMAIL_APP_PASSWORD", "").replace(" ", "").strip()
    return bool(user and app_password)


@lru_cache(maxsize=1)
def _load_inline_assets() -> tuple[dict[str, Any], ...]:
    loaded: list[dict[str, Any]] = []
    for cid, filename, subtype, fallback_name in _INLINE_ASSET_SPECS:
        file_path = ASSETS_DIR / filename
        actual_subtype = subtype
        actual_name = filename
        if not file_path.exists() and fallback_name:
            fb_path = ASSETS_DIR / fallback_name
            if fb_path.exists():
                file_path = fb_path
                actual_name = fallback_name
                actual_subtype = fallback_name.rsplit(".", 1)[-1].lower()
        if not file_path.exists():
            continue
        raw = file_path.read_bytes()
        loaded.append(
            {
                "cid": cid,
                "filename": actual_name,
                "subtype": actual_subtype,
                "bytes": raw,
                "b64": base64.b64encode(raw).decode("ascii"),
            }
        )
    return tuple(loaded)


def build_welcome_email(
    name: str, email: str, app_url: str | None = None
) -> tuple[str, str, str]:
    clean_name = (name or "").strip() or "Student"
    first_name = clean_name.split()[0]
    safe_first = html.escape(first_name)
    safe_email = html.escape(email)
    base_url = (app_url or os.getenv("APP_PUBLIC_URL") or DEFAULT_APP_URL).rstrip("/")
    practice_url = html.escape(f"{base_url}/practice", quote=True)
    asset_cids = {asset["cid"] for asset in _load_inline_assets()}

    highlight_rows_html = "\n".join(
        f"""
        <tr>
          <td class="rankup-row" style="padding:11px 0;{'' if idx == len(_WELCOME_HIGHLIGHTS) - 1 else 'border-bottom:1px solid #27272a;'}animation:rankupSlideUp 0.55s ease both;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td width="16" valign="top" style="padding-top:5px;">
                  <span style="display:inline-block;width:8px;height:8px;border-radius:999px;background-color:{accent};"></span>
                </td>
                <td valign="top">
                  <div style="font-size:14px;font-weight:700;color:#ffffff;margin-bottom:3px;">
                    {html.escape(title)}
                  </div>
                  <div style="font-size:13px;line-height:1.5;color:#d4d4d8;">
                    {html.escape(desc)}
                  </div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        """
        for idx, (title, desc, accent) in enumerate(_WELCOME_HIGHLIGHTS)
    )

    logo_block_html = (
        """
        <td width="64" valign="middle" style="padding-right:12px;">
          <img src="cid:rankup-logo" alt="Rank Up" width="56" height="56" style="display:block;width:56px;height:56px;border:0;border-radius:14px;" />
        </td>
        """
        if "rankup-logo" in asset_cids
        else ""
    )

    hepi_corner_html = (
        """
        <td width="116" align="right" valign="bottom" style="padding:0;">
          <img src="cid:mascot-hepi" alt="Hepi" width="112" height="112" class="rankup-corner-mascot" style="display:block;width:112px;height:112px;border:0;" />
        </td>
        """
        if "mascot-hepi" in asset_cids
        else ""
    )

    exie_corner_html = (
        """
        <td width="116" align="right" valign="bottom" style="padding:0;">
          <img src="cid:mascot-exie" alt="Exie" width="112" height="112" class="rankup-corner-mascot" style="display:block;width:112px;height:112px;border:0;" />
        </td>
        """
        if "mascot-exie" in asset_cids
        else ""
    )

    subject = "Welcome to Rank Up — Learn From Anywhere, Practice From Here"
    html_body = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{html.escape(subject)}</title>
  <style>
    @keyframes rankupCardEnter {{
      0% {{ transform: translateY(10px); }}
      100% {{ transform: translateY(0); }}
    }}
    @keyframes rankupSlideUp {{
      0% {{ transform: translateY(6px); }}
      100% {{ transform: translateY(0); }}
    }}
    @keyframes rankupCtaPulse {{
      0%, 100% {{ box-shadow: 0 0 0 0 rgba(230, 0, 153, 0.38); }}
      50% {{ box-shadow: 0 0 0 9px rgba(230, 0, 153, 0); }}
    }}
    @keyframes rankupCornerFloat {{
      0%, 100% {{ transform: translateY(0); }}
      50% {{ transform: translateY(-4px); }}
    }}
    .rankup-card {{ animation: rankupCardEnter 0.55s cubic-bezier(0.22, 1, 0.36, 1) both; }}
    .rankup-cta {{ animation: rankupCtaPulse 2.4s ease-in-out infinite; }}
    .rankup-corner-mascot {{ animation: rankupCornerFloat 2.8s ease-in-out infinite; }}
  </style>
</head>
<body style="margin:0;padding:0;background-color:#111113;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#fafafa;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#111113;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="rankup-card" style="max-width:580px;background-color:#18181b;border:1px solid #27272a;border-radius:22px;overflow:hidden;">
          <tr>
            <td style="padding:0;border-bottom:1px solid #27272a;background-color:#1d1d21;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td valign="middle" style="padding:20px 8px 20px 24px;">
                    <table role="presentation" cellpadding="0" cellspacing="0">
                      <tr>
                        {logo_block_html}
                        <td valign="middle">
                          <div style="font-size:21px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">Rank Up</div>
                          <div style="font-size:12px;color:#d4d4d8;margin-top:2px;">Learn From Anywhere, Practice From Here.</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  {hepi_corner_html}
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 26px 14px;">
              <div style="font-size:22px;font-weight:700;line-height:1.25;color:#ffffff;margin-bottom:10px;">
                Welcome aboard, {safe_first}!
              </div>
              <p style="margin:0 0 18px;font-size:14px;line-height:1.65;color:#e4e4e7;">
                Your Google account (<strong style="color:#ffffff;">{safe_email}</strong>) is now connected to
                <strong style="color:#ffffff;">Rank Up</strong>, the First Personalized Practicing Platform.
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 8px;background-color:#141416;border:1px solid #27272a;border-radius:14px;padding:4px 18px;">
                {highlight_rows_html}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td valign="middle" style="padding:8px 8px 26px 26px;">
                    <p style="margin:0 0 18px;font-size:13px;line-height:1.6;color:#d4d4d8;">
                      Complete your WhatsApp verification and select your stream, class, target year, and exams to unlock your personalized dashboard.
                    </p>
                    <table role="presentation" cellpadding="0" cellspacing="0">
                      <tr>
                        <td class="rankup-cta" style="border-radius:999px;background-color:#e60099;">
                          <a href="{practice_url}" style="display:inline-block;padding:12px 26px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">
                            Start Practicing &rarr;
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                  {exie_corner_html}
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 26px;border-top:1px solid #27272a;background-color:#141416;font-size:12px;line-height:1.5;color:#a1a1aa;">
              Sent by <strong style="color:#e4e4e7;">Rank Up</strong> &middot; Learn From Anywhere, Practice From Here.<br />
              You received this email because you signed in to Rank Up with {safe_email}.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

    highlights_text = "\n".join(f"- {title}: {desc}" for title, desc, _accent in _WELCOME_HIGHLIGHTS)
    text_body = (
        f"Welcome aboard, {first_name}!\n\n"
        f"Your Google account ({email}) is now connected to Rank Up — Learn From Anywhere, Practice From Here.\n\n"
        f"What's waiting for you:\n{highlights_text}\n\n"
        f"Complete your WhatsApp verification and onboarding questions to open your dashboard:\n"
        f"{base_url}/practice\n"
    )
    return subject, html_body, text_body


async def _send_via_resend(
    to_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    reply_to: str,
) -> dict[str, Any]:
    api_key = os.getenv("RESEND_API_KEY", "").strip()
    if not api_key:
        return {"sent": False, "skipped": True, "reason": "RESEND_API_KEY not configured"}

    from_email = os.getenv("RESEND_FROM_EMAIL", DEFAULT_FROM_EMAIL).strip() or DEFAULT_FROM_EMAIL
    payload: dict[str, Any] = {
        "from": from_email,
        "to": [to_email],
        "subject": subject,
        "html": html_body,
        "text": text_body,
    }
    if reply_to:
        payload["reply_to"] = reply_to
    assets = _load_inline_assets()
    if assets:
        payload["attachments"] = [
            {
                "filename": asset["filename"],
                "content": asset["b64"],
                "content_id": asset["cid"],
            }
            for asset in assets
        ]

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                RESEND_API_URL,
                json=payload,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
            )
        if resp.status_code >= 400:
            logger.warning(
                "Resend welcome email failed (%s) for %s: %s",
                resp.status_code,
                to_email,
                resp.text[:300],
            )
            return {
                "sent": False,
                "provider": "resend",
                "status": resp.status_code,
                "detail": resp.text[:300],
            }
        data = resp.json() if resp.content else {}
        logger.info("Sent welcome email via Resend to %s (id=%s)", to_email, data.get("id"))
        return {"sent": True, "provider": "resend", "id": data.get("id")}
    except httpx.HTTPError as exc:
        logger.warning("Resend HTTP error sending welcome email to %s: %s", to_email, exc)
        return {"sent": False, "provider": "resend", "detail": str(exc)}


def _build_mime_message(
    from_user: str,
    to_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    reply_to: str,
) -> EmailMessage:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"Rank Up <{from_user}>"
    msg["To"] = to_email
    if reply_to:
        msg["Reply-To"] = reply_to
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")
    assets = _load_inline_assets()
    if assets:
        alt_parts = msg.get_payload()
        if isinstance(alt_parts, list) and len(alt_parts) > 1:
            html_part = alt_parts[1]
            for asset in assets:
                html_part.add_related(
                    asset["bytes"],
                    maintype="image",
                    subtype=asset["subtype"],
                    cid=f"<{asset['cid']}>",
                    filename=asset["filename"],
                )
    return msg


def _send_via_gmail_smtp(
    to_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    reply_to: str,
) -> dict[str, Any]:
    smtp_user = os.getenv("GMAIL_SMTP_USER", "").strip()
    smtp_pass = os.getenv("GMAIL_APP_PASSWORD", "").replace(" ", "").strip()
    if not smtp_user or not smtp_pass:
        return {"sent": False, "skipped": True, "reason": "Gmail SMTP not configured"}

    msg = _build_mime_message(
        from_user=smtp_user,
        to_email=to_email,
        subject=subject,
        html_body=html_body,
        text_body=text_body,
        reply_to=reply_to,
    )
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=12) as server:
            server.login(smtp_user, smtp_pass)
            server.send_message(msg)
        logger.info("Sent welcome email via Gmail SMTP to %s", to_email)
        return {"sent": True, "provider": "gmail_smtp"}
    except Exception as exc:
        logger.warning("Gmail SMTP failed sending welcome email to %s: %s", to_email, exc)
        return {"sent": False, "provider": "gmail_smtp", "detail": str(exc)}


async def send_welcome_email(to_email: str, name: str) -> dict[str, Any]:
    reply_to = os.getenv("RESEND_REPLY_TO", "").strip()
    subject, html_body, text_body = build_welcome_email(name=name, email=to_email)

    resend_result = await _send_via_resend(
        to_email=to_email,
        subject=subject,
        html_body=html_body,
        text_body=text_body,
        reply_to=reply_to,
    )
    if resend_result.get("sent"):
        return resend_result

    if is_smtp_configured():
        smtp_result = await asyncio.to_thread(
            _send_via_gmail_smtp,
            to_email,
            subject,
            html_body,
            text_body,
            reply_to,
        )
        if smtp_result.get("sent"):
            return smtp_result
        return smtp_result

    return resend_result


def build_mock_room_invite_email(
    *,
    host_name: str,
    room_code: str,
    title: str,
    subjects_label: str,
    question_count: int,
    duration_minutes: int,
    join_url: str,
) -> tuple[str, str, str]:
    safe_host = html.escape(host_name.strip() or "Your friend")
    safe_title = html.escape(title.strip() or "Friend Mock Test")
    safe_code = html.escape(room_code.strip().upper())
    safe_subjects = html.escape(subjects_label.strip() or "PCM")
    safe_url = html.escape(join_url, quote=True)

    subject = f"{host_name.strip() or 'A friend'} invited you to a Rank Up Mock Test ({safe_code})"
    html_body = f"""\
<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#0b0c10;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f4f4f5;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
      <tr>
        <td align="center">
          <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:#13151c;border:1px solid #272a36;border-radius:16px;padding:28px;">
            <tr>
              <td>
                <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#a855f7;">
                  Rank Up &bull; Friend Mock Invitation
                </p>
                <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#ffffff;">
                  {safe_host} invited you to collaborate on a Mock Test
                </h1>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#a1a1aa;">
                  Accept the invitation below to join the live room lobby. The host will start the test for everyone at the same time.
                </p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0b0c10;border:1px solid #272a36;border-radius:12px;padding:16px;margin-bottom:22px;">
                  <tr>
                    <td style="font-size:13px;color:#d4d4d8;padding:4px 0;"><strong>Test:</strong> {safe_title}</td>
                  </tr>
                  <tr>
                    <td style="font-size:13px;color:#d4d4d8;padding:4px 0;"><strong>Room Code:</strong> <span style="color:#c084fc;font-weight:700;">{safe_code}</span></td>
                  </tr>
                  <tr>
                    <td style="font-size:13px;color:#d4d4d8;padding:4px 0;"><strong>Subjects:</strong> {safe_subjects}</td>
                  </tr>
                  <tr>
                    <td style="font-size:13px;color:#d4d4d8;padding:4px 0;"><strong>Format:</strong> {question_count} Questions &bull; {duration_minutes} Minutes</td>
                  </tr>
                </table>
                <a href="{safe_url}" style="display:inline-block;background:#7c3aed;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 24px;border-radius:10px;">
                  Accept &amp; Join Mock Room
                </a>
                <p style="margin:18px 0 0;font-size:12px;color:#71717a;">
                  Or open <a href="{safe_url}" style="color:#a78bfa;">{safe_url}</a> and enter code <strong>{safe_code}</strong>.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>"""

    text_body = (
        f"{host_name} invited you to a Rank Up Friend Mock Test!\n\n"
        f"Test: {title}\n"
        f"Room Code: {room_code}\n"
        f"Subjects: {subjects_label}\n"
        f"Format: {question_count} Questions | {duration_minutes} Minutes\n\n"
        f"Join here: {join_url}\n"
    )
    return subject, html_body, text_body


async def send_mock_room_invite_email(
    *,
    to_email: str,
    host_name: str,
    room_code: str,
    title: str,
    subjects_label: str,
    question_count: int,
    duration_minutes: int,
    join_url: str,
) -> dict[str, Any]:
    reply_to = os.getenv("RESEND_REPLY_TO", "").strip()
    subject, html_body, text_body = build_mock_room_invite_email(
        host_name=host_name,
        room_code=room_code,
        title=title,
        subjects_label=subjects_label,
        question_count=question_count,
        duration_minutes=duration_minutes,
        join_url=join_url,
    )

    if is_smtp_configured():
        smtp_result = await asyncio.to_thread(
            _send_via_gmail_smtp,
            to_email,
            subject,
            html_body,
            text_body,
            reply_to,
        )
        if smtp_result.get("sent"):
            return smtp_result

    if is_configured():
        return await _send_via_resend(
            to_email=to_email,
            subject=subject,
            html_body=html_body,
            text_body=text_body,
            reply_to=reply_to,
        )

    return {"sent": False, "skipped": True, "reason": "No email provider configured"}
