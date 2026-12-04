# Phones use the web app (PWA); the Expo app moves to v1.1

The SRS plans a React Native + Expo app for phones, rendering the reader in `react-native-webview` with `expo-sqlite` storage. For v1 we instead bring the phone artboards (bottom tab bar, phone sheets and states) into the web app below 768 px, and phones install it as a PWA. #14 already showed the PWA installing and reading offline on a real phone, and the Library runs on Dexie and OPFS, so an Expo app would need a second storage layer and a second test stack (Maestro) before it gave phone users anything the PWA doesn't. This also answers SRS Q3.

## Consequences

- One codebase and one test stack (Vitest browser mode, Playwright) serve phones and desktops. Playwright's phone viewports stand in for phones in CI.
- What a native app would add stays unavailable in v1: opening .epub files from other iOS apps, folder import on iPhone, and background audio for Focus sounds when the screen is off. Any of these becoming a must-have is the trigger to revisit.
- Safari's storage rules apply on iPhone: the app keeps calling `navigator.storage.persist()`, and an installed PWA is what protects Books from eviction.
- If the Expo app comes back in v1.1, the plan in the SRS still holds: the reader in a webview running `@margin/epub`, and a storage adapter behind the Library facade.
