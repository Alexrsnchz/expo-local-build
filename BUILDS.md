# Build configuration

Reference for `expo-local-build.config.json`, the file that lives in the root of your Expo project. JSON does not allow comments, so everything about it is documented here.

> This document must always change together with `src/config/schema.ts`. A test checks that every field appears here and that the examples are valid.

## Principles

- **Nothing secret and nothing specific to one machine.** The keystore has [its own file](#signing-production-builds-on-android), which Git ignores, and the paths of the tools are read from [environment variables](#environment-variables). This way the config can be committed and shared.
- **Mistakes are reported.** Unknown or misspelled fields are errors, not ignored.

## Full structure

Every possible field:

```json
{
  "$schema": "./node_modules/@alexrsnchz/expo-local-build/schema.json",
  "platforms": ["android", "ios"],
  "outputDir": "builds",
  "maxProjectPathLength": 80,
  "profiles": {
    "development": { "targets": ["emulator", "device"], "env": {} },
    "preview": {
      "targets": ["emulator", "device"],
      "env": { "EXPO_PUBLIC_API_URL": "https://staging.example.com" }
    },
    "production": {
      "env": { "EXPO_PUBLIC_API_URL": "https://api.example.com" }
    }
  }
}
```

## Fields

### Top level

| Field                  | Type                          | Default      | What it does                                                                                                                                                 |
| ---------------------- | ----------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `$schema`              | string                        | none         | Location of the JSON Schema, which gives autocompletion in the editor. The CLI ignores it.                                                                   |
| `platforms`            | array of `"android"`, `"ios"` | both         | Platforms offered when choosing a build. At least one.                                                                                                       |
| `outputDir`            | string                        | `"builds"`   | Folder for the finished builds, relative to the project root.                                                                                                |
| `maxProjectPathLength` | positive integer              | `80`         | Windows only. Shows a warning when the project path has more characters. It never stops the build. With 80, a project with the usual native libraries works. |
| `profiles`             | object                        | **required** | Builds this project offers. At least one. Profiles left out are not offered.                                                                                 |

### `profiles`

| Field         | Type                            | Default     | What it does                                                                                                                      |
| ------------- | ------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `development` | object with `targets` and `env` | not offered | Development client, to work on the app with a local server.                                                                       |
| `preview`     | object with `targets` and `env` | not offered | Build to try the app before releasing it.                                                                                         |
| `production`  | object with `env`               | not offered | Build for a store, signed with your [keystore](#signing-production-builds-on-android). Write it as `{}` when it has no variables. |

### `targets`

Used by `development` and `preview`. Array of `"emulator"`, `"device"` or both, **required**. The CLI offers only those present.

- `"emulator"`: an Android emulator or an iOS simulator.
- `"device"`: a physical device. On Android, also the emulators that connect by network, such as Genymotion.

For a physical Android device, the CLI asks how to install the build:

- **By USB:** it installs the app with `adb`. In `development`, the app can also use the cable to reach the server, without Wi-Fi: start it with `expo start --localhost` and press `a`.
- **Only create the `.apk`:** for when USB is blocked, or the phone belongs to someone else. Send the file to the phone by any other means and open it there. Android asks to allow installing apps from that source.

On Android every target uses the same `.apk`, so it only decides where it is installed. On iOS they are different builds, so the CLI chooses the simulator or the device before building.

To install by USB, turn on "USB debugging" in its developer options and accept the request on its screen. Xiaomi devices also need "Install via USB", or they reject the build with `INSTALL_FAILED_USER_RESTRICTED`.

### `env`

Environment variables for the builds of that profile, as names with a text value. Optional, for every profile. They reach `app.config.js`, the JavaScript bundled in the app and Gradle.

- **Never write secrets here.** The file is committed, and the value of every `EXPO_PUBLIC_` variable ends up inside the app, where anyone can read it.
- These values win over the ones in your terminal and in the `.env` files.
- In `development`, the JavaScript comes from the development server, so the phone and the computer must be on the same network, or connected by cable. Start the server with the same variables, because this field only reaches the native part.
- `NODE_ENV`, `ANDROID_HOME`, `JAVA_HOME` and the variables of the keystore are rejected: the CLI sets the first one, and the others do not belong in a shared file.

## What each profile builds on Android

| Profile       | Gradle task       | Result | Signed with                                         | `NODE_ENV`    |
| ------------- | ----------------- | ------ | --------------------------------------------------- | ------------- |
| `development` | `assembleDebug`   | `.apk` | debug key of the project                            | `development` |
| `preview`     | `assembleRelease` | `.apk` | whatever the project sets, the debug key by default | `production`  |
| `production`  | `bundleRelease`   | `.aab` | your keystore                                       | `production`  |

Expo uses `NODE_ENV` to choose the `.env` files. `development` needs the `expo-dev-client` package to work as a development client.

The result is copied to `outputDir`, named after the profile, the platform and the local time, for example `builds/preview-android_2026-01-31_09h05m00s.apk`. Production builds also have the version and the build number: `builds/production-android_v1.2.0_build7_2026-01-31_09h05m00s.aab`. Old builds are never deleted. Add the folder to `.gitignore`.

On Windows, a path cannot have more than 260 characters, and the native part of the build would go over that inside the project. So the CLI puts it in a short folder, such as `C:\Users\Ana\.elb-1a2b`, and deletes it when the build ends. If the name of your user has accents or spaces, the folder is in `C:\ProgramData`.

## What each profile builds on iOS

> **Never tested on a real iPhone or iPad**, only on the simulator. The signed `.ipa` has never been created either. [What has been tested](./README.md#what-has-been-tested) explains how.

| Profile       | Configuration | Result | Signed with                                    | `NODE_ENV`    |
| ------------- | ------------- | ------ | ---------------------------------------------- | ------------- |
| `development` | Debug         | `.app` | your Apple account, only for a physical device | `development` |
| `preview`     | Release       | `.app` | your Apple account, only for a physical device | `production`  |
| `production`  | Release       | `.ipa` | your Apple account, for the App Store          | `production`  |

Each build runs `pod install` first.

## The `android` and `ios` folders

- If the folder does not exist, or Git ignores it, it is considered generated: **each build deletes it and creates it again** with `expo prebuild`, so that it matches your app config.
- In any other case it is considered yours and is used as it is. The exception is `pod install`, which updates the dependencies inside `ios`.

`expo prebuild` can also update the scripts in your `package.json`. That is normal, and you can commit the change.

## Version of production builds

The version is kept in `app.json`, where Expo already reads it:

```json
{
  "expo": {
    "version": "1.2.0",
    "android": { "versionCode": 7 }
  }
}
```

- **`version`** is what the users see. The CLI asks before each production build whether to keep it or to raise it.
- **`versionCode`** is a counter for the store, which rejects a repeated one. The CLI adds 1 in each production build. On iOS it is `ios.buildNumber`, written as a text.

When the build finishes, commit the change in `app.json`. If it fails, the previous version is put back. The other profiles never change it: their builds carry the version that `app.json` has at that moment, or the one of the native folder when [that folder is yours](#the-android-and-ios-folders).

**If your app is already published, write the last number used before your first build here.** It is in Play Console. EAS usually keeps it on its servers and not in `app.json`, and without it the CLI starts at 1.

If the app has `android.version` or `ios.version`, which Expo prefers for that platform, the CLI uses that field instead of `version`.

The version reaches the build even when the `android` folder is yours. When the `ios` folder is yours, its `Info.plist` must use `$(MARKETING_VERSION)` and `$(CURRENT_PROJECT_VERSION)`. The CLI checks it, and stops when the app has another version. If you use `app.config.js`, keep `app.json` next to it with these fields. Expo passes its content to your function as `config`, so return it without setting another version:

```js
module.exports = ({ config }) => ({ ...config, name: 'My app' });
```

## Signing production builds on Android

A keystore is a file with the key that proves that the updates of your app come from you. Every version has to be signed with the same one.

If your app is already published, use the keystore it was signed with. If EAS created it, download it with `eas credentials`. Otherwise, create one with the JDK, which asks for a password and your details:

```sh
keytool -genkeypair -storetype PKCS12 -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

Keep a copy outside your computer, keep its password in a password manager, and **never commit it**.

Then create a file called `.env.keystore.local` in the root of the project:

```ini
ANDROID_KEYSTORE_PATH=upload.jks
ANDROID_KEYSTORE_PASSWORD='your password'
ANDROID_KEY_ALIAS=upload
```

Keep the single quotes around the password: without them, everything after a `#` is lost. Do not use double quotes for a Windows path, because they change `\n` into a line break.

Git must ignore this file, and the build stops when it does not. The `.gitignore` of new Expo projects already covers it with `.env*.local`, and the keystore with `*.jks`.

The same data can also come from environment variables, for example to avoid having the password in a file. When something is in both places, the file wins. The CLI opens the keystore before building, to find mistakes early.

## Signing on iOS

The CLI does not handle any credentials: Xcode creates the certificates and profiles with your Apple account. Add the account in Xcode > Settings > Accounts, and write your team in `app.json`:

```json
{
  "expo": {
    "ios": { "bundleIdentifier": "com.example.app", "appleTeamId": "ABCDE12345" }
  }
}
```

When the `ios` folder is yours, choose the team in Xcode instead. To publish, upload the `.ipa` with Transporter, a free app from Apple.

## Environment variables

The ones for the keystore can be in `.env.keystore.local` instead.

| Variable                    | Needed for | What it is                                                            |
| --------------------------- | ---------- | --------------------------------------------------------------------- |
| `ANDROID_HOME`              | Android    | Folder of the Android SDK.                                            |
| `JAVA_HOME`                 | optional   | Folder of the JDK. Without it, the one in the `PATH` is used.         |
| `ANDROID_KEYSTORE_PATH`     | production | Keystore file. A relative path starts at the project root.            |
| `ANDROID_KEYSTORE_PASSWORD` | production | Password of the keystore.                                             |
| `ANDROID_KEY_ALIAS`         | production | Name of the key inside the keystore (`upload` in the command above).  |
| `ANDROID_KEY_PASSWORD`      | optional   | Password of the key, only if it differs from the one of the keystore. |

## Examples

Only Android, to try the app on your own phone:

```json
{
  "platforms": ["android"],
  "profiles": {
    "preview": { "targets": ["device"] }
  }
}
```

Work on an emulator and publish, with the builds in another folder:

```json
{
  "platforms": ["android"],
  "outputDir": "dist/android",
  "profiles": {
    "development": { "targets": ["emulator"] },
    "production": {}
  }
}
```
