/** Minimal line icon set drawn for Chessfuly (24x24 grid, 1.7 stroke). */
const P: Record<string, React.ReactNode> = {
  spark: <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5" />,
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2" />,
  flip: <path d="M7 4v13m0 0-3-3m3 3 3-3M17 20V7m0 0-3 3m3-3 3 3" />,
  start: <path d="M6 5v14M18 6l-8 6 8 6V6Z" />,
  back: <path d="m15 6-6 6 6 6" />,
  forward: <path d="m9 6 6 6-6 6" />,
  end: <path d="M18 5v14M6 6l8 6-8 6V6Z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  open: <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9.5Z" />,
  save: <path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4Zm3 0v5h7V4M8 20v-6h8v6" />,
  copy: <path d="M9 9h10v10H9zM5 15V5h10" />,
  paste: <path d="M9 4h6v3H9zM7 5.5H5.5v14h13v-14H17" />,
  board: <path d="M4 4h16v16H4zM4 12h16M12 4v16M4 4h8v8H4zM12 12h8v8h-8z" />,
  database: <path d="M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3Zm0 0v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />,
  engine: <path d="M8 8h8v8H8zM10 3v3M14 3v3M10 18v3M14 18v3M3 10h3M3 14h3M18 10h3M18 14h3M6 6h12v12H6z" />,
  settings: <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  fullscreen: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  zen: <path d="M12 5c-4.5 0-8 4.5-9 7 1 2.5 4.5 7 9 7s8-4.5 9-7c-1-2.5-4.5-7-9-7Zm0 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />,
  edit: <path d="m4 20 4-1 11-11-3-3L5 16l-1 4ZM14 7l3 3" />,
  star: <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8L12 3.5Z" />,
  trash: <path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13M10.5 11v6M13.5 11v6" />,
  dice: <path d="M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01" />,
  undo: <path d="M9 8H5V4M5.5 8A8 8 0 1 1 4 13" />,
  redo: <path d="M15 8h4V4M18.5 8A8 8 0 1 0 20 13" />,
  export: <path d="M12 15V4m0 0-4 4m4-4 4 4M5 14v5h14v-5" />,
  chevron: <path d="m8 10 4 4 4-4" />,
  eraser: <path d="M8.5 19.5 4 15l9.5-9.5a1.5 1.5 0 0 1 2.1 0l4 4a1.5 1.5 0 0 1 0 2.1L12 19.5H8.5ZM8.8 10.7l5.5 5.5M12 19.5h8" />,
  library: <path d="M5 4h3v16H5zM10 4h3v16h-3zM15.2 4.8l2.9-.8 3.6 15.4-2.9.8z" />,
  volume: <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4v-5ZM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />,
  palette: <path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.4-1.3-1.8-1.3-3 0-.9.7-1.6 1.6-1.6h2.1a4.3 4.3 0 0 0 4.3-4.3c0-3.6-3.8-6.4-8.5-6.4ZM7.5 12h.01M9.5 8h.01M14.5 8h.01" />,
  setup: <path d="M4 20h16M6 20v-4h12v4M9 16V9h6v7M8 9h8M12 4v5M10 6h4" />,
  info: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-11v6m0-9h.01" />,
  graph: <path d="M3 17l5-6 4 4 4-7 5 5M3 21h18" />,
  search: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4.5 4.5" />,
  keyboard: <path d="M3 7h18v10H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10" />,
  gauge: <path d="M5 18a8 8 0 1 1 14 0M12 14l4-5" />,
  sidebar: <path d="M4 5h16v14H4zM9 5v14" />,
  review: <path d="M4 5h11M4 10h7M4 15h5M14 17l2.5 2.5L21 14M4 20h4" />,
  target: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />,
  bulb: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z" />,
};

export function Icon({ name, size = 18, className }: { name: keyof typeof P | string; size?: number; className?: string }) {
  return (
    <svg
      className={"icon " + (className ?? "")}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {P[name]}
    </svg>
  );
}
