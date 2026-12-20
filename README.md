# @alexrsnchz/expo-local-build

Interactive CLI that builds React Native + Expo apps on your own machine, without the EAS queue, an EAS project or an Expo account.

> **Work in progress.** Android is tested on Windows and iOS on the simulator, both with an empty Expo 58 project. Physical iPhones and the final `.ipa` for the App Store **have never been tested**, because they need an Apple account. The package is not published on npm.

## What it does

Run `expo-local-build` in the root of your Expo project. It asks for a profile, a platform and a target, checks that your machine has what the build needs, builds the app with Gradle or Xcode, and installs it.

| Profile       | Result                                       | Installed |
| ------------- | -------------------------------------------- | --------- |
| `development` | Development client                           | Yes       |
| `preview`     | Release build, to try the app                | Yes       |
| `production`  | Build for a store, signed with your keystore | No        |

## Where builds can run

| Your system | Android  | iOS |
| ----------- | -------- | --- |
| Windows     | Yes      | No  |
| macOS       | Untested | Yes |
| Linux       | Untested | No  |

## Requirements for Android

- Node.js, in a version allowed by `engines` in `package.json`.
- JDK 17.
- The Android SDK, with `ANDROID_HOME` pointing to it. Android Studio includes it, together with `adb` and the emulator.

## Requirements for iOS

- A Mac with Xcode, opened at least once, and CocoaPods.
- For a physical device or the App Store, an Apple account added in Xcode. The App Store needs a paid one.

The CLI checks all of this before each build and explains how to fix what is missing.

On Windows, keep the project in a short path such as `C:\dev\my-app`: the build fails when a path goes over 260 characters, and it repeats the project path inside its own. Up to 50 characters is a good limit.

## Configuration

Each project has an `expo-local-build.config.json` in its root. [BUILDS.md](./BUILDS.md) explains it, and also how to sign production builds.

## Development

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
```

`pnpm build` also generates `schema.json` from the zod schema.

The `iOS` workflow builds and opens a real app on a Mac of GitHub. It takes a while, so it only runs by hand, from the Actions tab.

## License

[MIT](./LICENSE)
