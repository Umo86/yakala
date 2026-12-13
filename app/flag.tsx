/** Drawn here because Windows does not show flag emoji. */
export function Flag({ code }: { code: string }) {
  return code === "tr" ? (
    <svg viewBox="0 0 60 40" aria-hidden="true">
      <path fill="#e30a17" d="M0 0h60v40H0z" />
      <circle cx="21" cy="20" r="10" fill="#fff" />
      <circle cx="23.5" cy="20" r="8" fill="#e30a17" />
      <path fill="#fff" d="m30 20 9-2.9-5.6 7.7v-9.6l5.6 7.7z" />
    </svg>
  ) : (
    <svg viewBox="0 0 60 40" aria-hidden="true">
      <path fill="#012169" d="M0 0h60v40H0z" />
      <path stroke="#fff" strokeWidth="8" d="m0 0 60 40M60 0 0 40" />
      <path stroke="#c8102e" strokeWidth="3" d="m0 0 60 40M60 0 0 40" />
      <path stroke="#fff" strokeWidth="13" d="M30 0v40M0 20h60" />
      <path stroke="#c8102e" strokeWidth="8" d="M30 0v40M0 20h60" />
    </svg>
  );
}
