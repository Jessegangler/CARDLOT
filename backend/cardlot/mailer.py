"""Sends CARDLOT's own email, such as the link for a forgotten password (#438). Any mail service that speaks SMTP will
do, always over an encrypted connection. Switched off until the CARDLOT_MAIL_ settings are there (config.py)."""

from __future__ import annotations

import logging
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage

TLS_FROM_THE_START_PORT = 465  # on other ports the connection is encrypted right after it opens
TIMEOUT_SECONDS = 20

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Mailer:
    host: str
    port: int
    username: str
    password: str = field(repr=False)
    sender: str

    def send(self, to: str, subject: str, text: str) -> None:
        message = EmailMessage()
        message["From"], message["To"], message["Subject"] = self.sender, to, subject
        message.set_content(text)
        encryption = ssl.create_default_context()
        if self.port == TLS_FROM_THE_START_PORT:
            server = smtplib.SMTP_SSL(self.host, self.port, timeout=TIMEOUT_SECONDS, context=encryption)
        else:
            server = smtplib.SMTP(self.host, self.port, timeout=TIMEOUT_SECONDS)
        with server:
            if self.port != TLS_FROM_THE_START_PORT:
                server.starttls(context=encryption)
            server.login(self.username, self.password)
            server.send_message(message)

    def send_or_log(self, to: str, subject: str, text: str) -> None:
        """For after the page got its answer: nobody is waiting for an error any more. Never logs the text, which may
        hold a link that lets someone in."""
        try:
            self.send(to, subject, text)
        except (OSError, smtplib.SMTPException) as failed:
            logger.error("An email could not be sent: %s", type(failed).__name__)
