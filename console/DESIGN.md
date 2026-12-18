# Design System: Werk030 Console

> (extracted from codebase + locked for consistency — update this file in the same commit as any token change)

**Character:** Neutral and professional — a tool used by engineers and product owners at work hours. Calm, information-dense, never decorative. Trust through restraint.

---

## Direction

**Design read:** an operator console where a few people decide what agents may do. The screen's job is "what is waiting for me, and is anything wrong".

**Dials:** ENERGY 1, RHYTHM 2, MOTION 1. Calm surfaces; layout varies between lists, a metric strip and a chart; motion only for hover, drawers and live states, and none under reduced motion.

**Motif: the cobalt edge.** A cobalt left edge marks exactly two things: where you are (active navigation) and what is waiting for a person (approval rows). Never decoration.

**Icons:** Lucide, because one thin stroke weight matches the 1px borders. Icons only support a text label, a state or an empty view. They go where they save reading:

- **A status** is always `FactoryStatus`: icon, word and colour together.
- **An approval row** starts with `FactoryKindIcon`, so rows with the same title differ by shape.
- **An action** on a row, a page or a decision has an icon before its verb. The same verb or outcome keeps the same icon (Send back and Sent back). Cancel, Save and other dialog buttons have none.
- **A row action** may drop its word on phones only, where it stays readable by screen readers.
- A button that is loading shows the spinner in place of its icon, never both.

## Decisions per axis

- **Type:** deliberately low contrast, system font: 12 / 14 / 20px, one 30px size for metric values. An operator tool; display type would be noise.
- **Color:** cobalt (blue-600) is the one signature, on primary actions, links, active nav and activity bars. Neutrals are pure `neutral`. Status colors are semantic only.
- **Space:** dense. Tight inside a card (4-8px), 24px between page sections.
- **Finish:** 1px borders on flat planes: a white card on a neutral-50 page. No shadows except overlays (modal, dropdown).

---

## Color

Use the semantic names below, never raw hex or Tailwind named colors (blue-500, etc.) in components. The installed `@nuxt/ui` is 2.x: surface and status tokens are defined in `tailwind.config.ts`, component defaults in `app/app.config.ts`. Component `color` values are `primary`, `success`, `warning`, `error` and `gray`. Light-mode shades are chosen to keep text at 4.5:1 or better.

| Token | Use | Why |
|---|---|---|
| `bg-background` | Page background | Neutral base; adapts to dark mode |
| `bg-card` | Card and panel surfaces | One step above page; creates visual hierarchy without shadows |
| `border-border` | All dividers and card edges | Subtle; separation without weight |
| `text-foreground` | Primary text | Maximum contrast for headings and data |
| `text-muted-foreground` | Labels, secondary info, icons | 60% opacity feel; keeps data readable and chrome quiet |
| `bg-accent/40` | Hover state on interactive cards and rows | Whisper-level feedback |
| `bg-primary` / `text-primary` | Primary actions (UButton default), active nav, sparkline bars | The one accent; used sparingly |
| `text-success` / `bg-success` | Success rate, completed runs, approved | Semantic only |
| `text-error` / `bg-error` | Failures, rejections, hard stops | Semantic only |
| `text-warning` / `bg-warning` | Budget warnings, sent-back approvals | Semantic only |

**Rule:** `success/error/warning` are status signals. Never use them decoratively (green heading, red sidebar).

---

## Typography

Font family: system-ui stack (Nuxt default). No custom font — system fonts feel native on the user's machine, reducing cognitive load for a tool.

| Level | Class | Use |
|---|---|---|
| Page heading | `text-xl font-semibold tracking-tight` | Page titles |
| Section heading | `text-sm font-semibold` | Sections inside a page, in sentence case |
| Metric value | `text-3xl font-semibold tabular-nums` | Numbers in metric cards |
| Body | `text-sm` | Table rows, descriptions, form labels |
| Secondary / hint | `text-xs text-muted-foreground` | Sub-labels, timestamps, hints |
| Code / mono | `font-mono text-sm` | Brand voice textarea, run transcripts |

**Rules:**
- Section labels: sentence case, no uppercase and no letter-spacing.
- Numbers in metric cards: `tabular-nums` always. Prevents layout shift when values change.
- No bold for decorative emphasis. Bold = data priority only.

---

## Spacing

Base unit: **4px** (Tailwind default).

| Token | px | Use |
|---|---|---|
| `gap-1.5` | 6px | Icon-to-label gap, inline badge spacing |
| `gap-2` | 8px | Within a card's internal elements |
| `gap-3` | 12px | Between metric cards |
| `gap-6` | 24px | Between major page sections |
| `p-4` | 16px | Card padding (standard) |
| `px-4 py-6` | 16/24px | Page outer padding |
| `space-y-5/6` | 20/24px | Form field vertical rhythm |

**Rhythm:** tight within a component group, generous between sections. Never use `space-y-2` between sections or `gap-6` between items within a card.

---

## Shape & Elevation

| Use | Radius | Why |
|---|---|---|
| Cards, metric panels | `rounded-xl` | Softer; invites dwell time |
| Form panels, detail cards | `rounded-lg` | Slightly tighter; indicates interactive/editable |
| Badges, pills, buttons | `rounded` / `rounded-full` | @nuxt/ui defaults |
| Bar chart segments | `rounded-sm` | Minimal, data-first |

**Separation language:** `border border-border` — always borders, never box-shadow. Shadows imply depth/layering; this console is flat. The one exception is dropdown menus (framework default).

**No dividers as decoration.** `divide-y divide-border` only inside lists where rows need separation.

---

## Motion

| Duration | Use |
|---|---|
| `transition-colors` (150ms) | Hover states on interactive cards, nav items |
| `transition-all` (200ms) | Form sections appearing/disappearing (Transition component) |
| Loading bar | Page changes, so a click answers at once |

No `transition-transform`, no `animate-bounce`, no delays. Motion should be imperceptible as motion — just removal of jank.

---

## Components

### Cards (metric + data)

```html
<div class="rounded-xl border border-border bg-card p-4 space-y-N">
```

Hover state (if interactive): add `hover:bg-accent/40 transition-colors`.

### Buttons

Use `UButton` only. Never raw `<button>`.

| Variant | Use |
|---|---|
| Default (filled primary) | The one primary action per page |
| `variant="outline"` | Secondary actions, links to external resources |
| `variant="ghost"` | Cancel, dismiss, low-priority |
| `color="error" variant="outline"` | Destructive confirmation |

Rule: one filled primary button per screen. If there are two equal actions, one must be outline.

### Form fields

Use `UFormGroup`: the installed @nuxt/ui 2.x has no `UFormField`. `USelect` takes `:options`; a `UModal` holds a `UCard` in its default slot. Always include `label`. Use `hint` for clarification, not for required field marking (required is handled by `required` attr).

### Badges / status

`UBadge` with semantic colors only: `success`, `error`, `warning`, `gray`, `primary`. No other colors. A status goes through `FactoryStatus`, which also gives it an icon and a sentence-case word.

Running status: the word and the `primary` colour; nothing loops.

### Loading, empty and error states

Every list has all three. Load data with `useApi`, which treats `{ _degraded: true }` as a failure, then render `USkeleton`, `FactoryLoadError` (with retry) or `FactoryState` (why it is empty, and the next action). A failed count shows `n/a`, never zero.

### Actions

Writes go through `useAction`, which reports failure and success in a toast. Anything destructive (retire, delete, stop) asks first with `FactoryConfirm`.

### Skeletons

Show `USkeleton` while data is loading. Match the shape and size of the content it replaces (height, width, border-radius). Never show empty state before the fetch completes.

---

## Voice (UI copy)

**Language:** English only, every screen. The org `locale` setting changes the language of agent-written content, not the UI. No em dashes in interface text.

**Labels:** sentence case. `New org`, not `New Org` or `NEW ORG`.

**Buttons:** imperative verb. `Save settings`, `Add agent`, `Approve`. Never `Submit` as a generic fallback.

**Empty states:** direct and functional. `No runs yet.` not `It looks like you haven't run anything yet!`

**Numbers:** always `tabular-nums`. Spend in `$0.00`. Percentages as integers: `87%` not `87.3%`.

---

## Extensions

When you need a value not in this system:

1. Check if a semantic token covers the intent (even approximately)
2. If not: propose the extension here with a *why*, then use it
3. Flag it in the PR: `extends design system: added --warning-amber to DESIGN.md`

---

## What this system is NOT

- Not a brand identity (no logo rules, no print colors)
- Not a component library (use @nuxt/ui for components)
- Not a design system for adopters' products (each product UI has its own)

This file governs the **factory console** only.
