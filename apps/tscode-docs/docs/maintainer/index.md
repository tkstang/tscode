---
title: "Maintaining TS Code"
description: "How the fork is changed, tested, installed and kept up to date with T3, with a page for every feature."
---

# Maintaining TS Code

For whoever changes this fork, which is mostly coding agents. Start with [how the fork works](how-the-fork-works.md):
it has the rules every change follows. To learn what the app can do, read the [user guides](../consumer/index.md).

T3's own architecture and development guides are in `docs/internals/` and `docs/operations/` at the root of the
repository. They are T3's to keep, and nothing here repeats them.

## Contents

- [How the fork works](how-the-fork-works.md) - Why it is web only, and the rules for changing it.
- [Moving to a newer nightly](updating-t3.md) - Merge T3's changes, and find what broke without a conflict.
- [Installing a build](installing-a-build.md) - Put a build on a Mac, preview one live, or go back.
- [Phone builds](phone-builds.md) - Where the phone app lives, and how it stays apart.
- [Scripts](scripts.md) - What each script in `fork/` does.
- [Features](features/index.md) - A page per feature: reasons, decisions, internals and checks.
