# OpsDeck Mobile

Expo React Native app for employee self-service and role-permitted leave approvals.

## Local development

1. Install the monorepo dependencies from the repository root with `npm install`.
2. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the reachable API root, including `/api/v1`.
   A phone cannot reach a computer's `localhost`; use a public HTTPS API or the computer's LAN IP for local testing.
3. Start the app from the repository root with `npm run start --workspace=apps/mobile`.
4. Open the development server QR code in Expo Go, or build a development client with EAS.

Expo Go only runs projects that match its SDK version. For this SDK 56 Android app, install the [official Expo Go SDK 56 Android APK](https://expo.dev/go?sdkVersion=56&platform=android&device=true). After installing, restart Metro with `npx expo start --clear`; the newest Play Store Expo Go may target a newer SDK.

The app requires the API's mobile auth response update (`X-OpsDeck-Client: mobile`) to return rotating refresh tokens. Deploy the API changes before using the app. Mobile access and refresh tokens are stored with Expo SecureStore.

## Features

- Secure sign-in, authenticator-based mandatory 2FA setup/verification, and recovery codes.
- Fresh ESS dashboard, attendance punches, leave balances and requests, published payslips, in-app notifications, and permission-scoped leave approvals.
- Location permission is requested only when the user submits an attendance punch. Punches are sent directly to the API; offline punches are not queued.
- In-app notifications are included; push-notification delivery is not configured.

## Checks and builds

- `npm run typecheck --workspace=apps/mobile`
- `npm run build --workspace=apps/mobile` (Android JS bundle)
- `npm run build:ios --workspace=apps/mobile` (iOS JS bundle)
- Install EAS CLI and authenticate an Expo account before `npm run eas:preview --workspace=apps/mobile` or production builds.

Set `EXPO_PUBLIC_API_URL` in the EAS `preview` and `production` environments before building. The API host in the landing-page plan (`api.opsdeck.pk`) did not resolve during setup, so it is intentionally not embedded as a default. Confirm the final API host is publicly reachable over HTTPS.

The Android and iOS identifiers are retained from the existing skeleton (`com.nexustech.hrplatform`). Confirm whether these identifiers are registered and final before the first store build; changing them after release prevents app upgrades. Store accounts, signing credentials, privacy policy metadata, screenshots, and real-device validation are still required before submission.
