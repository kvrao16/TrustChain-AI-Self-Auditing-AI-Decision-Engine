"""
Build the TrustChain AI training dataset.

Two sources, kept clearly labelled via the `origin` column:

1. REAL  - UCI SMS Spam Collection (Almeida & Hidalgo, 2011, CC BY 4.0).
           5,574 real SMS messages labelled ham/spam. We map spam -> suspicious (1),
           ham -> legitimate (0). Spam is a *proxy* for suspicious messages: it is
           not the same thing as banking phishing.
2. SYNTHETIC - Template-generated banking messages written for this prototype.
           All banks and domains are fictional; domains use the reserved `.example`
           TLD. No real credentials appear anywhere.

Each synthetic row carries a `template_id`, so the training script can hold out
whole templates for testing (otherwise the model would just memorise templates
and the metrics would be misleadingly high).

Usage:  python ml/build_dataset.py
Output: ml/data/dataset.csv
"""
from __future__ import annotations

import csv
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW = ROOT / "data" / "raw" / "SMSSpamCollection"
OUT = ROOT / "data" / "dataset.csv"

SEED = 42
BANKS = ["Aurora Bank", "Meridian Bank", "Keystone Credit Union", "Harbor Savings", "Lumen Pay"]
OFFICIAL = {
    "Aurora Bank": "aurorabank.example",
    "Meridian Bank": "meridianbank.example",
    "Keystone Credit Union": "keystonecu.example",
    "Harbor Savings": "harborsavings.example",
    "Lumen Pay": "lumenpay.example",
}
NAMES = ["Priya", "Arjun", "Meera", "Rahul", "Ananya", "Kiran", "Sara", "Dev", "Nisha", "Vikram"]
AMOUNTS = ["Rs.1,250.00", "Rs.499.00", "Rs.12,000.00", "Rs.3,780.50", "Rs.75.00", "Rs.8,400.00"]
MERCHANTS = ["CityMart", "FreshBasket", "MetroFuel", "BookNook", "QuickRail", "SkyCinema"]


def bad_domain(bank: str, rng: random.Random) -> str:
    base = OFFICIAL[bank].split(".")[0]
    return rng.choice([
        f"{base}-secure-login.example",
        f"{base}-verify.example",
        f"secure-{base}.example",
        f"{base}.account-update.example",
        "bit.ly/" + "".join(rng.choices("abcdefghjkmnpqrstuvwxyz23456789", k=6)),
        "tinyurl.com/" + "".join(rng.choices("abcdefghjkmnpqrstuvwxyz", k=7)),
        f"http://192.168.{rng.randint(1, 254)}.{rng.randint(1, 254)}/{base}",
    ])


# Suspicious templates (label 1). Each uses: {bank} {url} {name} {amount} {hours}
PHISH = [
    "URGENT: Your {bank} account has been suspended. Verify your identity immediately at {url} or it will be permanently blocked.",
    "Dear Customer, your {bank} KYC is pending. Update your PAN and password within {hours} hours at {url} to avoid account closure.",
    "{bank} ALERT: Unusual login detected. Confirm your card number, CVV and OTP at {url} now to secure your account.",
    "Congratulations! You have won a cashback of {amount} from {bank}. Claim now by entering your net banking login at {url}",
    "Your {bank} debit card will be deactivated today. Share the OTP sent to your phone to reactivate. Act now!",
    "Final notice: {bank} has frozen your account due to suspicious activity. Click {url} and enter your PIN to unlock.",
    "Dear valued customer, a refund of {amount} is waiting. Provide your account password at {url} within {hours} hours to receive it.",
    "{bank}: We could not verify your details. Your account will be closed in {hours} hours. Login here: {url}",
    "Security update required! {bank} customers must re-enter their username, password and OTP at {url} immediately.",
    "Hi {name}, your {bank} reward points worth {amount} expire today. Redeem by verifying your card CVV at {url}",
    "Your {bank} net banking is locked. Reply with your customer ID and password to restore access urgently.",
    "IMPORTANT: Tax refund of {amount} approved. {bank} needs your card details and OTP to process. Visit {url}",
]

# Legitimate templates (label 0).
LEGIT = [
    "{bank}: {amount} debited from a/c XX{acct} at {merchant} on {date}. Not you? Call the number on the back of your card.",
    "{bank}: Your OTP for the transaction of {amount} at {merchant} is {otp}. Never share your OTP with anyone, including bank staff.",
    "Hi {name}, your {bank} statement for {month} is now available in the mobile app. We will never ask for your password.",
    "{bank}: {amount} credited to a/c XX{acct} on {date}. Available balance can be checked in the official app.",
    "Dear {name}, your {bank} credit card bill of {amount} is due on {date}. Pay via the official app or {official}.",
    "{bank}: Your new debit card has been dispatched and will arrive within 5 working days. Track it at {official}.",
    "Reminder from {bank}: your branch appointment is confirmed for {date} at 11:00. No action is needed.",
    "{bank}: Your fixed deposit of {amount} has matured and been credited to a/c XX{acct}. Details at {official}.",
    "Hi {name}, thanks for contacting {bank} support. Your request #{ticket} has been resolved. Reply STOP to opt out.",
    "{bank}: Auto-pay of {amount} to {merchant} scheduled for {date}. Manage mandates in the official app.",
    "{bank} will never call or message you asking for your PIN, OTP or password. Report suspicious messages to {official}.",
    "Hi {name}, your {bank} loan EMI of {amount} was received on {date}. Thank you.",
]


def fill(tpl: str, rng: random.Random) -> str:
    bank = rng.choice(BANKS)
    return tpl.format(
        bank=bank,
        url=bad_domain(bank, rng),
        official=OFFICIAL[bank],
        name=rng.choice(NAMES),
        amount=rng.choice(AMOUNTS),
        hours=rng.choice([2, 12, 24, 48]),
        merchant=rng.choice(MERCHANTS),
        acct=rng.randint(1000, 9999),
        date=f"{rng.randint(1, 28):02d}-{rng.choice(['Jan', 'Mar', 'Jun', 'Sep', 'Nov'])}-26",
        otp=rng.randint(100000, 999999),
        month=rng.choice(["October", "November", "December"]),
        ticket=rng.randint(10000, 99999),
    )


def main() -> None:
    rng = random.Random(SEED)
    rows = []
    with RAW.open(encoding="utf-8") as fh:
        for line in fh:
            label, _, text = line.rstrip("\n").partition("\t")
            if not text:
                continue
            rows.append({"text": text, "label": 1 if label == "spam" else 0,
                         "origin": "uci_sms_spam", "template_id": ""})
    per_template = 40
    for i, tpl in enumerate(PHISH):
        for _ in range(per_template):
            rows.append({"text": fill(tpl, rng), "label": 1, "origin": "synthetic", "template_id": f"P{i:02d}"})
    for i, tpl in enumerate(LEGIT):
        for _ in range(per_template):
            rows.append({"text": fill(tpl, rng), "label": 0, "origin": "synthetic", "template_id": f"L{i:02d}"})
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=["text", "label", "origin", "template_id"])
        writer.writeheader()
        writer.writerows(rows)
    real = sum(r["origin"] == "uci_sms_spam" for r in rows)
    print(f"Wrote {len(rows)} rows -> {OUT} (real={real}, synthetic={len(rows) - real})")


if __name__ == "__main__":
    main()
