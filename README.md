# @alexrsnchz/expo-local-build

Interactive CLI that builds React Native + Expo apps on your own machine, without the EAS queue, an EAS project or an Expo account.

```
? Which profile do you want to build? Preview (try the app before releasing it)
? For which platform? Android
? Where is it going to run? Emulator

Checking the environment...
✔ Node.js
✔ Project dependencies
✔ Java (JDK)
✔ Android SDK
...
Build ready: C:\dev\my-app\builds\preview-android_2026-01-31_09h05m00s.apk
```

> ⚠️ **iOS has never been tested on a real iPhone or iPad**, only on the simulator. [What has been tested](#what-has-been-tested) explains how.

## Quick start

**1. Install it** in your Expo project, with the package manager that the project already uses:

```sh
npm install --save-dev @alexrsnchz/expo-local-build
pnpm add --save-dev @alexrsnchz/expo-local-build
yarn add --dev @alexrsnchz/expo-local-build
bun add --dev @alexrsnchz/expo-local-build
```

**2. Create `expo-local-build.config.json`** in the root of the project:

```json
{
  "$schema": "./node_modules/@alexrsnchz/expo-local-build/schema.json",
  "profiles": {
    "development": { "targets": ["emulator", "device"] },
    "preview": { "targets": ["emulator", "device"] },
    "production": {}
  }
}
```

**3. Add `builds/` to your `.gitignore`.** The finished builds go there.

**4. Run it** from the root of the project. With pnpm, yarn or bun, replace `npx` with `pnpm exec`, `yarn` or `bunx`:

```sh
npx expo-local-build
```

Before each build, it checks that your machine has everything, and explains how to fix what is missing.

## Profiles

| Profile       | What it is for                                        | Android | iOS    | Installed |
| ------------- | ----------------------------------------------------- | ------- | ------ | --------- |
| `development` | Work on the app with a local server. Debug build      | `.apk`  | `.app` | Yes       |
| `preview`     | Try the app as the users will see it. Release build   | `.apk`  | `.app` | Yes       |
| `production`  | Publish it in a store. Signed, and with a new version | `.aab`  | `.ipa` | No        |

The CLI does not upload anything. You publish the `.aab` in Play Console, and the `.ipa` with Transporter.

To try a build on a physical Android device, choose between installing it by USB and only creating the `.apk`, to send it to the phone any other way.

`development` needs the `expo-dev-client` package in your app, and the server running: `npx expo start`. **The phone and the computer must be on the same network**, unless you use the USB cable. The other profiles carry their code inside, so they need neither.

## Where builds can run

| Your system | Android                                                         | iOS                                                        |
| ----------- | --------------------------------------------------------------- | ---------------------------------------------------------- |
| Windows     | Yes                                                             | No                                                         |
| macOS       | Yes, [tested without installing the app](#what-has-been-tested) | Yes, [tested only on the simulator](#what-has-been-tested) |
| Linux       | Yes, [tested only on the emulator](#what-has-been-tested)       | No                                                         |

## What has been tested

Everything below was done with small Expo 58 projects. With the usual native libraries, such as `react-native-reanimated` and `react-native-gesture-handler`, the app has been built for Android on the three systems and opened on an emulator, but not on a physical device yet.

### Android: on real devices

Tested on Windows 11, with the emulator and a physical phone.

| Profile       | What was checked                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------ |
| `development` | Installed on the emulator, by USB and from the `.apk`. Opened, and connected to the server       |
| `preview`     | Installed on the emulator, by USB and from the `.apk`. Opened, with the variables of its profile |
| `production`  | The `.aab` is created, with the right signature and version. **Never uploaded to Google Play**   |

It is also tested automatically on the machines of GitHub, by [this workflow](./.github/workflows/android.yml). It installs the package in a new app with the usual native libraries, answers the questions of the CLI and checks the result. To save time, it only builds for the processor of the emulator.

- **On Linux**, with Ubuntu 24.04: `development` and `preview` are installed and opened on an emulator, and `production` creates the `.aab` with the right signature and version.
- **On a Mac**, with macOS 26: the three profiles are built and the files are checked, but the app is not installed, because GitHub does not allow an emulator there.

### iOS: only on the simulator

This part has not been used on a personal Mac or with a real iPhone. It is tested automatically on a Mac of GitHub, with macOS 26 and Xcode 26.6, by [this workflow](./.github/workflows/ios.yml). It installs the package in a new app, answers the questions of the CLI and checks the result:

| Profile       | What was checked                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `development` | Built, installed and opened on the simulator, and connected to the server                      |
| `preview`     | Built, installed and opened on the simulator, with the variables of its profile                |
| `production`  | Built with the right version, up to the signature. **The final `.ipa` has never been created** |

**What has never been tested on iOS**, because it needs an Apple account:

- signing, installing or opening an app on a real iPhone or iPad;
- creating the signed `.ipa`, and uploading it to the App Store or TestFlight.

That code is written and follows the tools of Apple, but it may fail. If you try it, please [open an issue](https://github.com/Alexrsnchz/expo-local-build/issues) with the result, also when it works.

## Requirements

### Requirements for Android

- Node.js, in a version allowed by `engines` in `package.json`.
- JDK 17.
- The Android SDK, with `ANDROID_HOME` pointing to it. Android Studio includes it, together with `adb` and the emulator.

### Requirements for iOS

- Node.js, as above.
- A Mac with Xcode, opened at least once, and CocoaPods. Each version of Expo asks for a minimum version of Xcode.
- For a physical device or the App Store, an Apple account added in Xcode. The App Store needs a paid one.

## Configuration

[BUILDS.md](./BUILDS.md) is the full reference. It covers:

- every field of the config, and environment variables for each profile;
- how to create a keystore and sign production builds, on Android and on iOS;
- how the version goes up in each production build;
- when the `android` and `ios` folders are generated again.

> **Is your app already in a store?** Before your first production build, write the last build number in `app.json`, and use the same keystore as always. [BUILDS.md](./BUILDS.md#version-of-production-builds) explains both.

## Troubleshooting

**On Windows, the build fails with "Filename longer than 260 characters" or an error of ninja.** Windows limits the length of paths. The CLI already builds the native part in a short folder, but the files of `node_modules` stay in the project:

- Keep the project in a short path, such as `C:\dev\my-app`. Up to 80 characters is a good limit.
- With pnpm, every package has a long folder name by default. Put this in `pnpm-workspace.yaml` and run `pnpm install`:

  ```yaml
  nodeLinker: hoisted
  ```

  Older versions of pnpm read it from `.npmrc`, as `node-linker=hoisted`. pnpm 12 ignores it there.

**The Android build fails with "Metaspace" or "Java heap space".** Gradle ran out of memory, which can happen in projects with many native libraries. Give it more in the `.gradle/gradle.properties` file of your user folder, which wins over the one of the project:

```properties
org.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1024m
```

**The phone rejects the app with `INSTALL_FAILED_USER_RESTRICTED`.** Unlock it and accept the request on its screen. Some devices may also need "Install via USB" in the developer options.

**The app opens on a screen called "Development servers".** It is a `development` build, which gets its code from your computer.

- With the USB cable: run `npx expo start --localhost` and press `a`, or `Shift+A` to choose between several devices.
- Without it: connect the phone to the same network as the computer, run `npx expo start`, and choose the server in the app or scan the QR code of the terminal.

**A `development` build fails with "Failed to connect" and `ECONNREFUSED`.** The phone cannot reach the server at the address of the error. With the cable, use `--localhost` as above, which does not depend on the network. By Wi-Fi, open `http://<that address>/status` in the browser of the phone:

- If it says `packager-status:running`, the network is fine and the phone is blocking the app. Android 17 asks for permission to use the local network. Some brands and VPN apps also restrict each app.
- If it does not load, the phone is on another network, the Wi-Fi isolates its devices, as guest and company ones often do, or the server is stopped.

**No device is found.** Without USB, run the build again and choose to only create the `.apk`. With USB, run `adb devices`. If the phone is not in the list, turn on "USB debugging" in its developer options. If it says `unauthorized`, accept the request on its screen.

**The store rejects the build number.** It has already been used. Write the last one used in `app.json` and build again.

**My changes in the `android` or `ios` folder disappear.** Git ignores that folder, so it is considered generated. Use a config plugin, or stop ignoring it.

## Development

```sh
pnpm install
pnpm build
pnpm check
```

`pnpm build` also generates `schema.json` from the zod schema. `pnpm check` runs the types, the linter, the format and the tests.

To try your changes in an app, run this in the app, and `pnpm dev` here:

```sh
pnpm link C:/path/to/expo-local-build
```

Two workflows install the package in a new app and build its three profiles on the machines of GitHub. They take a while, so they only run by hand, from the Actions tab:

- `Android`: on Linux, where it also opens the app in an emulator, and on a Mac.
- `iOS`: on a Mac, where it also opens the app in the simulator.

### Releasing

1. Run the `Android` and `iOS` workflows if anything about the builds has changed.
2. See what the package will contain: `npm pack --dry-run`.
3. Raise the version: `npm version patch`, `minor` or `major`. It creates a commit and a tag.
4. Push both: `git push --follow-tags`.
5. Publish: `npm publish`. It runs all the checks and builds the package first, and stops if something fails.

## License

[MIT](./LICENSE)
