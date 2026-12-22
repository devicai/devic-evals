# Devic Evals frontend

Manage model evaluations from the browser. Authors create datasets and experiments,
cancel experiments and manage MCP profiles. Readers see cases, conversations,
metrics and every version of each result. It talks to the service described in
[`../API.md`](../API.md) and does not need Devic.

## Projects and goals

Use Projects to set defaults, then open its datasets or experiments. Select the project name or Unassigned in either list to move an item. A launch inherits the dataset project and can override its goals. The experiment summary shows each measurement and threshold. Use Show archived to include hidden projects, datasets, experiments or runs and Restore to unarchive them. Direct links and aggregate metrics retain the complete history.

## Run it

Use Node 24 and yarn.

```bash
cd frontend
yarn install
yarn dev        # http://127.0.0.1:5173
```

To try it without a backend, run `yarn mock` in another terminal. It serves
synthetic data on port 3100 and forgets changes when it stops. `MOCK_AUTH=1 yarn mock`
asks for a key: `synthetic-author-key` or `synthetic-reader-key`.

| Variable | Use |
|----------|-----|
| `EVALS_API_URL` | Evaluation service. Default `http://127.0.0.1:3100/api/v1` |
| `EVALS_API_KEY` | Optional. The local proxy adds it and only allows reading |
| `EVALS_EXTENSION_HEADERS` | Optional JSON object with extra headers for the local proxy |

`yarn dev` and `yarn preview` read these variables. Do not rename them to `VITE_*`:
Vite would write the key into the public bundle.

## Reference runs

Open **References** in a dataset or **Case and evidence** on a run. Expand
**System prompt** or **Available tools** to see historical instructions,
tool descriptions and input schemas. A tool with no recorded call was
available but may not have been used. **Not recorded** means the snapshot
lacks that field. Use **Copy and edit** to freeze a new version with recovered
context. Existing experiments keep their original dataset.

## Inspect agent setup

Open **Agent setup** in the experiment to choose a run, or in a run to inspect
its first inference. The snapshot shows base, requested and execution settings,
system prompt and initial tools. Smart Tools search is scoped to the run.
**Supervisor setup** retains instructions and schemas. Older hosts may only
report visible names or model identity.

When creating an experiment, use **Reasoning effort** to select levels in order.
The first level of the baseline model is the reference. Include **Agent default**
to compare a change with the current configuration. Check provider support first.
To populate a synthetic example, set the API key as in the main README and run
`node examples/reasoning-effort.mjs` from the repository root.

## Read the results

The **Summary** of an experiment starts with the outcome of its runs. A run passes
when all its turns pass, the same rule as the pass rate of the service.
**Completed** only means that the run ended. Select an outcome to see those runs, or
a run in **Runs by case and model** to open it. The address of the **Runs** tab keeps
the filters (`outcome`, `case`, `model` and `status`), so you can share it.

With complete paired runs, **Summary** compares the first configuration with
the last by default. Choose a different candidate if there are more than two.
The criteria and supervisor report apply to the whole experiment. Filter
**Matched runs** to see where only the baseline passed (regressions), only
the candidate passed (improvements), both passed or neither passed. Pairs
match by case and repetition. The URL keeps `candidate` and `change`.

Choose **Compare** on any matched pair to see the last response of each
configuration side by side. Pick a turn number to compare the same position,
even when the runs took different paths. Expand a tool reply to see who
provided it, or follow its link to the original turn. **Supervisor results**
compares the latest result fields and can hide equal values. Use the arrows
to browse matching pairs. The URL keeps the candidate run ID in `compare`.

Expand a pair for executor costs and cumulative input tokens on a shared scale.
Cached tokens are part of input. Each bar opens that turn. The first-turn share
uses the sum of candidate first-turn costs divided by total candidate cost and
requires complete usage for both configurations. **All configurations, usage
and billing** includes coverage and the separate evaluation bill.

**What needs attention** shows the observation of the first turn with the worst
verdict of each run. **Fields of the run results** counts yes or no answers, short
repeated texts and numbers in whatever schema the experiment has. It does not say
which values are better.

The timeline separates injected host history from evaluated turns. A gold
section shows prior messages, calls and results, with a marker for recovered
history. An explicit empty history indicates a fresh start. Missing history
is unknown. **Result** and **Case and evidence** link each reference tool to
its injected steps and model calls. Use `?history=1` to inspect the first
injected step.

Each run opens with **Case**, **Expected** and **Result**. The first failing
turn takes priority, followed by the first review and the final passing turn.
Switch cases or repetitions, inspect a single turn or select **Show all turns**.
Use `?turn=3` and `&call=…` to link directly. **Technical details** contains
the usage map, setup, catalog, result versions, state and reference evidence.

Authors can add expectations in the dataset editor and include assessments
in the run schema from the experiment editor. See [expectation grades](../API.md#optional-expectation-grades).
Cases without individual expectations show the original plan. Missing grades
remain unassessed. The run verdict still comes from turn decisions.

Missing usage is shown as unknown and never as zero. **Partial** marks a total that
leaves out turns without usage.

## Follow a simulated reply to its source

In a run's Timeline, **Generated by supervisor** identifies the author of the
simulated reply sent to the agent. The **Supervisor verdict** below grades the
turn. Host-resolved discovery and loading keep their own source labels.

Select a citation under **Cited dataset evidence** to compare the recorded
arguments and output with the supervisor's reply. **Matches reply** means the
JSON values are equal. Select **View step … in the dataset** to open the
reference run with that step highlighted. The address preserves the selection
across reloads. A reference contains the steps saved at dataset creation.
[CLI source lookup](../cli/README.md#trace-a-simulated-reply-to-the-dataset)
uses the same citation and requires reader or author access.

## API keys

There are three ways to connect:

- **The service has no authentication.** Nothing to set up. Use it only on your machine.
- **Each person uses their own key.** Leave `EVALS_API_KEY` empty and enter the key in
  Settings or directly on the requested page. The default uses per-tab `sessionStorage`.
  On a trusted device, select **Remember on this browser** to save a validated key
  in `localStorage` across visits and tabs on the same origin. Scripts on that origin
  can read it. **Log Out** or **Forget the key** clears the saved key in all tabs
  using it. Tabs with independent keys keep their own sessions.
- **The proxy adds a key.** Set `EVALS_API_KEY`. Everyone who opens the page shares
  that key, so the proxy rejects every method except GET and the page hides its
  write actions. MCP needs POST, so it does not work through this proxy.

The page asks `GET /session` for the roles and the scope of the key. It hides the
actions that need the `author` role, and the service checks them again. There is no
tenant selector: the scope comes from the key, or from a trusted proxy that sends
`x-client-uid`.

## Host the build

`yarn build` writes static files to `dist/`. The page calls `/api/v1` on its own
origin, so the server that hosts it has to:

1. Return `index.html` for paths that are not files.
2. Proxy `/api/v1/*` to the evaluation service, with all its methods and the
   `x-api-key` header of the browser. Allow bodies of 2 MiB.
3. Use HTTPS outside your machine.

If that server adds a key of its own, authenticate people first: anyone who can open
the page has the access of that key. To share a key only for reading, also reject
every method except GET and answer with the header `x-evals-read-only: true`.

## Checks

```bash
yarn typecheck
yarn lint
yarn test
yarn build
```

## Structure

- `src/api.ts`: types and requests of the protocol.
- `src/context/SessionContext.tsx`: active key, roles and scope.
- `src/hooks/useResource.ts`: loading, refresh and errors. Open experiments refresh every 5 seconds.
- `src/lib/`: form drafts and their checks, totals, what the result views draw (`visual.ts`), version differences and formats, without React.
- `src/components/forms/`, `src/components/mcp/`, `src/components/evaluation/` and `src/pages/`: the interface.
- `mock/server.mjs`: synthetic service.

Creating an experiment sends an `Idempotency-Key`. Sending the same form again after
a network error opens the same experiment instead of creating another one. Datasets
have no such key, so after an uncertain error the page asks to look at the list.

Pass rate, cost, tokens and latency by model come from the `balance` of the
service. The frontend derives paired changes and first-turn comparisons from reported usage.

`@ant-design/v5-patch-for-react-19` is needed for Ant Design 5 to work with React 19.

The rest of this document is the design system shared by all Devic modules.

---

# Devic module design system

This frontend follows the **official scaffold** for Devic open-source modules. It replicates the look, feel, and conventions of the main Devic frontend so all modules share a consistent user experience.

---

## Tech Stack

| Layer | Choice | Version |
|-------|--------|---------|
| UI library | React | 19.x |
| Build tool | Vite | 6.x |
| Language | TypeScript | 5.7+ (strict: false, matches Devic) |
| Component library | Ant Design | 5.24+ |
| Icons | FontAwesome (free) | 6.7+ |
| Router | React Router | 7.x |
| Font | Geist (fallback: Inter, system-ui) | 1.7+ |

**Do not** switch to Tailwind, styled-components, or other component libraries. Consistency across modules matters more than individual preferences.

---

## Design Tokens

These are the exact color values used across all Devic modules. Do not invent new ones — extend this list via a PR if a new use case emerges.

### Colors (dark mode — default)

| Token | Hex | Usage |
|-------|-----|-------|
| `colorPrimary` | `#4661B1` | Primary actions, active states, links, accents |
| `colorInfo` | `#4661B1` | Info states, same as primary |
| `colorBgLayout` | `#141414` | Page background |
| `colorBgContainer` | `#1f1f1f` | Cards, sidebar, modals |
| `colorBgElevated` | `#2f2f2f` | Elevated surfaces, inputs, table headers |
| `colorBorder` | `#424242` | Borders, dividers |
| `colorText` | `#b3b3b3` | Primary text |
| `colorTextSecondary` | `#9e9e9e` | Secondary text, descriptions |
| `colorTextTertiary` | `#555555` | Muted text, placeholders |
| `colorSuccess` | `#52c41a` | Success states |
| `colorWarning` | `#faad14` | Warning states |
| `colorError` | `#ff4d4f` | Error states, destructive actions |

### Colors (light mode)

| Token | Hex |
|-------|-----|
| `colorBgLayout` | `#ffffff` |
| `colorBgContainer` | `#FAFAFA` |
| `colorBorder` | `#f0f0f0` |
| `colorText` | `#3F3F46` |

Dark mode is **the default**. Light mode is supported but not the primary experience.

### Typography

- **Font family**: `Geist, Inter, system-ui, Avenir, Helvetica, Arial, sans-serif`
- **Base size**: `12px` (set on `html`/`body`)
- **Heading sizes**: use Ant Design `<Typography.Title>` with `level={1-5}`
- **Weights**: 400 (regular), 600 (bold)

### Spacing scale

Stick to multiples of 4:

| Token | Value | Usage |
|-------|-------|-------|
| xs | 4px | Tight gaps, icon-to-text |
| sm | 8px | Default padding |
| md | 12px | Card internal padding |
| lg | 16px | Section gaps |
| xl | 20px | Large margins |
| 2xl | 40px | Page sections |

### Border radius

- Small (inputs, buttons): `6px`
- Medium (cards, sidebar, modals): `8px`

### Transitions

- Fast (hover states): `0.2s ease-out`
- Standard (opacity, color): `0.3s ease-in-out`
- Layout (drawers, collapses): `300ms ease-out`

---

## Layout

Every Devic module **must** use the same layout structure:

```
┌──────────────────────────────────────────────────────┐
│  Optional top banner (warnings, announcements)        │
├───────────┬──────────────────────────────────────────┤
│           │                                           │
│  Sidebar  │          Main Content Panel              │
│  (15%     │          (flex: 1, scroll contained)     │
│  min      │                                           │
│  250px)   │                                           │
│           │                                           │
└───────────┴──────────────────────────────────────────┘
```

### Dimensions

- **Sidebar expanded**: `15%` of viewport, minimum `250px`
- **Sidebar collapsed** (if implemented): `60px`, icon-only with hover-to-expand
- **Main content**: fills remaining space
- **Outer padding**: `5px`
- **Inner content padding**: `10px`
- **Border radius**: `8px` on panels

### Sidebar structure (MANDATORY)

Every Devic OS module **must** use the exact same sidebar structure as the Devic main frontend. This ensures a seamless experience when the module is integrated into Devic — the module's section simply "plugs in" alongside Devic's other sections.

**📘 See [`SIDEBAR_SPEC.md`](./SIDEBAR_SPEC.md) for the full component-by-component specification** with exact styles, behaviors, and patterns. The section below is a summary.

```
┌────────────────────────────┐
│  [Logo]            [Edit]  │  30px header, marginBottom 20px
├────────────────────────────┤
│  🔍 Search...              │  Input, size: small
├────────────────────────────┤
│                            │
│  📖 Module Name       ▼    │  ← SINGLE expandable root
│     📄 Section 1           │
│     📁 Section 2           │  Inline menu, children
│     🔎 Section 3           │
│                            │
│                            │
├────────────────────────────┤
│  👤 User Name       ▲▼     │  60px footer with popover
│     user@email.com         │
└────────────────────────────┘
```

**Rules:**

1. **Header** (30px height): Module logo/icon on the left (absolute, top: 10px, left: 10px), action icon on the right (e.g. "New document", "New chat"). Margin-bottom 20px.
2. **Search input**: size="small", transparent background, subtle border, magnifying glass prefix icon.
3. **Module menu**: Exactly **ONE** top-level expandable section — the module itself. All features of the module go as **children subsections**. This is critical for integration: when the module plugs into Devic, its root section sits alongside Devic's own (Assistants, Agents, Knowledge, etc).
4. **Footer** (60px height): User avatar + name + email, wrapped in a Popover that reveals Settings / Documentation / Log Out menu.

**Background:** `#1f1f1f` dark. **Border radius:** `8px`.

**Configuration:** edit `src/components/Layout/Sidebar/moduleConfig.ts` to set your module name, icon, base path, and sections. Do **not** add multiple top-level sections — keep everything under the single root.

**Do NOT:**
- Split the sidebar into two panels (folders panel + main nav). Use the main content area for folder trees.
- Add multiple top-level menu sections. Use one root + children.
- Change the header, search, or footer structure. Only the module menu section varies.
- Add a "settings" item in the main nav. Settings always live in the footer popover.

---

## Component Conventions

### Buttons

Use Ant Design `<Button>` with these variants:

| Variant | Usage |
|---------|-------|
| `type="primary"` | Main action on a view (one per context, ideally) |
| `type="default"` | Secondary actions |
| `type="text"` | Icon buttons, inline actions, minimal emphasis |
| `type="link"` | Navigational or "see more" actions |
| `type="dashed"` | "Add new" affordances |
| `danger` prop | Destructive actions (delete, remove) |

**Icon buttons**: always wrap in a `<Tooltip>` with a descriptive label.

```tsx
<Tooltip title="Delete">
  <Button type="text" icon={<FontAwesomeIcon icon={faTrash} />} />
</Tooltip>
```

**Loading state**: use `loading={isLoading}` for async actions. Disable instead when the action is not applicable.

### Icons

Always use **FontAwesome free (solid preferred)** via `@fortawesome/react-fontawesome`:

```tsx
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faHome } from '@fortawesome/free-solid-svg-icons';

<FontAwesomeIcon icon={faHome} style={{ fontSize: 14, width: 16 }} />
```

- Sidebar icons: `14px`, fixed `width: 16` for alignment
- Inline text icons: `12-14px`
- Card/header icons: `16-18px`
- Do **not** use Ant Design icons except when no FontAwesome equivalent exists.

### Tooltips vs Modals vs Popovers vs Notifications

Choosing the right UI for user feedback/interaction:

| Use case | Component | Why |
|----------|-----------|-----|
| Hover hint on icon button | `<Tooltip>` | Non-blocking, brief text, accessibility |
| Keyboard shortcut display | `<Tooltip>` | Consistent with global convention |
| Quick inline form (1–3 fields) | `<Popover>` | Contextual, doesn't interrupt flow |
| Complex form or multi-step | `<Modal>` | Focused attention, blocking user flow |
| Confirmation of destructive action | `<Modal.confirm>` or `<Popconfirm>` | Intentional friction |
| Async result feedback (saved, error) | `notification.success()` / `notification.error()` | Auto-dismiss, non-intrusive |
| Critical blocking error | `<Modal>` with `type="error"` | Requires acknowledgment |
| Transient status (loading, progress) | `message.loading()` | Minimal footprint |

**Rule of thumb**:
- If the user needs to **read** something: tooltip (brief) or notification (actionable)
- If the user needs to **do** something: popover (simple) or modal (complex)
- Never use a modal when a popover or tooltip would suffice

### Cards

Default style — use Ant Design `<Card>`:

```tsx
<Card
  title="Section Title"
  extra={<Button type="primary" size="small">Action</Button>}
  styles={{ body: { padding: 10 } }}  // global default already set
>
  Content
</Card>
```

- **Body padding**: `10px` (set globally in `App.tsx` via ConfigProvider)
- **Hover border** (if interactive): `2px solid colorPrimary`, transition `0.1s`
- **Border radius**: `8px`

### Forms

Use Ant Design `<Form layout="vertical">` with `<Form.Item>`:

```tsx
<Form layout="vertical">
  <Form.Item label="Name" name="name" rules={[{ required: true }]}>
    <Input placeholder="Enter name" />
  </Form.Item>
</Form>
```

- Vertical layout by default (better for dark mode, more scannable)
- Labels always present (no placeholder-as-label)
- Validation messages via Ant Design `rules`
- Primary submit button at the bottom

### Tables

Use Ant Design `<Table>` with `columns` array. Prefer:

- Sortable columns via `sorter`
- Pagination via `pagination={{ pageSize: 20 }}`
- Row hover state (automatic via theme)
- **Tags for status**: `<Tag color="success|blue|orange|red|default">Label</Tag>`

### Typography

```tsx
import { Typography } from 'antd';
const { Title, Paragraph, Text } = Typography;

<Title level={4}>Page title</Title>        // Max level={4} for in-page headers
<Paragraph type="secondary">Description</Paragraph>
<Text strong>Important</Text>
<Text type="secondary">Muted</Text>
```

Reserve `level={1-3}` for external landing pages if any. In-app views use `level={4}` or `level={5}`.

---

## State Management

**Use React Context API**. No Redux, no Zustand, no MobX. This matches the Devic frontend convention and keeps the bar low for contributors.

Place context providers in `src/context/` — one file per context. Pattern:

```tsx
// src/context/ModuleContext.tsx
import { createContext, useContext, useState, ReactNode } from 'react';

interface ModuleContextValue {
  loading: boolean;
  setLoading: (v: boolean) => void;
}

const ModuleContext = createContext<ModuleContextValue | null>(null);

export function ModuleProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(false);
  return (
    <ModuleContext.Provider value={{ loading, setLoading }}>
      {children}
    </ModuleContext.Provider>
  );
}

export function useModule() {
  const ctx = useContext(ModuleContext);
  if (!ctx) throw new Error('useModule must be used within ModuleProvider');
  return ctx;
}
```

---

## Checklist: Ready for Review

Before opening a PR with frontend changes:

- [ ] No hardcoded colors — always use `theme.useToken()` or CSS variables
- [ ] All icons are FontAwesome (no inline SVGs or emoji)
- [ ] Icon buttons have tooltips
- [ ] Forms use vertical layout with `<Form.Item>` labels
- [ ] Destructive actions use `danger` prop or `Popconfirm`
- [ ] Async actions show loading state
- [ ] Dark mode is the default and looks correct
- [ ] No new dependencies without justification
- [ ] Responsive at minimum 1280×800 (desktop-first)

## Host the React workspace

Mount the default export of `src/Embedded.tsx` at a route such as `/evals/*` inside the host React Router and Ant Design ConfigProvider. Pass `base="/evals"`, `dark`, `internalEnabled` and a stable async `request(path, options)` that returns the decoded protocol body. Use the same versions of React, React Router and Ant Design as the host. An optional `runAction` render function can offer a host-specific launch control for a fresh run. The host owns target resolution, user confirmation and execution. Mount one workspace per application and change its React key when the authenticated identity changes. Pending requests are aborted on unmount.

The host must check availability, authorize readers and authors, constrain request paths, forward the idempotency key and derive tenant identity on its server. The workspace includes projects, experiments and datasets. Standalone key management, synthetic input generation and MCP configuration stay outside the hosted view. Both modes support **Compare side by side** from an eligible completed run. From the baseline, the shortcut selects the last candidate just like the experiment summary.
