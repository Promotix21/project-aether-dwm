---
name: mobile-security
description: Secure Android and cross-platform mobile apps: no embedded secrets, cleartext traffic disabled, safe local storage, hardened WebViews and exported components. Use when editing mobile app code, manifests, network config or Gradle files.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-02, SC-04, SC-06, SC-21"
  activation-keywords: "android, kotlin, apk, aab, androidmanifest, webview, keystore, sharedpreferences, network security config, cleartext, deep link, intent filter, react native, expo, mobile app"
  activation-paths: "**/AndroidManifest.xml, **/*.kt, **/*.java, **/build.gradle*, **/res/xml/network_security_config.xml, **/android/**, **/app.json, **/app.config.*, **/proguard*"
  activation-dependencies: "androidx.security:security-crypto, okhttp, retrofit, androidx.biometric, androidx.room, react-native, expo, expo-secure-store, react-native-keychain, net.zetetic:android-database-sqlcipher"
  permissions: "read"
---

# Mobile Security

Mobile apps ship to devices the developer does not control, so anything inside the package can be extracted and anything on the device can be read by other apps on a rooted or compromised phone. This skill focuses on Android/Kotlin with notes for React Native and Expo: keep secrets on the server, force encrypted transport, store data safely, constrain components and WebViews, and keep dependencies patched.

## When this skill activates

Activate when a task edits Android or React Native/Expo code, `AndroidManifest.xml`, network security configuration, Gradle dependencies, ProGuard/R8 rules, WebViews, deep links, local storage, biometric flows, push or in-app purchase code, or when reviewing an APK/AAB.

## Instructions

1. Treat the app package as public. Never embed server secrets, private keys, admin tokens or database credentials in code, `strings.xml`, `BuildConfig`, `local.properties` committed to git, or JS bundles. Use a backend proxy and short-lived, user-scoped tokens. Controls: SC-02.
2. Disable cleartext traffic: `android:usesCleartextTraffic="false"` and a `network_security_config.xml` that permits only HTTPS and trusts system CAs. Do not override `TrustManager` or `HostnameVerifier`; consider certificate pinning with a backup pin and a rotation plan. Controls: SC-04.
3. Store tokens and sensitive data in the Android Keystore-backed `EncryptedSharedPreferences`/`EncryptedFile` (or Expo SecureStore, react-native-keychain), not plain `SharedPreferences`, external storage or logs. Set `android:allowBackup="false"` or exclude sensitive files via backup rules.
4. Validate untrusted input at every entry: deep links, intent extras, content provider URIs, push payloads, QR contents. Check scheme, host and parameters against allowlists; prefer verified App Links. Controls: SC-06.
5. Minimize exported components: set `android:exported="false"` unless required; protect exported ones with permissions; use explicit intents and `PendingIntent.FLAG_IMMUTABLE`.
6. WebViews: disable JavaScript unless needed, disable file and content access, never enable `setAllowUniversalAccessFromFileURLs`, restrict navigation to allowlisted HTTPS origins, and avoid `addJavascriptInterface` with untrusted content.
7. Authenticate on the server for every API call; client checks (root detection, license checks, purchase state) are advisory only. Verify Play Billing purchases server-side (see payment-security).
8. Build hardening: enable R8 minification for release, remove debug flags (`android:debuggable`), strip logging of sensitive data, and sign release builds with a protected key kept out of the repo.
9. Dependencies: keep AndroidX, OkHttp and SDKs patched, remove unused SDKs and permissions, and review third-party analytics SDK data collection. Controls: SC-21.
10. Request the minimum runtime permissions and explain them; avoid broad storage and background location unless justified.

Technology notes:

- Android/Kotlin: `androidx.security:security-crypto`, `BiometricPrompt` with a `CryptoObject` for sensitive keys, Room with SQLCipher for sensitive local DBs.
- React Native/Expo: do not put secrets in `app.json` extra or `EXPO_PUBLIC_*`; use SecureStore; review OTA update trust settings.
- MCP/remote control apps: pair via short-lived, scoped tokens and authenticate every remote call.

## Verification

1. `semgrep --config auto --json --output semgrep-mobile.json .` and review Android rules.
2. Secret scan sources and artifacts: `gitleaks detect --no-git -v --redact`; unpack a release APK (`apktool d app-release.apk -o out/` or `unzip -q`) and run `gitleaks detect --no-git --source out -v --redact` and `grep -rE "AKIA|sk_live|BEGIN (RSA )?PRIVATE KEY" out/`.
3. Manifest review: `aapt2 dump badging app-release.apk` or inspect `AndroidManifest.xml`; list exported components, `usesCleartextTraffic`, `allowBackup`, `debuggable` and permissions.
4. Confirm `network_security_config.xml` has no `cleartextTrafficPermitted="true"` outside local debug configs.
5. `./gradlew dependencyCheckAnalyze` if the OWASP plugin is configured, else `osv-scanner --format json -r .` against Gradle lockfiles; `npm audit --json` for React Native.
6. Instrumented tests for deep links with malformed and hostile URIs; assert no crash and no unintended navigation.
7. Emulator-only checks of traffic with a proxy are allowed only against environments you own; record anything not run as unverified.

## Acceptance criteria

- [ ] No server secret or private key is present in source or the built package.
- [ ] Cleartext traffic is disabled and certificate validation is not weakened.
- [ ] Tokens and sensitive data use Keystore-backed storage; backups are restricted.
- [ ] Exported components, deep links and WebViews are locked down and validated.
- [ ] Release builds are not debuggable and do not log sensitive data.
- [ ] Dependency scan results are recorded and critical issues remediated.

## Evidence to record

- Manifest and network-security-config excerpts (exported components, cleartext flags).
- Redacted secret scan output over source and unpacked artifact.
- Dependency scan output with revision.
- Deep-link and WebView test results.
- Controls addressed: SC-02, SC-04, SC-06, SC-21.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets; redact keys and tokens extracted from packages.
- Never run active scanning, traffic interception or dynamic testing against backends or devices that are not explicitly authorized.
- Never ship a debug or test signing key, or commit keystore files and passwords.
- Never disable TLS validation or accept all certificates, even temporarily.
- Never rely on client-side root detection or obfuscation as a security control.

## References

- OWASP MASVS (STORAGE, CRYPTO, AUTH, NETWORK, PLATFORM, CODE, RESILIENCE) and OWASP MASTG
- OWASP Mobile Top 10; OWASP ASVS V9 for server communication
- CWE-312, CWE-319, CWE-798, CWE-926, CWE-939
- NIST SP 800-163 (vetting mobile apps, guidance only)

These references guide engineering practice; following them does not constitute compliance or certification.
