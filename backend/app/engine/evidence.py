"""
Evidence extraction ("Evidence DNA").

Every indicator found in a message becomes an evidence item with provenance:
where it came from (source), how it was found (extraction_method), the exact
text span, which hypothesis it supports (polarity) and its verification status.

Extraction is transparent and rule-based (regular expressions, a URL parser and
metadata checks). These rules detect *patterns*; they do not "understand" the
message, and every item records the rule that produced it so a reviewer can
judge it.

Polarity:   "risk"        -> supports the hypothesis "this message is suspicious"
            "legitimacy"  -> contradicts it (supports "legitimate")
Topic:      groups evidence about the same aspect (identity, link, request, tone)
            so the conflict detector can find contradictions within an aspect.
"""
from __future__ import annotations

import hashlib
import ipaddress
import re
import uuid
from datetime import datetime, timezone
from urllib.parse import urlparse

from .text import normalize

# --------------------------------------------------------------------------- catalogue
# category -> (label, polarity, topic, base weight, explanation)
# Weights are log-odds style: positive raises risk, negative lowers it.
CATALOG: dict[str, tuple[str, str, str, float, str]] = {
    "credential_request": ("Credential / secret requested", "risk", "request", 2.0,
                           "The message asks the recipient to share or enter a secret (password, OTP, PIN, CVV, card number or login). Legitimate institutions do not request these by message."),
    "payment_request": ("Payment or fee requested", "risk", "request", 1.2,
                        "The message asks for a payment, fee or transfer to unlock a benefit or avoid a penalty."),
    "suspicious_link": ("Suspicious link", "risk", "link", 1.5,
                        "The URL has characteristics associated with phishing (see flags)."),
    "unverified_link": ("Link to unverified domain", "risk", "link", 0.6,
                        "The URL points to a domain that is not on the trusted-domain list. That alone is weak evidence."),
    "urgency": ("Urgency pressure", "risk", "tone", 1.0,
                "Time pressure language is a common manipulation technique that discourages careful checking."),
    "threat_consequence": ("Threat of account action", "risk", "tone", 1.2,
                           "The message threatens suspension, blocking or closure to force a reaction."),
    "reward_lure": ("Reward / prize lure", "risk", "tone", 1.0,
                    "Unexpected rewards, prizes or refunds are a common lure."),
    "generic_greeting": ("Generic greeting", "risk", "identity", 0.5,
                         "Impersonal greetings such as 'Dear Customer' are weak evidence of a bulk or spoofed message."),
    "unverified_sender": ("Sender not verified", "risk", "identity", 1.0,
                          "Submitted metadata states the sender could not be verified."),
    "sender_domain_mismatch": ("Sender domain mismatch", "risk", "identity", 1.2,
                               "The sender's email domain is not a trusted domain, although the message refers to a financial institution."),
    "security_disclaimer": ("Security disclaimer present", "legitimacy", "request", -1.2,
                            "The message warns the recipient never to share secrets, which is typical of genuine institutional messages."),
    "official_channel_guidance": ("Directs to official channel", "legitimacy", "request", -0.8,
                                  "The message directs the user to an official app, branch or card-back number instead of a link."),
    "official_domain_link": ("Link to trusted domain", "legitimacy", "link", -1.5,
                             "The URL's host matches a domain on the configured trusted-domain list."),
    "verified_sender": ("Sender verified (metadata)", "legitimacy", "identity", -1.5,
                        "Submitted metadata states the sender is verified, e.g. a registered sender ID."),
    "sender_domain_match": ("Sender domain trusted", "legitimacy", "identity", -1.0,
                            "The sender's email domain is on the trusted-domain list."),
    "personalized_greeting": ("Personalised greeting", "legitimacy", "identity", -0.4,
                              "Addressing the recipient by name is weak evidence that the sender knows the customer."),
    "masked_account_reference": ("Masked account reference", "legitimacy", "identity", -0.6,
                                 "Masked account numbers (e.g. XX1234) are typical of genuine transaction alerts."),
    "informational_notice": ("Informational notice", "legitimacy", "tone", -0.5,
                             "The message reports a completed event (debit, credit, dispatch, statement) rather than demanding action."),
    "clean_scan": ("No risk indicators found", "legitimacy", "scan", -0.6,
                   "Every risk rule (credential requests, links, urgency, threats, lures, payment requests, generic greetings) "
                   "was run on the text and none matched. Absence of indicators is weak evidence, not proof."),
    "no_action_required": ("No action required", "legitimacy", "tone", -0.6,
                           "The message explicitly states that no action is required."),
}

URL_SHORTENERS = {"bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "ow.ly", "rb.gy", "shorturl.at", "tiny.cc"}
RISKY_TLDS = {"xyz", "top", "tk", "ml", "ga", "cf", "gq", "zip", "click", "country", "work"}
HOST_KEYWORDS = ("secure", "verify", "login", "update", "account", "kyc", "unlock", "confirm", "signin")

URL_FIND_RE = re.compile(
    r"(?:https?://|www\.)[^\s,;)]+|\b(?:\d{1,3}\.){3}\d{1,3}(?:/[^\s,;)]*)?|\b(?:[a-z0-9-]+\.)+(?:com|net|org|in|io|ly|co|info|xyz|top|example|biz|me|tk|ml|click)(?:/[^\s,;)]*)?",
    re.IGNORECASE,
)
CREDENTIAL_RE = re.compile(
    r"\b(password|passcode|pin|otp|one[- ]time password|cvv|cvc|card (?:number|details)|net ?banking login|login details|username|customer id|security code|pan)\b",
    re.IGNORECASE,
)
REQUEST_VERB_RE = re.compile(
    r"\b(share|send|enter|provide|confirm|verify|update|reply with|re-enter|submit|give|type|tell us|fill)\b", re.IGNORECASE)
NEGATION_RE = re.compile(r"\b(never|not|don't|do not|won't|will not|no one|nobody)\b", re.IGNORECASE)
# A sentence ends at . ! ? followed by whitespace/end, so dots inside URLs/amounts don't split it.
SENTENCE_RE = re.compile(r"(?:[^.!?\n]|[.!?](?=\S))+[.!?]?")
LINK_REFERENCE_RE = re.compile(r"\b(click|tap|link|visit|login here|log in here|open the link)\b", re.IGNORECASE)
# Words that make a financial / institutional claim the system should be able to verify.
ORG_REFERENCE_RE = re.compile(
    r"\b(bank|banking|credit union|savings|pay|payment|wallet|upi|account|a/c|statement|card|loan|kyc|otp|transaction|refund|tax)\b",
    re.IGNORECASE)

PATTERN_RULES: list[tuple[str, re.Pattern]] = [
    ("urgency", re.compile(r"\b(urgent(?:ly)?|immediately|act now|right away|asap|final notice|last chance|within \d+ ?(?:hours|hrs|minutes)|expires? today|today only)\b", re.I)),
    ("threat_consequence", re.compile(r"\b(suspended|blocked|deactivated|frozen|closed|locked|terminated|closure|permanently)\b", re.I)),
    ("reward_lure", re.compile(r"\b(won|winner|prize|cashback|lottery|congratulations|claim now|free gift|reward points)\b", re.I)),
    ("payment_request", re.compile(r"\b(pay (?:a |the )?(?:fee|charge)|processing fee|transfer (?:rs|inr|₹)|send money|registration fee)\b", re.I)),
    ("generic_greeting", re.compile(r"\b(dear (?:valued )?(?:customer|user|client|member|sir|madam|account holder))\b", re.I)),
    ("official_channel_guidance", re.compile(r"(number on the back of your card|official (?:mobile )?app|nearest branch|official website)", re.I)),
    ("masked_account_reference", re.compile(r"\b(?:a/c|acct|account)\s*(?:no\.?\s*)?(?:x{2,}|\*{2,})\d{3,4}\b", re.I)),
    ("informational_notice", re.compile(r"\b(debited|credited|dispatched|statement (?:for|is)|has matured|was received|has been resolved|is confirmed)\b", re.I)),
    ("no_action_required", re.compile(r"\b(no action (?:is )?(?:needed|required))\b", re.I)),
    ("personalized_greeting", re.compile(r"^(?:hi|hello|dear)\s+(?!customer|user|client|member|sir|madam|valued)[A-Z][a-z]+", re.M)),
]


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10].upper()}"


def fingerprint(category: str, span: str) -> str:
    return hashlib.sha1(f"{category}|{normalize(span)}".encode()).hexdigest()[:16]


def make_evidence(category: str, span: str, start: int | None, end: int | None, *, source: str,
                  source_detail: str, method: str, status: str, explanation: str | None = None,
                  weight: float | None = None, extra: dict | None = None) -> dict:
    label, polarity, topic, base_w, base_expl = CATALOG[category]
    return {
        "id": new_id("EV"),
        "category": category,
        "label": label,
        "polarity": polarity,
        "topic": topic,
        "weight": round(weight if weight is not None else base_w, 3),
        "text_span": span,
        "span_start": start,
        "span_end": end,
        "source": source,
        "source_detail": source_detail,
        "extraction_method": method,
        "explanation": explanation or base_expl,
        "verification_status": status,
        "fingerprint": fingerprint(category, span),
        "duplicate_of": None,
        "extracted_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        **(extra or {}),
    }


def _host_of(raw: str) -> str:
    candidate = raw if re.match(r"^https?://", raw, re.I) else "http://" + raw
    return (urlparse(candidate).hostname or "").lower().rstrip(".")


def analyze_url(raw: str, trusted_domains: list[str]) -> tuple[str, list[str]]:
    """Return (category, flags) for a URL using transparent checks."""
    host = _host_of(raw)
    trusted = [d.lower() for d in trusted_domains]
    if any(host == d or host.endswith("." + d) for d in trusted):
        return "official_domain_link", []
    flags: list[str] = []
    try:
        ipaddress.ip_address(host)
        flags.append("raw IP address instead of a domain name")
    except ValueError:
        pass
    if host in URL_SHORTENERS:
        flags.append(f"URL shortener ({host}) hides the real destination")
    if raw.lower().startswith("http://"):
        flags.append("unencrypted http:// link")
    brand_labels = {d.split(".")[0] for d in trusted}
    if any(b and b in host for b in brand_labels):
        flags.append("look-alike domain: contains a trusted brand name but is not the trusted domain")
    kws = [k for k in HOST_KEYWORDS if k in host]
    if kws:
        flags.append("security-themed words in domain: " + ", ".join(kws))
    tld = host.rsplit(".", 1)[-1] if "." in host else ""
    if tld in RISKY_TLDS:
        flags.append(f"high-abuse top-level domain (.{tld})")
    return ("suspicious_link" if flags else "unverified_link"), flags


def extract_text_evidence(text: str, trusted_domains: list[str]) -> list[dict]:
    items: list[dict] = []

    # 1. URLs ---------------------------------------------------------------
    for m in URL_FIND_RE.finditer(text):
        if m.start() > 0 and text[m.start() - 1] == "@":
            continue  # domain part of an email address, not a link
        raw = m.group(0).rstrip(".")
        category, flags = analyze_url(raw, trusted_domains)
        weight = None
        expl = None
        if category == "suspicious_link":
            weight = min(2.5, 0.8 + 0.5 * len(flags))
            expl = "URL flags: " + "; ".join(flags) + "."
        elif category == "official_domain_link":
            expl = f"Host '{_host_of(raw)}' matches the trusted-domain list."
        else:
            expl = f"Host '{_host_of(raw)}' is not on the trusted-domain list; no specific phishing flags were found."
        items.append(make_evidence(category, raw, m.start(), m.start() + len(raw), source="message_body",
                                   source_detail="URL found in message text", method="url_parser_v1",
                                   status="machine_checked", explanation=expl, weight=weight,
                                   extra={"url_flags": flags, "url_host": _host_of(raw)}))

    # 2. Credential requests vs. security disclaimers (sentence level) ---------
    for s in SENTENCE_RE.finditer(text):
        sentence = s.group(0)
        cred = CREDENTIAL_RE.search(sentence)
        if not cred:
            continue
        span = sentence.strip()
        start = s.start() + (len(sentence) - len(sentence.lstrip()))
        negated = NEGATION_RE.search(sentence[: cred.start()] or "")
        if negated or re.search(r"\b(never|do not|don't)\b.*\b(share|ask)", sentence, re.I):
            items.append(make_evidence("security_disclaimer", span, start, start + len(span), source="message_body",
                                       source_detail="sentence-level rule", method="regex_rule:security_disclaimer_v1",
                                       status="machine_checked",
                                       explanation=f"A secret ('{cred.group(0)}') is mentioned in a negated / warning context ('{negated.group(0) if negated else 'never'}'). "
                                                   + CATALOG["security_disclaimer"][4]))
        elif REQUEST_VERB_RE.search(sentence):
            verb = REQUEST_VERB_RE.search(sentence).group(0)
            items.append(make_evidence("credential_request", span, start, start + len(span), source="message_body",
                                       source_detail="sentence-level rule", method="regex_rule:credential_request_v1",
                                       status="machine_checked",
                                       explanation=f"Request verb '{verb}' appears with secret '{cred.group(0)}' in the same sentence. "
                                                   + CATALOG["credential_request"][4]))

    # 3. Pattern rules ------------------------------------------------------
    for category, pattern in PATTERN_RULES:
        for m in pattern.finditer(text):
            items.append(make_evidence(category, m.group(0), m.start(), m.end(), source="message_body",
                                       source_detail="pattern match in message text", method=f"regex_rule:{category}_v1",
                                       status="machine_checked"))
    return items


def clean_scan_evidence(text_items: list[dict]) -> list[dict]:
    """If no risk rule fired on the message text, record that as (weak) legitimacy evidence."""
    if any(e["polarity"] == "risk" for e in text_items):
        return []
    return [make_evidence("clean_scan", "no risk pattern matched in message text", None, None, source="message_body",
                          source_detail="all risk rules evaluated on the full text", method="rule_scan_v1",
                          status="machine_checked")]


def extract_metadata_evidence(text: str, metadata: dict, trusted_domains: list[str]) -> list[dict]:
    items: list[dict] = []
    status = (metadata.get("sender_verified") or "unknown").lower()
    sender = (metadata.get("sender") or "").strip()
    if status == "verified":
        items.append(make_evidence("verified_sender", f"sender_verified=verified ({sender or 'sender not named'})", None, None,
                                   source="sender_metadata", source_detail="submitted with the message",
                                   method="metadata_check_v1", status="unverified",
                                   explanation=CATALOG["verified_sender"][4] + " TrustChain did not independently confirm this claim."))
    elif status == "unverified":
        items.append(make_evidence("unverified_sender", f"sender_verified=unverified ({sender or 'sender not named'})", None, None,
                                   source="sender_metadata", source_detail="submitted with the message",
                                   method="metadata_check_v1", status="unverified"))
    if "@" in sender:
        domain = sender.rsplit("@", 1)[-1].lower()
        trusted = [d.lower() for d in trusted_domains]
        if any(domain == d or domain.endswith("." + d) for d in trusted):
            items.append(make_evidence("sender_domain_match", sender, None, None, source="sender_metadata",
                                       source_detail="sender email address", method="domain_check_v1", status="machine_checked"))
        elif ORG_REFERENCE_RE.search(text):
            items.append(make_evidence("sender_domain_mismatch", sender, None, None, source="sender_metadata",
                                       source_detail="sender email address", method="domain_check_v1", status="machine_checked",
                                       explanation=f"Sender domain '{domain}' is not trusted, yet the message refers to a financial institution."))
    return items


def mark_duplicates(items: list[dict]) -> None:
    """Flag exact duplicates (same fingerprint) and near-duplicates (same category,
    character-trigram Jaccard similarity >= 0.8). Duplicates keep their DNA record
    but contribute zero weight, so repeated words cannot inflate the score."""
    def grams(s: str) -> set[str]:
        s = normalize(s)
        return {s[i:i + 3] for i in range(max(1, len(s) - 2))}

    seen: list[dict] = []
    for ev in items:
        for prev in seen:
            if prev["category"] != ev["category"]:
                continue
            if prev["fingerprint"] == ev["fingerprint"]:
                ev["duplicate_of"], ev["duplicate_reason"] = prev["id"], "identical normalised text"
                break
            a, b = grams(prev["text_span"]), grams(ev["text_span"])
            sim = len(a & b) / len(a | b) if (a | b) else 0
            if sim >= 0.8:
                ev["duplicate_of"], ev["duplicate_reason"] = prev["id"], f"near-duplicate (trigram similarity {sim:.2f})"
                break
        if not ev.get("duplicate_of"):
            seen.append(ev)


def assess_missing(text: str, metadata: dict, evidence: list[dict]) -> list[dict]:
    """Checklist of information a careful analyst would want. Returns every
    applicable check with present=True/False; completeness = weighted share present."""
    cats = {e["category"] for e in evidence if e["source"] != "model"}
    has_url = any(e["topic"] == "link" for e in evidence)
    checks = [
        {"key": "sender_identity", "label": "Sender identity", "weight": 0.25,
         "present": bool((metadata.get("sender") or "").strip()),
         "why": "Without knowing who sent the message, impersonation cannot be ruled out."},
        {"key": "sender_verification", "label": "Sender verification status", "weight": 0.25,
         "present": (metadata.get("sender_verified") or "unknown").lower() in {"verified", "unverified"},
         "why": "Whether the sender ID / address was verified is one of the strongest signals available."},
        {"key": "channel", "label": "Delivery channel", "weight": 0.1,
         "present": bool((metadata.get("channel") or "").strip()),
         "why": "The channel (SMS, email, chat) changes which checks are meaningful."},
        {"key": "textual_indicators", "label": "Independent textual indicators", "weight": 0.3,
         "present": bool(cats - {"verified_sender", "unverified_sender", "sender_domain_match", "sender_domain_mismatch"}),
         "why": "No rule-based indicator was found in the text, so only the ML model has an opinion."},
    ]
    if LINK_REFERENCE_RE.search(text):
        checks.append({"key": "link_destination", "label": "Link destination", "weight": 0.2, "present": has_url,
                       "why": "The message refers to a link but no inspectable URL was provided."})
    if ORG_REFERENCE_RE.search(text):
        checks.append({"key": "organisation_claim", "label": "Organisation claim verifiable", "weight": 0.15,
                       "present": bool(cats & {"official_domain_link", "verified_sender", "sender_domain_match",
                                               "suspicious_link", "sender_domain_mismatch", "unverified_sender"}),
                       "why": "The message refers to a financial organisation but nothing ties it to (or away from) that organisation's verified channels."})
    return checks


def hypothetical_evidence(category: str, note: str = "") -> dict:
    """Create an evidence item for the Sensitivity Lab. Clearly labelled as hypothetical."""
    if category not in CATALOG:
        raise ValueError(f"Unknown evidence category: {category}")
    return make_evidence(category, note or f"[hypothetical] {CATALOG[category][0]}", None, None,
                         source="hypothetical", source_detail="added in Decision Sensitivity Lab",
                         method="user_simulation", status="hypothetical",
                         explanation="HYPOTHETICAL evidence added for simulation only. " + CATALOG[category][4])
