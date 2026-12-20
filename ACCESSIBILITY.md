# Accessibility

Digital Character Sheets aims to be usable with a keyboard, a screen reader and
browser zoom. This page describes what is covered and what is not; it is not a
formal WCAG certification.

## Supported environments

- Current and previous major versions of Chrome, Edge, Firefox and Safari on
  desktop; Chrome on Android and Safari on iOS.
- Desktop, tablet and phone widths. Below 768 px the sheet uses the compact
  layout; the full layout remains available on tablets and desktops.
- JavaScript is required: the app is a client-side Next.js application.
- A self-hosted operator controls TLS, the reverse proxy and hosting. Those
  parts of the experience are outside this statement.

## What is implemented

- Keyboard-reachable controls, visible focus and focus management in dialogs.
- Light, dark and warm themes; UI scale and text scale; the layout is tested at
  80–150% UI scale.
- Semantic landmarks, form labels, a `lang` attribute per locale, and live
  regions for errors.
- An automated axe gate (WCAG 2.0/2.1 A/AA) on the key host screens, the D&D 5e
  sheet, the Russian locale and the dark/warm dashboard. The gate fails on
  `serious` and `critical` findings — see `tests/visual/a11y.spec.ts`. The D&D
  sheet has no unnamed icon buttons in the gated view: its `button-name` budget
  is zero, so any new one fails the gate.

## Known limitations

- This is not a full manual audit. Screen-reader flows (NVDA, JAWS, VoiceOver)
  are not certified for every screen, especially game-specific dialogs.
- The Dark Heresy sheets and plugin dialogs are not part of the host axe gate;
  game plugins are responsible for their own accessibility tests.
- High-contrast OS modes and reduced-motion preferences are not separately
  tested.
- The Excel export and the printed sheet layout have not been audited with
  assistive technology.

## Reporting a barrier

Open an issue with the `accessibility` label and include the screen, browser,
assistive technology and steps to reproduce. If you prefer email, write to
**ruslan@thfree.ru** with `ACCESSIBILITY` in the subject. Please do not include
personal data from a character sheet.
