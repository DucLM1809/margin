# A rotated refresh token is taken back for one minute before it revokes the Device

The Sync spec (#85) says presenting a refresh token that was already rotated revokes that Device. We do that, except within one minute of the rotation, when the API takes the old token back, ends the tokens issued since, and issues a new one. A Device refreshes every time the library opens; reloading the page while that refresh is in flight can drop its answer, so the browser keeps the old cookie and presents it on the next open. Without the grace, an ordinary quick reload signed the Device out for good (the Playwright suite hit this). Browser tabs of one origin share the cookie, so the Library also makes their refreshes take turns (Web Locks).

## Consequences

- Someone who copied a refresh token and replays it within a minute of its rotation gets a session, and the real Device's newer token stops working; the next refresh from the real Device, more than a minute later with a token that no longer works, revokes the Device. After a minute, reuse revokes the Device as the spec asks.
- The cookie is httpOnly, Secure, SameSite=Strict and scoped to the auth path, so copying it needs the Device itself or its traffic; the window is the accepted trade for not signing readers out on reload.
- Refresh tokens last 90 days unused; each refresh starts the 90 days again.
