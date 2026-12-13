# The settings' art

What the settings dialog (SettingsDialog.tsx, settingsDialog.css) is
painted with.

| File | Shows |
| --- | --- |
| heading.webp | The pine, the red sun and Fuji in mist beside the title |
| float.webp | Clouds: the Floating look |
| print.webp | A hanging scroll of plum blossom: the Woodblock print look |
| frame.svg | The sheet's ink edge, an inner line scooped round a ring at each corner |
| tab.svg | The slate tab over each group: a cartouche with scooped corners |
| button.svg | The same cartouche in vermilion, for Done |

The three pictures are cut from Erik's image-model design of the dialog
(2026-12-13), at its own pixels. The paper under them was divided out, so
that what is left is ink on white, and they are laid on the dialog's washi
with `mix-blend-mode: multiply`, as ink would be.

The three SVGs follow the shapes of that design and are drawn as border
images, so each stretches to its box with its corners kept.
