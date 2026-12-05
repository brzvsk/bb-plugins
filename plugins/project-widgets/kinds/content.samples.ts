import { compose } from "../compose";
import type { Sample } from "../catalog";


/** The mockup's screenshot placeholder: a small page drawn in SVG, inline so the gallery needs no network. */
const PREVIEW_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 262 164">
<rect width="262" height="164" fill="#f4f1ec"/><rect width="262" height="14" fill="#e3ded6"/>
<circle cx="8" cy="7" r="2.2" fill="#e5484d"/><circle cx="15" cy="7" r="2.2" fill="#f5a524"/><circle cx="22" cy="7" r="2.2" fill="#30a46c"/>
<rect x="60" y="4" width="142" height="6" rx="3" fill="#fbf9f6"/><rect x="14" y="24" width="28" height="6" rx="2" fill="#2b2b2b"/>
<rect x="150" y="25" width="18" height="4" rx="2" fill="#9a958d"/><rect x="174" y="25" width="18" height="4" rx="2" fill="#9a958d"/><rect x="198" y="25" width="18" height="4" rx="2" fill="#9a958d"/>
<rect x="222" y="22" width="28" height="10" rx="5" fill="#3b82f6"/>
<rect x="14" y="48" width="118" height="10" rx="2" fill="#2b2b2b"/><rect x="14" y="62" width="96" height="10" rx="2" fill="#2b2b2b"/>
<rect x="14" y="80" width="112" height="4" rx="2" fill="#a8a39b"/><rect x="14" y="88" width="90" height="4" rx="2" fill="#a8a39b"/>
<rect x="14" y="102" width="44" height="13" rx="6.5" fill="#3b82f6"/><rect x="64" y="102" width="40" height="13" rx="6.5" fill="none" stroke="#2b2b2b" stroke-width="1"/>
<rect x="146" y="42" width="104" height="78" rx="6" fill="#d9e6fb"/><path d="M154 112 l22 -26 l16 16 l12 -12 l38 22 v0 z" fill="#9dbcf0"/><circle cx="226" cy="58" r="8" fill="#fbd38d"/>
<rect x="14" y="132" width="72" height="22" rx="4" fill="#ebe6de"/><rect x="95" y="132" width="72" height="22" rx="4" fill="#ebe6de"/><rect x="176" y="132" width="72" height="22" rx="4" fill="#ebe6de"/>
</svg>`;

/** Gallery samples of the content kinds. */
export const SAMPLES: Sample[] = [
  {
    kind: "timeline",
    what: "What happened recently, newest first: events on a line with a time, a tone and a quiet detail.",
    doc: {
      kind: "timeline",
      title: "Activity",
      data: {
        items: [
          { title: "Deployed v2.14.0", time: "10:42", detail: "production · by deploy-bot", tone: "good" },
          { title: "p95 latency above 800 ms", time: "09:58", detail: "resolved after 14 min", tone: "warn" },
          { title: "PR #482 merged", time: "09:21", detail: "Retry payment webhooks on 502", tone: "info" },
          { separator: true, label: "Yesterday" },
          { title: "Rolled back v2.13.2", time: "18:05", detail: "checkout errors after deploy", tone: "bad", action: compose("Find out what broke in {{row.title}} and whether v2.14.0 fixes it.") },
        ],
      },
    },
  },
  {
    kind: "table",
    what: "A few rows by a few columns: numbers aligned right, cells toned, a row can hand itself to an agent.",
    doc: {
      kind: "table",
      title: "Slowest endpoints · 1 h",
      data: {
        columns: [{ label: "Route", mono: true }, { label: "p95" }, { label: "rps" }, { label: "err" }],
        rows: [
          {
            cells: ["POST /checkout", { value: "1.24 s", tone: "bad" }, { value: "18", tone: "neutral" }, { value: "2.1%", tone: "bad" }],
            action: compose("Find out why {{row.label}} is slow ({{row.value}})."),
          },
          { cells: ["GET /search", { value: "812 ms", tone: "warn" }, { value: "142", tone: "neutral" }, { value: "0.2%", tone: "neutral" }] },
          { cells: ["GET /orders/:id", "304 ms", { value: "96", tone: "neutral" }, { value: "0.0%", tone: "neutral" }] },
          { cells: ["POST /login", "221 ms", { value: "31", tone: "neutral" }, { value: "0.4%", tone: "neutral" }] },
          { cells: ["GET /health", "4 ms", { value: "60", tone: "neutral" }, { value: "0.0%", tone: "neutral" }] },
        ],
      },
    },
  },
  {
    kind: "image",
    what: "A screenshot or preview: the page an agent just changed, a chart export. Aspect kept; a click opens the link.",
    doc: {
      kind: "image",
      title: "Staging preview",
      data: {
        src: `data:image/svg+xml,${encodeURIComponent(PREVIEW_SVG)}`,
        alt: "Pricing page on staging",
        caption: "staging.example.com / pricing",
        badge: "1280 × 800",
        url: "https://staging.example.com/pricing",
      },
    },
  },
  {
    kind: "checklist",
    what: "Items to tick, with a count. The document is the truth: a click asks an agent (or a script) to do or tick the item.",
    doc: {
      kind: "checklist",
      title: "Launch checklist",
      data: {
        items: [
          { label: "Feature flag created", done: true },
          { label: "Load test at 2× traffic", done: true },
          { label: "Runbook updated", done: true },
          { label: "Support team briefed", done: true },
          { label: "Security sign-off", note: "overdue", tone: "bad", action: compose("Chase {{row.label}} for the launch: who is blocking it and what is left?") },
          { label: "Status page notice drafted", owner: "Lena" },
          { label: "Rollback rehearsed", action: compose("Rehearse the rollback for the launch and report back.") },
        ],
      },
    },
  },
  {
    kind: "launcher",
    what: "A grid of buttons for the project's usual moves, each an action: a prompt, a thread, a terminal command, a plugin's RPC.",
    doc: {
      kind: "launcher",
      title: "Actions",
      data: {
        items: [
          { label: "Deploy", icon: "Cloud", tone: "info", action: compose("Deploy the current main to production.") },
          { label: "Run tests", icon: "Beaker", action: compose("Run the test suite and fix what fails.") },
          { label: "Open logs", icon: "FileText", action: compose("Tail the production logs and tell me what stands out.") },
          { label: "New thread", icon: "SideChat", action: { steps: [{ call: "composer.focus" }] } },
          { label: "Restart", icon: "RotateCcw", action: { confirm: "Restart the staging service?", steps: [{ call: "composer.insert", args: ["Restart the staging service.", { at: "end", block: true }] }] } },
          { label: "Rotate keys", icon: "Lock", tone: "bad", action: compose("Rotate the API keys and update every consumer.") },
        ],
      },
    },
  },
];
