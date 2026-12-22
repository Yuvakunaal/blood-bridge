# Design rules for Blood Bridge

## Purpose
Blood Bridge is an internal tool that hospital and blood bank staff use during long shifts. It must feel calm, practical and trustworthy, like real software that people have used for years, not like an AI-generated website or a startup landing page.

The goal is that a coordinator understands the result and the next step at a glance. That clarity must come from craft and detail, not from visual effects.

## Never do
- Gradients, glassmorphism, glow or neon effects
- Glowing circles, blobs, light beams or blurred shapes in the background
- Emoji, stock illustrations or 3D icons
- Hero sections, marketing slogans or "future of" style copy
- A grid of identical big cards in place of real data
- Decorative, bouncing, floating, pulsing or looping animations
- Animated or typing text effects
- Heavy visual effects from React Bits; at most one or two small touches, or none

## Always do
- Put information first: dense, readable screens where staff can scan everything at a glance
- Prefer tables and lists over cards for data
- Keep one clear main action per screen
- Use colour only to show meaning (urgent, available, low, none), never as decoration
- Show status with small, clear badges
- Use a monospaced font for numbers, blood groups, unit counts, IDs and times so they line up. Its capital O is Geist's round one (`Round O` in packages/ui), so blood group O never looks like 0
- Keep headings modest; no oversized titles
- Use dialogs for confirmations, never full-page takeovers
- Keep spacing consistent and tight

## Icons
- Use icons throughout, from one consistent icon set (Lucide), same size and stroke everywhere
- Every navigation item, button with an action, status badge, table column header where it helps, empty state and alert gets a fitting icon
- Icons support text, they never replace it; every icon has a label or tooltip
- No emoji in place of icons

## What makes it clear
- A live request timeline: each step (request created, banks asked, offers received, hold placed, bank approved) appears in real time with icons and timestamps
- The agent's work made visible: a clear activity panel showing which bank it asked, what came back and why an offer ranks first
- A compatibility view that shows which blood groups can be given to the patient, so the coordinator sees the rule that decided
- Real-time updates: stock and hold status change on screen without a refresh, with a subtle highlight on what changed
- Charts that earn their place: stock levels by blood group per bank, units near expiry
- Polished states for everything: loading skeletons, empty states with a helpful next step, clear error states, success confirmations with toasts
- Keyboard shortcuts and a quick command menu for power users
- A guided demo mode that walks a first-time visitor through the full flow in under two minutes
- Small details done right: aligned numbers, relative times, hover states, tooltips, focus rings, smooth dialog open and close

## Screens
- Every page has a top bar with the site name, who runs the site and the sample-data notice. Each site has one role (the hospital desk is the coordinator's, a bank's site is its staff page).
- Hospital desk: request form, results table and request history
- Blood bank: stock table, incoming requests, and holds waiting for staff approval
- Every result shows blood bank, blood group, units, expiry, travel time and when it was last updated

## Data
- Use clearly fictional Indian hospital and blood bank names
- Make details look real: unit IDs, "updated 4 min ago" style times, expiry dates
- Show a visible "Sample data. Not for clinical use." notice on every page

## Motion
- Only short, subtle transitions when rows update, a dialog opens or a status changes
- Nothing should move unless something actually changed

## Copy
- Short, plain staff language, for example "Reserve 2 units" or "Awaiting bank approval"
- No marketing lines
- Every error says what happened and what to do next

## Quality
- No layout shifts, overlapping elements, cut-off text, broken alignment or console errors
- Test every screen at laptop, tablet and phone widths before calling it done
- Keyboard friendly with visible focus
- Good contrast and readable text
- Laptop first, still usable on tablet and phone
- Before calling a screen done, remove anything that exists only to look impressive
