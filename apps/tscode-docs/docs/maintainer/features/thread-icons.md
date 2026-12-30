---
title: "Thread icons"
description: "Choosing an icon, emoji or picture per thread, and sharing cropped pictures without sending them on every refresh."
---

# Thread icons

A thread can have its own icon even in **No project**. A captain can have a picture that fills its tile. The key is the thread’s environment and ID, so a rename, new group or change of project keeps the same icon. This is a display choice. It does not change a project or give an agent a new command.

## Display and editing

The row, tile and header menus open the same dialog under **Organize**. In **Settings → TS Code → Captains**, the picture and **Change icon…** open it too. The dialog uses the project picker with **Picture** in the third slot. Emoji have a color for the tile. A row still shows the emoji by itself. Reset and Undo are new edits, so both can reach other devices. Undo checks that the entry hasn’t changed since the edit.

Keep the captain’s spoken role, request count, unread dot and working ring independent of its picture. The override takes the project icon’s place, or sits beside the title when that slot is absent. Keep the project name in the hover card. A split and Home keep their other marks. Subscribe to the choice for one thread and preserve unchanged choices across refreshes. Never decode or crop an image on a thread update.

## Pictures and limits

Check the source dimensions before creating the bitmap. Accept up to 100 megapixels and request a bitmap with a longest edge of at most 2,048 px. The browser saves only the cropped pixels. Drag or arrow keys move the image. Zoom keeps the crop within its bounds. WebP starts at 192 px square. Lower quality, then fewer pixels, keep it within 20 KiB. A browser that returns PNG instead can reduce the size too. Only the first frame is used. The original file, location and name stay out of storage.

The shared reader accepts only inline static WebP and PNG with matching bytes, square dimensions up to 192 px and bounded lengths. Color profiles are common even on canvas output. Reject animation and metadata chunks. Only an image element displays those bytes. Never use the value as markup or a remote address.

The whole document fits within 1 MiB. Limit it to 1,000 entries, 32 pictures and 512 KiB of picture bytes before base64. Only discard clears older than 30 days when making room. A full merge leaves both copies intact and asks the user to remove an icon. A deletion event clears the icon. Absence from a snapshot, archiving, filtering and a disconnected host don’t prove deletion.

## Sharing

Like [thread nests](thread-nesting.md), icons have their own versioned document and merge per thread by time, then device. A reset keeps a dated clear to stop an offline Mac from bringing the old picture back. Off keeps local choices. Follow overlays a shared copy without replacing local choices. Edit merges even during a [Spaces conflict](edit-spaces.md). The phone can use the shared parser. Its screens do not show these icons yet.

Check for `Spaces-Thread-Icons: 1` on the authenticated Spaces response, including a missing Spaces document. Until support appears, leave icons local and editable and say so under **Settings → TS Code → Captains**. Keep checking. Edit sends the merged choices automatically after an upgrade. Follow only reads. A missing icon document on a supporting service lets Edit create it with a precondition. A damaged response must never be treated as empty.

Keep pictures and choices in one atomic document. Four drawn examples came to about 40 KB together. With their picture IDs known, the same choices needed under 1 KB. A GET can name cached IDs in `Spaces-Pictures`. Each known picture travels with empty data. A PUT can likewise refer to the copy at the version it read. Reject an unresolved reference. On a conflict read again, merge again and recompute which pictures to include. Never persist an abbreviated copy.

## Known gaps

Moving a thread to another Mac gives it a new key, so it loses its icon and the old entry stays until cleared.

## What usually conflicts

- Keep the override ahead of both the project favicon and [captain hat](captains-list.md). Leave project-only menus and the footer hat alone.
- Keep both menu builders and runners, the root dialog host and the project picker’s normal monogram option for other callers. Preserve the automation line and its accessible description on regular rows.
- Keep the capability probe, origin and token checks, bounded reader and conditional writes in sync with the service. The icon document stays outside the Spaces snapshot so older clients can read it.
- After an upgrade, try an icon, emoji and picture, Undo, a narrow sidebar, a split, a hidden and an archived thread. Test with an older service, then with two editors and a follower using temporary files.
