"""Demonstration scenarios. All content is SYNTHETIC: fictional banks, reserved
.example domains and fictional (Ofcom drama-range) phone numbers."""

SCENARIOS = [
    {
        "key": "A",
        "title": "Scenario A - Credential phishing",
        "summary": "Urgent banking message requesting credentials through a look-alike link.",
        "expected": "REJECT with strong independent evidence",
        "text": "URGENT: Your Aurora Bank account has been suspended due to unusual activity. Verify your identity "
                "immediately at http://aurorabank-secure-login.example/verify and confirm your password and OTP "
                "within 2 hours, or your account will be permanently blocked.",
        "metadata": {"sender": "+44 7700 900123", "channel": "sms", "sender_verified": "unverified"},
    },
    {
        "key": "B",
        "title": "Scenario B - Possibly legitimate, insufficient evidence",
        "summary": "A plausible notice with no sender information and almost nothing to verify.",
        "expected": "ESCALATE - insufficient evidence (system abstains)",
        "text": "Hello, this is a reminder that your statement for November is ready. Please review it at your convenience.",
        "metadata": {},
    },
    {
        "key": "C",
        "title": "Scenario C - Contradictory evidence",
        "summary": "Verified sender and official link, but the message asks for an OTP.",
        "expected": "ESCALATE - human review required (high-severity conflicts)",
        "text": "Meridian Bank: To complete your card upgrade, please share the OTP sent to your phone with our "
                "representative. Track your new card at https://meridianbank.example/cards. Never share your PIN with anyone.",
        "metadata": {"sender": "MERIDN-BANK", "channel": "sms", "sender_verified": "verified"},
    },
    {
        "key": "D",
        "title": "Extra - Genuine transaction alert",
        "summary": "A routine debit alert from a verified sender with complete context.",
        "expected": "APPROVE when evidence is adequate",
        "text": "Keystone Credit Union: Rs.1,250.00 debited from a/c XX4821 at CityMart on 05-Dec-26. Not you? "
                "Call the number on the back of your card. We will never ask for your PIN or OTP.",
        "metadata": {"sender": "alerts@keystonecu.example", "channel": "email", "sender_verified": "verified"},
    },
]
