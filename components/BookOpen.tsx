"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FlatBook, ScrollItem, SpineBook, TocEntry } from "@/data/bookcase";
import { openNotes, type NotesDoc } from "@/lib/pdf-notes";
import { lookOf } from "@/lib/look";
import { tween, type Bezier, type Frame } from "@/lib/tween";
import GuideButton from "./GuideButton";
import MobileReader from "./MobileReader";
import { Spine, coverBase } from "./Books";
import CoverArt from "./CoverArt";

export type OpenBook = { book: SpineBook | FlatBook | ScrollItem; index: number };

const ASPECT = 4 / 3; // height / width of the cover
const EASE: Bezier = [0.22, 1, 0.36, 1];
const EASE_IN_OUT: Bezier = [0.77, 0, 0.175, 1];
const NASTALIQ = { fontFamily: "'Noto Nastaliq Urdu', serif" };

type Geo = { W: number; H: number; D: number; vw: number; vh: number; wide: boolean };

function measure(spineW: number, spineH: number): Geo {
  const vw = window.innerWidth, vh = window.innerHeight;
  const H = Math.round(Math.min(660, vh * 0.82, (vw * 0.92) * ASPECT));
  const W = Math.round(H / ASPECT);
  return { W, H, D: Math.max(26, Math.round((spineW * H) / spineH)), vw, vh, wide: vw >= 820 };
}

// translate (x, y) → scale → depth → turn → tip → roll
const T = ([x, y, sc, z, ry, rx = 0, rz = 0]: number[]) =>
  `translate3d(${x}px, ${y}px, 0) scale3d(${sc}, ${sc}, ${sc}) translateZ(${z}px) rotateY(${ry}deg) rotateX(${rx}deg) rotateZ(${rz}deg)`;

/** Keyframes carrying the book from its place on the shelf to the middle of the screen. */
function flight(g: Geo, el: HTMLElement): Frame[] {
  const r = el.getBoundingClientRect();
  const dx = r.left + r.width / 2 - g.vw / 2;
  const dy = r.top + r.height / 2 - g.vh / 2;
  const end = [0, 0, 1, -g.D / 2, 0];
  if (el.classList.contains("sp")) {
    const k = r.height / g.H;
    return [
      { offset: 0, v: [dx, dy, k, -g.W / 2, 90], ease: EASE },
      // pulled toward you and tipped back, the way a book leaves a shelf
      { offset: 0.22, v: [dx, dy - 20, k, -g.W / 2 + 80, 90, -6], ease: [0.45, 0, 0.2, 1] },
      { offset: 0.65, v: [dx * 0.2, dy * 0.2 - 12, k + (1 - k) * 0.8, -g.D / 2 + 50, 36, -4, -1.2], ease: EASE },
      { offset: 1, v: end },
    ];
  }
  const k = Math.min(1, r.width / g.W);
  return [
    { offset: 0, v: [dx, dy, k, -g.D / 2, 0], ease: EASE },
    { offset: 0.4, v: [dx * 0.5, dy * 0.5 - 24, k + (1 - k) * 0.6, -g.D / 2 + 50, -12, 6, -1.5], ease: EASE },
    { offset: 1, v: end },
  ];
}

const bez = (b: Bezier) => `cubic-bezier(${b.join(", ")})`;

/** Animates a transform: the browser's own animation on a laptop (smooth), frame by frame on a phone (reliable). */
function animateTransform(
  wide: boolean,
  el: HTMLElement,
  make: (v: number[]) => string,
  frames: Frame[],
  o: { duration: number; delay?: number; ease?: Bezier },
): { finished: Promise<void>; cancel: () => void } {
  if (!wide) return tween(el, make, frames, o);
  const perFrame = frames.some((f) => f.ease);
  const a = el.animate(
    frames.map((f) => ({ offset: f.offset, transform: make(f.v), ...(perFrame && f.ease ? { easing: bez(f.ease) } : {}) })),
    { duration: o.duration, delay: o.delay ?? 0, fill: "forwards", ...(!perFrame && o.ease ? { easing: bez(o.ease) } : {}) },
  );
  return { finished: a.finished.then(() => undefined), cancel: () => a.cancel() };
}

export default function BookOpen({ open, origin, onClose }: { open: OpenBook; origin: HTMLElement; onClose: () => void }) {
  const { book: b, index } = open;
  const look = lookOf(b.tip[0], "big" in b ? !!b.big : false, coverBase(b.cover), "style" in b ? b.style : undefined);
  const [g] = useState(() => measure(look.w, look.h));
  // where the book starts, fixed once: the animator owns the transform after that
  const [startTransform] = useState(() => T(flight(measure(look.w, look.h), origin)[0].v));
  const [phase, setPhase] = useState<"in" | "closed" | "open" | "out">("in");
  const phaseRef = useRef<"in" | "closed" | "open" | "out">("in");
  const go = (p: "in" | "closed" | "open" | "out") => { phaseRef.current = p; setPhase(p); };
  const bookRef = useRef<HTMLDivElement>(null);
  const shiftRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const flyRef = useRef<{ cancel: () => void } | null>(null);
  const closing = useRef(false);
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const shift = g.wide ? g.W / 2 : 0;
  const step = g.wide ? 2 : 1; // pages that come into view with each turn: a spread, or a single page on a phone
  const [sheet, setSheet] = useState(false); // the contents, as a sheet, on a phone
  const frontZ = `translateZ(${g.D / 2}px)`;
  const i = b.info ?? {};
  const author = i.author ?? ("author" in b ? b.author : "") ?? "";

  // the book leaves its place on the shelf while it is in your hands
  useLayoutEffect(() => {
    const prev = origin.style.visibility;
    origin.style.visibility = "hidden";
    return () => { origin.style.visibility = prev; };
  }, [origin]);

  useLayoutEffect(() => {
    const book = bookRef.current!;
    if (reduce) {
      book.style.transform = T([0, 0, 1, -g.D / 2, 0]);
      go("closed");
      return;
    }
    const spine = origin.classList.contains("sp");
    const fly = animateTransform(g.wide, book, T, flight(g, origin), { duration: spine ? 860 : 680 });
    flyRef.current = fly;
    fly.finished.then(() => go("closed")).catch(() => {});
    setTimeout(() => { if (phaseRef.current === "in") go("closed"); }, (spine ? 860 : 680) + 250);
    // once, on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the book waits, closed, until you click it
  const openCover = useCallback(() => {
    if (phaseRef.current !== "closed") return;
    const cover = coverRef.current!, sh = shiftRef.current!;
    go("open");
    if (!g.wide) return; // on a phone the notes open as a scrolling page instead
    if (reduce) {
      cover.style.transform = `${frontZ} rotateY(-180deg)`;
      sh.style.transform = `translateX(${shift}px)`;
      return;
    }
    const swing = (a: number[]) => `${frontZ} rotateY(${a[0]}deg)`;
    const slide = (a: number[]) => `translateX(${a[0]}px)`;
    animateTransform(g.wide, cover, swing, [{ offset: 0, v: [0] }, { offset: 1, v: [-180] }], { duration: 760, ease: EASE_IN_OUT });
    animateTransform(g.wide, sh, slide, [{ offset: 0, v: [0] }, { offset: 1, v: [shift] }], { duration: 760, ease: EASE_IN_OUT });
  }, [frontZ, reduce, shift]);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const wasOpen = phaseRef.current === "open" && g.wide;
    go("out");
    const book = bookRef.current!, cover = coverRef.current!, sh = shiftRef.current!;
    if (reduce) return onClose();
    if (wasOpen) {
      const swing = (a: number[]) => `${frontZ} rotateY(${a[0]}deg)`;
      const slide = (a: number[]) => `translateX(${a[0]}px)`;
      animateTransform(g.wide, cover, swing, [{ offset: 0, v: [-180] }, { offset: 1, v: [0] }], { duration: 520, ease: EASE_IN_OUT });
      animateTransform(g.wide, sh, slide, [{ offset: 0, v: [shift] }, { offset: 1, v: [0] }], { duration: 520, ease: EASE_IN_OUT });
    }
    // fly back to wherever it came from, once the cover is shut
    const fly = animateTransform(
      g.wide,
      book,
      T,
      flight(measure(look.w, look.h), origin).map((k) => ({ ...k, offset: 1 - k.offset, ease: EASE })).reverse(),
      { duration: origin.classList.contains("sp") ? 740 : 580, delay: wasOpen ? 380 : 0 },
    );
    fly.finished.then(onClose).catch(onClose);
    setTimeout(onClose, (origin.classList.contains("sp") ? 740 : 580) + (wasOpen ? 380 : 0) + 400);
  }, [frontZ, look.h, look.w, onClose, origin, reduce, shift]);

  useEffect(() => {
    if (phase === "closed") bookRef.current?.focus({ preventScroll: true });
  }, [phase]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [close]);


  // ---- reading the notes inside the book ----
  // right = the page on the right-hand side (0 = the title page); the left-hand side shows the page before it (0 = the contents).
  const firstNote = i.toc?.find((e) => e.href);
  const [reading, setReading] = useState<{ entry: TocEntry; doc: NotesDoc | null; failed?: boolean } | null>(
    firstNote ? { entry: firstNote, doc: null } : null,
  );
  const [right, setRight] = useState(0);
  const [left, setLeft] = useState(0);
  const [leaf, setLeaf] = useState<{ page: number; dir: "fwd" | "back" } | null>(null);
  const [images, setImages] = useState<Record<number, string>>({});
  const leafRef = useRef<HTMLDivElement>(null);
  const flipping = useRef(false);
  const doc = reading?.doc ?? null;

  const load = useCallback((entry: TocEntry) => {
    if (!entry.href) return;
    setImages({});
    setReading({ entry, doc: null });
    openNotes(entry.href)
      .then((d) => setReading((r) => (r && r.entry === entry ? { ...r, doc: d } : r)))
      .catch(() => setReading((r) => (r && r.entry === entry ? { ...r, failed: true } : r)));
  }, []);

  // start fetching the first set of notes as soon as the book is in your hands
  useEffect(() => {
    if (g.wide && firstNote && phase === "closed") load(firstNote);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase === "closed"]);

  // draw the pages around the one you're on, ahead of time
  useEffect(() => {
    if (!doc || right < 1) return;
    for (const n of [right, right - 1, right + 1, right + 2, right + 3]) {
      if (n < 1 || n > doc.pages) continue;
      doc.render(n).then((img) => setImages((prev) => (prev[n] ? prev : { ...prev, [n]: img }))).catch(() => {});
    }
  }, [doc, right]);

  const turn = useCallback((dir: "fwd" | "back", page: number, then: () => void) => {
    flipping.current = true;
    if (reduce) { then(); flipping.current = false; return; }
    setLeaf({ page, dir });
    leafDone.current = then;
  }, [reduce]);
  const leafDone = useRef<() => void>(() => {});

  // Like a real book: a leaf has one page on its front and the next page on its back.
  // The right-hand page is always odd (1, 3, 5…); the left-hand page is the even one before it.
  const flip = useCallback((dir: "fwd" | "back") => {
    if (!reading || flipping.current || phaseRef.current !== "open") return;
    const pages = doc?.pages ?? Infinity;
    if (dir === "fwd") {
      if (right === 0) {
        // the title page turns over; its back is the contents, so the contents stay in view
        turn("fwd", 0, () => { setLeft(0); setRight(1); });
        setRight(1);
      } else if (right < pages) {
        // page `right` is on the front of the leaf, page `right + 1` on its back
        turn("fwd", right, () => setLeft(right + 1));
        setRight(right + step);
      } else {
        // the end of these notes: go on to the next set
        const list = (i.toc ?? []).filter((e) => e.href);
        const next = list[list.findIndex((e) => e === reading.entry) + 1];
        if (next) { setLeft(0); setRight(1); load(next); }
      }
    } else {
      if (right === 0) return;
      if (right === 1) {
        // back to the title page
        turn("back", 0, () => { setRight(0); setLeft(0); });
      } else {
        // the leaf comes back from the left: its back is the page you were reading on the left
        turn("back", right - step, () => setRight(right - step));
        setLeft(Math.max(0, right - step - 1));
      }
    }
  }, [doc, i.toc, load, reading, right, step, turn]);

  // the turning leaf: hinged on the spine, it carries one page across
  useLayoutEffect(() => {
    const el = leafRef.current;
    if (!leaf || !el) return;
    const z = `translateZ(${g.D / 2 + 1}px)`;
    const [from, to] = leaf.dir === "fwd" ? [0, -180] : [-180, 0];
    const a = animateTransform(g.wide, el, (v) => `${z} rotateY(${v[0]}deg)`, [{ offset: 0, v: [from] }, { offset: 1, v: [to] }], { duration: 780, ease: EASE_IN_OUT });
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      leafDone.current();
      setLeaf(null);
      flipping.current = false;
    };
    a.finished.then(done).catch(done);
    setTimeout(done, 1150);
  }, [leaf, g.D]);

  // back to the title page, from anywhere
  const toFront = () => {
    if (flipping.current) return;
    setRight(0);
    setLeft(0);
  };

  // jump to the spread whose right-hand page is `r` (0 = the title page)
  const goTo = (r: number) => {
    if (flipping.current || r === right) return;
    setRight(r);
    setLeft(r <= 1 ? 0 : r - 1);
  };
  const spreads = doc
    ? g.wide
      ? Array.from({ length: Math.ceil(doc.pages / 2) + 1 }, (_, k) => 2 * k + 1).filter((r) => r - 1 <= doc.pages)
      : Array.from({ length: doc.pages }, (_, k) => k + 1)
    : [];

  useEffect(() => {
    if (!reading) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === "SELECT") return;
      if (e.key === "ArrowRight") { e.preventDefault(); flip("fwd"); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); flip("back"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reading, flip]);

  // clicking a chapter in the contents: jump straight to it
  const startReading = (entry: TocEntry) => {
    if (flipping.current) return;
    setSheet(false);
    if (right === 0) {
      turn("fwd", 0, () => { setLeft(0); setRight(1); });
      setRight(1);
    } else {
      setLeft(0);
      setRight(1);
    }
    load(entry);
  };

  const detailsPage = (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 py-10 text-center">
                  <span className="text-xs tracking-[0.4em]" style={{ color: look.color }}>❖ ✦ ❖</span>
                  {i.ar && <h2 className="text-3xl leading-[1.8]" style={{ ...NASTALIQ, color: "#2f2012" }}>{i.ar}</h2>}
                  <h3 className="font-headline-md text-lg tracking-[0.12em] uppercase" dangerouslySetInnerHTML={{ __html: i.title ?? b.tip[0] }} />
                  <div className="h-px w-16" style={{ background: look.color, opacity: 0.5 }} />
                  <p className="font-serif text-base">{author}</p>
                  {i.authorAr && <p className="text-sm" style={{ ...NASTALIQ, lineHeight: 1.9 }}>{i.authorAr}</p>}
                  {i.subject && <p className="font-serif text-sm italic opacity-80 max-w-[17rem]">“{i.subject}”</p>}
                  {i.guide && <GuideButton href={i.guide} color={look.color} />}
                </div>
  );
  const tocPage = (
    <div className="flex h-full flex-col px-7 pb-6 pt-8" style={{ color: "#3a2a18" }}>
      <p className="text-center text-[10px] uppercase tracking-[0.4em] opacity-70">Contents</p>
      <span className="mx-auto mt-3 mb-3 h-px w-12 opacity-40" style={{ background: "#3a2a18" }} />
      <ol className="ob-toc min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-2 font-serif text-[13px] leading-snug">
        {(i.toc ?? []).map((e, k) => (
          <li key={k} className="flex gap-3">
            <span className="w-8 shrink-0 text-right tabular-nums opacity-55">{e.n}</span>
            {e.href ? (
              <span className="flex-1">
                <button type="button" onClick={() => startReading(e)} className="text-left underline decoration-transparent underline-offset-2 transition hover:decoration-current" style={{ fontWeight: right > 0 && reading?.entry === e ? 700 : undefined }}>
                  {e.title}
                </button>
                <a href={e.href} target="_blank" rel="noopener noreferrer" aria-label="Open the PDF on GitHub" className="ml-2 opacity-40 hover:opacity-80">↗</a>
              </span>
            ) : (
              <span className="opacity-60">{e.title}</span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
  // the first page of every book
  const bismillahPage = (
    <div className="flex h-full flex-col items-center justify-center gap-5 px-6 text-center" style={{ color: "#3a2a18" }}>
      <span className="text-xs tracking-[0.5em] opacity-70">❖ ✦ ❖</span>
      <p
        dir="rtl"
        lang="ar"
        className="text-[2.1rem] leading-[2.3]"
        style={{ ...NASTALIQ, textShadow: "0 0 .6px rgba(58,42,24,.5)" }}
      >
        بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
      </p>
      <span className="h-px w-16 opacity-40" style={{ background: "#3a2a18" }} />
    </div>
  );
  // the left-hand page: the Bismillah, until the title page has been turned; then the contents (if the book has notes)
  const leftPage = reading && right > 0 && leaf?.page !== 0 ? tocPage : bismillahPage;

  const notesPage = (n: number) => (
    <div className="absolute inset-0">
      {doc && n > doc.pages ? null : images[n] ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={images[n]} alt={`Notes, page ${n}`} draggable={false} className="absolute select-none" style={{ inset: 16, width: "calc(100% - 32px)", height: "calc(100% - 32px)", objectFit: "contain", mixBlendMode: "multiply" }} />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-xs uppercase tracking-[0.3em] opacity-50">…</span>
      )}
      {!(doc && n > doc.pages) && <span className="absolute bottom-2 left-0 right-0 text-center text-[10px] tracking-[0.3em] opacity-50">{n}</span>}
    </div>
  );

  const { W, H, D } = g;

  return createPortal(
    <div className="ob-stage" data-phase={phase} role="dialog" aria-modal="true" aria-label={i.title ?? b.tip[0]}>
      <div className="ob-backdrop" onClick={close} />
      <div className="ob-world">
        <div ref={shiftRef} className="ob-shift">
          <div
            ref={bookRef}
            className="ob-book"
            data-phase={phase}
            role="button"
            tabIndex={0}
            aria-label={phase === "open" ? undefined : `Open ${i.title ?? b.tip[0]}`}
            onClick={openCover}
            onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openCover(); } }}
            style={{ width: W, height: H, marginLeft: -W / 2, marginTop: -H / 2, transform: startTransform, visibility: !g.wide && phase === "open" ? "hidden" : undefined }}
          >
            {/* back board, spine, and the edges of the pages */}
            <div className="ob-face" style={{ background: look.color, transform: `rotateY(180deg) translateZ(${D / 2}px)`, boxShadow: "0 28px 46px -6px rgba(0,0,0,.5)" }} />
            <div className="ob-face" style={{ width: D, left: (W - D) / 2, transform: `rotateY(-90deg) translateZ(${W / 2}px)`, overflow: "hidden" }}>
              <div style={{ transform: `scale(${D / look.w}, ${H / look.h})`, transformOrigin: "0 0", width: look.w, height: look.h }}>
                {"title" in b && "bandH" in b ? <Spine book={b as SpineBook} look={look} /> : <div style={{ width: look.w, height: look.h, background: look.color }} />}
              </div>
            </div>
            <div className="ob-face ob-edge" style={{ width: D - 6, height: H - 8, top: 4, left: (W - D + 6) / 2, transform: `rotateY(90deg) translateZ(${W / 2 - 4}px)` }} />
            <div className="ob-face ob-edge ob-edge-h" style={{ width: W - 6, height: D - 6, left: 2, top: (H - D + 6) / 2, transform: `rotateX(90deg) translateZ(${H / 2 - 4}px)` }} />
            <div className="ob-face ob-edge ob-edge-h" style={{ width: W - 6, height: D - 6, left: 2, top: (H - D + 6) / 2, transform: `rotateX(-90deg) translateZ(${H / 2 - 4}px)` }} />

            {/* inside of the back board, then the first page */}
            <div className="ob-face" style={{ background: look.color, transform: `translateZ(${D / 2 - 6}px)` }} />
            <div
              className="ob-face parchment gutter-l"
              style={{ width: W - 9, height: H - 12, top: 6, left: 1, transform: `translateZ(${D / 2 - 2}px)`, cursor: reading ? "pointer" : undefined }}
              onClick={reading ? () => flip("fwd") : undefined}
            >
              {right === 0 ? (
                detailsPage
              ) : reading?.failed ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center font-serif text-sm">
                  <p>These notes couldn’t be loaded.</p>
                  <a href={reading.entry.href} target="_blank" rel="noopener noreferrer" className="underline" onClick={(e) => e.stopPropagation()}>Open on GitHub ↗</a>
                </div>
              ) : (
                notesPage(right)
              )}
            </div>

            {/* the leaf that turns */}
            {leaf && (
              <div ref={leafRef} className="ob-leaf" style={{ width: W - 9, height: H - 12, top: 6, left: 1, transform: `translateZ(${D / 2 + 1}px) rotateY(${leaf.dir === "fwd" ? 0 : -180}deg)` }}>
                <div className="ob-face parchment gutter-l">{leaf.page === 0 ? detailsPage : notesPage(leaf.page)}</div>
                <div className="ob-face parchment gutter-r" style={{ transform: "rotateY(180deg)" }}>{leaf.page === 0 ? tocPage : notesPage(leaf.page + 1)}</div>
              </div>
            )}

            {/* front board: the cover outside, a bookplate inside */}
            <div ref={coverRef} className="ob-cover" style={{ transform: `${frontZ} rotateY(0deg)` }}>
              <div className="ob-face"><CoverArt book={b} look={look} /></div>
              <div className="ob-face" style={{ background: look.color, transform: "rotateY(180deg)" }}>
                <div className="parchment gutter-r absolute" style={{ inset: 7, cursor: reading && right > 0 ? "pointer" : undefined }}
                  onClick={reading && right > 0 ? (e) => { if (!(e.target as HTMLElement).closest("a, button")) flip("back"); } : undefined}>
                  {left > 0 ? notesPage(left) : leftPage}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      {!g.wide && phase === "open" && (
        <MobileReader title={i.title ?? b.tip[0]} info={i} author={author} color={look.color} />
      )}
      {g.wide && reading && phase === "open" && (
        <div className="ob-bar">
          <button type="button" onClick={toFront} disabled={right === 0}>Contents</button>
          <button type="button" onClick={() => flip("back")} disabled={right === 0} aria-label="Previous page">‹</button>
<select
            className="ob-sel"
            aria-label="Jump to a page"
            value={right}
            disabled={!doc}
            onChange={(e) => goTo(Number(e.target.value))}
          >
            <option value={0}>Title page</option>
            {doc ? (
              spreads.map((r) => (
                <option key={r} value={r}>
                  {!g.wide || r === 1 ? `Page ${r} / ${doc.pages}` : `Pages ${r - 1}–${Math.min(r, doc.pages)} / ${doc.pages}`}
                </option>
              ))
            ) : (
              <option value={right}>…</option>
            )}
          </select>
          <button type="button" onClick={() => flip("fwd")} aria-label="Next page">›</button>
        </div>
      )}
      <button ref={closeRef} type="button" onClick={close} aria-label="Close" className="ob-x">✕</button>
    </div>,
    document.body,
  );
}
