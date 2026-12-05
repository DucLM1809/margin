# Sign-in link and refresh tokens are stored as SHA-256 hashes, not Argon2

The Sync spec (#85) stores refresh tokens and sign-in link tokens hashed with Argon2. We store their SHA-256 instead. Both are 256 random bits from the server, not something a person chose: a slow, salted hash protects guessable secrets such as passwords, and adds nothing against a secret no one can guess. SHA-256 also lets the API find a token by its hash with one indexed lookup, where Argon2's salt would need each token split into an id to look up and a secret to verify, and a native module in the Vercel Function.

## Consequences

- A stolen database copy gives no usable token: the hashes can't be reversed, and each token is single-use or short-lived anyway.
- If a secret a person chooses ever arrives (a password), it gets a slow hash of its own; this decision covers only server-made random tokens.
- The IP addresses kept for the per-IP rate limit are stored as an HMAC keyed with the API's secret, not a plain hash: there are few enough IPv4 addresses to hash them all.
