/** A small button on a book's title page that opens its reading guide in a new tab. */
export default function GuideButton({ href, color }: { href: string; color: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="mt-1 rounded-full border px-3 py-1 font-serif text-[11px] tracking-[0.08em] opacity-75 transition hover:opacity-100"
      style={{ borderColor: color, color: "#3a2a18" }}
    >
      Reading guide ↗
    </a>
  );
}
