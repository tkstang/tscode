---
title: "Phone builds"
description: "Where the TS Code phone app's code and build config live, how it stays apart from the web build, and the shared parts to watch."
---

# Phone builds

TS Code for iOS is T3's `apps/mobile` with the fork's Spaces, Needs you, Blocked and Captains added. This page says
where its parts are and what a change can break. For what it does, read [The phone app](../consumer/phone.md).

## Find the code

The phone app is on its own branch, `tkstang/mobile-local-6683`, which is only on the build machine and not on GitHub.
The Mac side, snapshot service and shared Space definitions live on `main`. The app and phone list stay on the phone branch.

| Path                                                    | Holds                                                                         |
| ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `apps/mobile/fork-config/ts-code/`                      | The app's identity: Expo config, icon, their tests and the build README       |
| `apps/mobile/src/features/mobileSpaces/`                | The Space bar, filters, Space sync form, Captains screen and Blocked checks   |
| `apps/mobile/src/features/voice-mode/`                  | [Live voice](features/mobile-voice.md): panel, settings and the phone's rules |
| `apps/mobile/modules/t3-live-voice/`                    | Its microphone and playback. A change here needs a new native build           |
| `packages/tscode-shared/src/mobileSpaces/`              | The rules and types that the web and phone share                              |
| `apps/web/src/components/sidebar/spaces/spaceEditor.ts` | The Mac side: **Edit** in the Spaces settings sends the shared copy           |
| `fork/mobile-sync/`                                     | The optional snapshot service, with its own README                            |
| [The shared copy](features/mobile-spaces.md)            | Snapshot format, what to preserve and checks                                  |

## Build it

Follow `apps/mobile/fork-config/ts-code/README.md` on the phone branch. It has the environment variables, the
prebuild commands and the checks. Signing and distribution are separate steps that it does not cover.

Its steps for a new nightly are out of date: nothing is replayed any more. Once a nightly is
[merged into `main`](updating-t3.md):

1. From a checkout of `main`, run the review below. It needs the phone branch as it was before the merge.
2. Merge `main` into the phone branch.

```bash
fork/port-review.sh <new-tag> tkstang/mobile-local-6683 apps/mobile packages/client-runtime packages/shared
```

Don't use the build, update or submission profiles in `apps/mobile/eas.json`. They belong to upstream, and the fork's
config stops if it finds an EAS build.

## Keep it apart from the web build

- **The stock app is the default.** `app.config.ts` uses the fork's config only when a TS Code target is set in the
  environment. With none set, it returns upstream's. A generated TS Code Xcode project without its environment fails
  instead of building as T3 Code.
- **It has its own identity.** Name, icon, URL scheme and bundle identifier differ from T3's, and over-the-air
  updates are off. The bundle identifier comes from your environment. Keep it, the signing team and any address out
  of the repository.
- **Phone commits stay separate.** The Mac side and shared rules can go to the web build without the phone app.
  Anything under `apps/mobile` stays in the phone commits, so a conflict there can't hold up a desktop update.

[Installing a build](installing-a-build.md) covers the web client only.

## Take care with the shared parts

- **The sidebar shares its Space definitions.** Both branches use the same `sidebarSpaces.logic.ts` in
  `packages/tscode-shared/src/mobileSpaces`. The phone branch also moves automation, project naming,
  captain and Blocked rules there. When merging, carry any changes to those rules from their web paths
  into their shared copies.
- **`packages/client-runtime/src/state/threadListLayout.ts` is upstream's.** The fork adds an optional `mobileSpaces`
  input there. Without it, the list must behave as upstream's does.
- **The snapshot has two ends.** The Mac publishes it, and the service and the phone both parse it with
  `snapshot.ts`. Change its shape only with all three in mind, because an installed phone app can be older than the
  Mac's build.
- **Branding goes through `apps/mobile/src/lib/mobileBranding.ts`.** Use its `isTsCode` and `mobileAppName` for a new
  screen that names the app. Keep accurate references to T3's servers and services.
- **Phone text is translated.** Unlike the web fork, it uses the mobile catalogs. Keep those changes in their own
  commit.

## Before you rely on a build

Run the checks in the build README and the feature page, including the ones on a simulator. Also run the web checks
when a shared rule changed, since the sidebar uses the same code.
