# Asset licence: POLYGON – Samurai Empire (task T2)

Checked 2026-11-30. **This is not legal advice.** It is a reading of the
published terms by someone who is not a lawyer.

## Decision (Erik, 2026-11-30)

We use the Synty assets on the web. Encryption may come later, if things allow.
The verdicts below are unchanged: §4c's extraction rule is still unclear.

Later decision (Erik, 2026-12-01): the game's converted copy is committed in
`synty/` for now ("It's okay for now. I'm not gonna release this anytime
soon.", then "Commit it", after being told verdict 3). It has not been pushed
to the public repo, and must not be (verdict 3).

Later decision (Erik, 2026-12-02): the rebuild is pushed to a private repo of its
own, `arv/serf-sengoku`. Never push this branch, or any branch made from it, to
the public `arv/serf`.

Later decision (Erik, 2026-12-02: "Make the prod build include the synty art"):
`pnpm build` puts the finished art into `dist/art`, as compressed files of
packed numbers with no models or textures to open, but not encrypted. **Putting that
build on the public web is still undecided:** verdict 2 and the question to Fab
come first. There is no build without the art.

Later decision (Erik, 2026-12-04: "Work on deploying this to railway", then
"Yes, new environment" after being told the address is public and that Fab has
not been asked): the build with the art is on Railway at an unlisted
`railway.app` address, with no password. Verdict 2 is still unclear and Fab
has still not been asked.

Later decision (Erik, 2026-12-04: "commit the art to the repo"): the finished
art a build carries is committed too, in `synty/built` (about 28 MB, replaced
whenever the art's sources change), so that a builder with no Chrome can build
a checkout. Like `synty/`, it is in the private repo only (verdict 3).

The interface wears three cuts of the pack's textures (Erik, 2026-12-05: "Maybe
use some of the resources from synty polygon?"; `docs/rebuild/hud.md` lists
them). They go the way the rest does: `synty/ui/ui.bin`, committed in the
private repo only, served by the dev server to this machine only, and copied
into a build's `dist/art` as one file of packed pixels. Two of them, the
seats' crests and a door's painting, are whole textures at a lower size, and
packing is not protection: whoever has the file has those pixels. That is no
different in kind from the atlas a build already carries, and it stands under
the same undecided verdict 2.

Later decision (Erik, 2026-12-08: "create a privage art repo
arv/fire-and-rice-art", then "do 2"): the game's repo, renamed
`arv/fire-and-rice`, was made public for its CI, with `synty/` still in its
tree and history: what verdict 3 does not allow. The art now lives in the
private `arv/fire-and-rice-art`, and the game's repo ignores `synty/`;
`synty.lock.json` names the commit a checkout is built with, and CI and
Railway fetch it with a token (`tools/art/fetchArt.mjs`). That took `synty/`
out of the tree and left it in the history, in every commit from 2026-12-01
on.

Later the same day (Erik: "rename and changing to private first"): this
repository is a new one. The one that held the art was renamed
`arv/fire-and-rice-private` and made private again; it keeps the whole history
and the pull requests up to #43. `main` was pushed here with `synty/` taken out
of every commit, so **no commit of this repository holds the art**: nothing
that was under `synty/` is in its history, and its last tree is the old one's.
The art was public for as long as that repository was, which had no forks
when it was made private. Commit hashes differ from the private repository's, and a "(#N)" in a
title up to #43 names a pull request there.

Where a decision above says "the private repo", it means this game's repository
as it was then, which is now `arv/fire-and-rice-private`.

## Verdicts

| # | Question | Verdict |
|---|---|---|
| 1 | Use outside Unreal, in a three.js game | **Allowed** |
| 2 | Serve GLB models and textures to browsers | **Unclear**: shipping them inside a game is allowed, but the extraction rule is not defined for the web |
| 3 | Commit converted files to the public repo | **Not allowed** |
| 4 | Does Fab vs Synty's store matter? | **Yes**, the terms differ, but not for answers 1 and 3 |

## Sources

Official:

- [Fab EULA](https://www.fab.com/eula): a non-binding summary, then the binding
  agreement ("Last updated: October 1st, 2024"). The full text only showed in a
  real browser, not to a plain fetch. Section numbers below are from it.
- [The Fab listing](https://www.fab.com/listings/2dfd6bd9-9ddd-42cd-af0c-5ee8d74101bc):
  seller Synty Studios, "License terms: Standard License", "Allows usage with
  AI: No". The only included format is Unreal Engine. It showed **no UE-Only or
  legacy-licence flag**; its target platforms include HTML5.
- [Synty One-Time Purchase Licence](https://syntystore.com/pages/one-time-purchase-licence)
  ("As at 9 July 2026") and [Synty FAQ](https://syntystore.com/community/faq).
- [Epic's help page on Fab licences](https://dev.epicgames.com/documentation/en-us/fab/licenses-and-pricing-in-fab):
  says a legacy licence, if it applies, is noted in the listing's details.

No third-party summary or forum post is relied on.

## 1. Use outside Unreal: allowed

- §3a grants a licence to "privately use, reproduce, display, perform, and
  modify the Content".
- Summary (not binding): "Use the assets with any compatible tools (usage is
  not limited to Unreal Engine)". The agreement itself has no engine limit.
- §4c allows distributing "software applications (such as video games) that
  include Content to the general public".

Converting FBX to GLB reads as modification. §6b(i) does forbid trying to
"reverse engineer, decompile, translate, disassemble, or derive source code or
data from the Content". We read that as aimed at reverse engineering, not at
format conversion of source assets, which the summary allows ("Modify and
adjust the assets in order to incorporate them into your Projects"). Using the
Unreal editor to export is not mentioned either way.

## 2. Serving to browsers: unclear

§4c, the key clause: you may distribute a Project that includes Content, but
"you may only authorize end users to make use of Content solely as incorporated
in the Project in object code and **you must restrict end users from extracting
or otherwise using Content outside of the Project**."

Related:

- "Distribute" (§4a) includes making a Project's "functionality available on a
  network", so a web game counts.
- §6b(ii): no transfer on a "stand-alone basis"; the Content must be "merely a
  component of the Project".
- §6b(iii): no letting third parties put Content in their own work, e.g. in
  "level-editing tools ... that allow works to be exported". **This touches the
  map editor we are keeping:** it may place the models, but must never export
  models or textures. Map files that only name object types should be fine.

The agreement names no technical measure and does not say whether "restrict"
means terms of use, technical barriers or both. It also does not say what
"object code" means for a model or texture. A browser game cannot make
extraction impossible. The requirement is real, so do not serve loose, plain
`.glb` and `.png` files and hope.

Our suggested minimum (our judgement, **not** something the licence lists):

1. Terms of use in the game: no extracting or reusing the art. Credit Synty
   and say the art is not covered by the repo's licence.
2. Pack only the models the game uses into our own bundle format, scrambled or
   encrypted, with original file names and unused data stripped.
3. No directory listing, public asset index or per-model download links; no
   model viewer or export feature.

**Send to Fab support, copying Synty** (Synty is the licensor, §1d):

> I bought POLYGON - Samurai Empire on Fab under the Standard License. I want
> to use it in a free-to-play-in-browser three.js game, converted to glTF and
> downloaded by the player's browser from my server. Does this comply with
> section 4(c) of the Fab EULA? What must I do to "restrict end users from
> extracting" the Content: are terms of use enough, or is packing or
> encrypting the files required? Is that acceptable given that no browser game
> can fully prevent extraction? My game also has a map editor in which players
> place these models but cannot export them: is that allowed under 6(b)(iii)?

(Change "free-to-play" if the game will be paid.)

## 3. Public GitHub repository: not allowed

§5a: "you may not Distribute Content on a standalone basis to third parties
except to your collaborators". Its example is sharing "in a **private** online
repository while you work on a Project together". A public repo hands the files
to everyone. Collaborators may not pass them on and must delete them when done.

Keep all of this out of the public repo, including its history, branches, pull
requests, Git LFS, release downloads, CI artifacts and public container images:

- the Unreal project and `.uasset` files;
- exported FBX, converted GLB, textures and the palette texture;
- packed or encrypted bundles made from them (still the Content);
- any key or script output that contains mesh or texture data;
- to be safe, the converter's `manifest.json`, which is data derived from the
  pack (§6b(i)).

Our own conversion script and loader code can be public. So can screenshots and
video of the game (§4 lets you distribute rendered images and video).

Practical: add the asset directories to `.gitignore` **before** the first
export, keep the files in private storage (or a private repo limited to
collaborators), and have the deploy fetch them. Keep GPL code away from the
assets (§6a); the repo's Apache-2.0 is not one of the examples it bans. Say in
`NOTICE` that the game art is not Apache-licensed.

**AI note:** the listing says "Allows usage with AI: No". §6b(vii) and §16l bar
using such content in datasets for, in developing, or as training input to
generative AI. Do not feed the pack to AI art or model tools. Whether showing a
file or render to a coding assistant counts is not addressed; if that is
planned, add it to the question above.

## 4. Fab vs Synty's store: yes, they differ

The purchase was on Fab. The Fab EULA is an agreement with the Content Licensor,
Synty, entered at each purchase (§1d), and §16e calls it the entire agreement on
its subject. §7b keeps other agreements you separately have in force. The
handoff's "Fab's Standard License applies (not Synty's own store licence)" fits
this. One loose end: Synty's licence defines "Store" to include "Unreal
Marketplace, or any other store where we offer Assets". It does not name Fab,
and the Synty FAQ points to the Fab EULA among the store licences.

| Topic | Fab EULA | Synty store licence |
|---|---|---|
| Engine | Not limited (summary) | "not limited by game engine, OS, platform or device" |
| Extraction by players | Must restrict it (§4c) | No such clause found |
| Source files | Collaborators only (§5a) | "must not share the source files ... outside your team" |
| Team size | No seat limit for art (seats apply to plugins, §2e) | Five seats per purchase |
| Editors / user creation | §6b(iii) | Bans "Metaverse-related and/or Game Creation Software and products" |
| Generative AI | Barred for NoAI content | Barred |

Buying again from Synty would not permit a public repo. It would drop Fab's
explicit extraction wording, but adds seat and game-creation limits. The FAQ
also says Synty cannot supply files for purchases made at another store, so a
Fab purchase gets no FBX from Synty.

**Send to Synty** only to close the loose end:

> I bought POLYGON - Samurai Empire on Fab, not on your store. Is my use
> governed only by the Fab EULA, or does your One-Time Purchase Licence also
> apply? May I use it in a browser game that downloads converted models to the
> player's machine, and what protection do you expect?

## Not verified

- Erik's own receipt and library entry: the licence tier bought and the licence
  shown there. Check it says Standard License. The Personal tier is limited to
  buyers under USD 100,000 revenue in 12 months (§2a); both tiers give the same
  rights.
- That the terms accepted at purchase match the version read today (§7a keeps
  the version in force at acquisition).
- Epic's legacy marketplace licence
  ([link to read](https://www.unrealengine.com/en-US/eula/content)): it refused
  automated fetching. The listing shows Standard License, so it should not
  apply.
- Fab's Terms of Service and Epic's, which §1a also applies, were
  not read.
- No one at Fab or Synty was asked.
