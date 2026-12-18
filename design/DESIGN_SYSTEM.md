# Visual system

The visual emphasis moves from the question to the evidence. Use the violet accent to indicate user actions and cyan to identify references. A thin vertical rule and a release label keep copied proof recognisable. Use neutral backgrounds for extended reading.

## Colour tokens

| Semantic name | Dark | Light | Use |
| --- | --- | --- | --- |
| canvas | #09090B | #F8F9FB | Page |
| surface | #17171D | #FFFFFF | Sheet, selected passage |
| ink | #FAFAFA | #101119 | Body and titles |
| secondary | #B9BAC8 | #505669 | Metadata |
| line | #343441 | #D6D9E3 | Decorative separator only |
| action | #B6A3FF | #5633C7 | Text action and focus outline |
| actionFill | #5633C7 | #5633C7 | White button text |
| source | #70E4F3 | #006878 | Evidence marker |
| supported | #68E1B4 | #006844 | Supported, plus label |
| review | #FFCA70 | #884300 | Needs attention, plus label |

Check every actual combination. Aim for 4.5 to 1 for body text and 3 to 1 for UI boundaries or larger text. Separators cannot be the only indicator of an input. Use text, icon and colour together. Respect system theme and offer an explicit override.

## Typography and geometry

Use system sans and system mono by default. If profiling permits, ship a subset of Geist Sans and Geist Mono after checking notices. Reserve editorial type for the website. Use 30/36 for the initial question, 22/28 section title, 17/26 reading, 15/22 code and 13/18 metadata. Units are CSS pixels at default text size. Scale with rem, avoid fixed text heights and test 200% zoom.

Use a 4-unit rhythm, 20-unit page gutters at 390 wide and 16 at 320. Interactive areas are at least 48 by 48. Corners are 12 for controls and 20 for sheets. Reserve shadows for a raised sheet. Keep code scrollable within its boundary with wrap and copy options. No full-width horizontal page scroll.

## Distinctive detail

Give a saved pair two clearly labelled version tabs joined by a hairline. The selected source has a cyan margin marker matching the numbered answer reference. The same marker appears on a saved excerpt, even offline. Clicking a reference scrolls once and leaves the highlight in place until focus moves.

## Design references

Use [Konsta](https://konstaui.com/react) for mobile control patterns, [React Aria](https://react-aria.adobe.com/SearchField) for accessible search behaviour, [shadcn](https://ui.shadcn.com/docs/installation/vite) for selected source components and [Lucide](https://lucide.dev/guide/react) for imported icons. Avoid stacking overlapping dialog or focus libraries. Study [Mobbin](https://mobbin.com/explore/mobile/screens/search) for flows.

Try [PatternCraft](https://patterncraft.fun/) for a faint grid and [Neat](https://neat.rebase.pro/) or [ShaderGradient](https://www.shadergradient.co/) as inspiration for one static CSS wash. Keep [ThreeUI](https://threeui.com/), [Tailark](https://tailark.com/) and elaborate [Skiper](https://skiper-ui.com/) or [Kokonut](https://kokonutui.com/) effects on the promotional site. Use [Craftwork](https://craftwork.design/) only with a recorded asset licence. Review dependencies and rights before importing any code or art.
