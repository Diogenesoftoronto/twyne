// Engraved marks from the approved dossier study. All meaning is also in the adjacent label.
export function dossierIcon(name: keyof typeof drawings) {
  return drawings[name]();
}

const drawings = {
  workingTitle: () => (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M24 4 33 21c0 8-5 14-9 23-4-9-9-15-9-23z" />
      <path d="M24 44V25M19.6 12.5h8.8" />
      <circle fill="currentColor" cx="24" cy="22.5" r="2.2" />
      <path
        d="m18 24 2.5 6M30 24l-2.5 6M17.5 20l1.5-3M30.5 20 29 17"
        stroke-width="1.1"
      />
    </svg>
  ),
  format: () => (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M9 7h23l7 7v27H9z" />
      <path d="M32 7v7h7" />
      <path d="M14 14.5h13" stroke-width="3" stroke-linecap="butt" />
      <path
        d="M14 21h9M14 25h9M14 29h9M14 33h9M27 21h8M27 25h8M27 29h8M27 33h5"
        stroke-width="1.1"
      />
      <path d="M25 19v17" stroke-width=".9" />
    </svg>
  ),
  audience: () => (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="14.5" cy="21" r="9.5" />
      <circle cx="33.5" cy="21" r="9.5" />
      <circle cx="14.5" cy="21" r="5.2" />
      <circle cx="33.5" cy="21" r="5.2" />
      <path d="M22.5 16h3M23.5 21h1M22.5 26h3" />
      <path d="M39 29.5 44.5 44" stroke-width="2.4" />
      <path
        d="M11.5 18.5c1-1.3 2.3-2 4-2M30.5 18.5c1-1.3 2.3-2 4-2"
        stroke-width="1.1"
      />
    </svg>
  ),
  goal: () => (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="19" />
      <circle
        cx="24"
        cy="24"
        r="15.5"
        stroke-width=".9"
        stroke-dasharray="1.2 3.2"
      />
      <path d="M24 5 27.8 20.2 43 24 27.8 27.8 24 43 20.2 27.8 5 24 20.2 20.2z" />
      <path
        fill="currentColor"
        d="M24 5 27.8 20.2 24 24zM24 43 20.2 27.8 24 24zM43 24 27.8 27.8 24 24zM5 24 20.2 20.2 24 24z"
        stroke="none"
      />
    </svg>
  ),
  tone: () => (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path
        d="M17 5v16c0 4.5 2.6 7 7 7s7-2.500 7-7V5"
        stroke-width="2.6"
        stroke-linecap="butt"
      />
      <path d="M24 28v11" stroke-width="2.2" />
      <circle fill="currentColor" cx="24" cy="42" r="2.8" />
      <path
        d="M11 8c-2.200 3.500-2.200 7.500 0 11M37 8c2.200 3.500 2.200 7.500 0 11M6.500 6c-3 5-3 10 0 15M41.500 6c3 5 3 10 0 15"
        stroke-width="1.2"
      />
    </svg>
  ),
  constraints: () => (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M15 22v-7a9 9 0 0 1 18 0v7" stroke-width="2.6" />
      <path d="M9 22h30v21H9z" />
      <circle fill="currentColor" cx="24" cy="30.500" r="3" />
      <path d="M24 32v6" stroke-width="2.6" />
      <circle cx="12.500" cy="25.500" r=".8" />
      <circle cx="35.500" cy="25.500" r=".8" />
      <circle cx="12.500" cy="39.500" r=".8" />
      <circle cx="35.500" cy="39.500" r=".8" />
      <path d="M31 28l4 4M30 33l5 5M13 29l4 4M13 34l3 3" stroke-width="1" />
    </svg>
  ),
  successSignal: () => (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path d="M15 45V7" stroke-width="2.6" />
      <path d="M8 45h14M12 7h6l-3-4z" />
      <path fill="currentColor" d="M15 12 40 5l1.600 5.600L15 18z" />
      <path d="M33 7.200l1.500 5.500" stroke="#e5d5ad" stroke-width="2.200" />
      <circle cx="15" cy="24" r="3.600" />
      <path d="M22 26v19M15 31h7M15 37h7M15 43h7" stroke-width="1.1" />
    </svg>
  ),
  "Edit success signal": () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 20l1-4.5L16 4.5l3.5 3.5-11 11zM13.5 7l3.5 3.5" />
    </svg>
  ),
  Link: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m9.500 14.500 5-5M8 11l-2.600 2.600a3.900 3.900 0 0 0 5.500 5.500l2.600-2.600M11 7.500l2.600-2.600a3.900 3.900 0 0 1 5.500 5.500L16.500 13" />
    </svg>
  ),
  Document: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5" />
    </svg>
  ),
  Paste: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 5H5v16h14V5h-4M9 3h6v4H9zM9 12h6M9 16h4" />
    </svg>
  ),
  Upload: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 16V4M7.500 8.500 12 4l4.500 4.500M5 16v4h14v-4" />
    </svg>
  ),
  "View answers": () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12h15M14 7l5 5-5 5" />
    </svg>
  ),
  "Read my draft": () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 6.500C10 5 7 4.500 4 4.500v14c3 0 6 .5 8 2 2-1.500 5-2 8-2v-14c-3 0-6 .5-8 2zM12 6.500v14" />
    </svg>
  ),
  References: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m9.500 14.500 5-5M8 11l-2.600 2.600a3.900 3.900 0 0 0 5.500 5.500l2.600-2.600M11 7.500l2.600-2.600a3.900 3.900 0 0 1 5.500 5.500L16.500 13" />
    </svg>
  ),
  "Existing prose": () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 6H4v15h12v-3M8 3h12v15H8zM11 8h6M11 11.500h6M11 15h4" />
    </svg>
  ),
  Particulars: () => (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 4v15M9 4v15M13 4v15M17 4v15M2.500 16 20.500 6.500" />
    </svg>
  ),
};
