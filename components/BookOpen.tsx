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
const BISMILLAH = "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ";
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
  // The book is a row of spreads. Spread 0 is the title page and the contents; spread k shows pages 2k-1 and 2k of the
  // notes you picked. The two sides are kept apart because, while a leaf turns, each side already shows what is under it.
  const hasNotes = !!i.toc?.some((e) => e.href);
  const [reading, setReading] = useState<{ entry: TocEntry; doc: NotesDoc | null; failed?: boolean } | null>(null);
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState(0);
  const [leaf, setLeaf] = useState<{ front: number; back: number; dir: "fwd" | "back" } | null>(null);
  const [images, setImages] = useState<Record<number, string>>({});
  const leafRef = useRef<HTMLDivElement>(null);
  const leafDone = useRef<() => void>(() => {});
  const flipping = useRef(false);
  const tocScroll = useRef(0); // the contents reopen where you left them
  const docs = useRef(new Map<string, Promise<NotesDoc>>());
  const doc = reading?.doc ?? null;
  const last = doc ? Math.ceil(doc.pages / 2) : 1; // the last spread of these notes

  const fetchNotes = useCallback((href: string) => {
    let d = docs.current.get(href);
    if (!d) {
      d = openNotes(href);
      docs.current.set(href, d);
      d.catch(() => docs.current.delete(href)); // a failed download can be tried again
    }
    return d;
  }, []);

  // draw the pages around the ones you're on, ahead of time
  useEffect(() => {
    if (!doc || right < 1) return;
    let live = true; // pages of notes you have since left must not land in the next ones
    for (let n = Math.max(1, 2 * right - 3); n <= Math.min(doc.pages, 2 * right + 2); n++) {
      doc.render(n).then((img) => { if (live) setImages((prev) => (prev[n] ? prev : { ...prev, [n]: img })); }).catch(() => {});
    }
    return () => { live = false; };
  }, [doc, right]);

  // Turn one leaf from the spread you're on to spread `to`, however far away it is.
  const turnTo = useCallback((to: number) => {
    if (flipping.current || phaseRef.current !== "open" || to === right) return;
    if (reduce) { setLeft(to); setRight(to); return; }
    flipping.current = true;
    if (to > right) {
      leafDone.current = () => setLeft(to);
      setLeaf({ front: right, back: to, dir: "fwd" });
      setRight(to);
    } else {
      leafDone.current = () => setRight(to);
      setLeaf({ front: to, back: right, dir: "back" });
      setLeft(to);
    }
  }, [reduce, right]);

  const next = useCallback(() => { if (right > 0 && right < last) turnTo(right + 1); }, [last, right, turnTo]);
  const prev = useCallback(() => { if (right > 0) turnTo(right - 1); }, [right, turnTo]);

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
  }, [leaf, g.D, g.wide]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev]);

  // picking notes from the contents turns the page to them
  const pick = (entry: TocEntry) => {
    if (!entry.href || flipping.current || phaseRef.current !== "open") return;
    setImages({});
    setReading({ entry, doc: null });
    fetchNotes(entry.href)
      .then((d) => setReading((r) => (r && r.entry === entry ? { ...r, doc: d } : r)))
      .catch(() => setReading((r) => (r && r.entry === entry ? { ...r, failed: true } : r)));
    turnTo(1);
  };

  const detailsPage = (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 py-10 text-center">
                  {hasNotes && <p dir="rtl" lang="ar" className="mb-2 text-xl leading-[2.3]" style={{ ...NASTALIQ, textShadow: "0 0 .6px rgba(58,42,24,.5)" }}>{BISMILLAH}</p>}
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
      <ol
        ref={(el) => { if (el) el.scrollTop = tocScroll.current; }}
        onScroll={(e) => { tocScroll.current = e.currentTarget.scrollTop; }}
        className="ob-toc min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-2 font-serif text-[13px] leading-snug">
        {(i.toc ?? []).map((e, k) => (
          <li key={k} className="flex gap-3">
            <span className="w-8 shrink-0 text-right tabular-nums opacity-55">{e.n}</span>
            {e.href ? (
              <span className="flex-1">
                <button type="button" onClick={() => pick(e)} onPointerEnter={() => { fetchNotes(e.href!).catch(() => {}); }} className="text-left underline decoration-transparent underline-offset-2 transition hover:decoration-current" style={{ fontWeight: reading?.entry === e ? 700 : undefined }}>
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
  // the first page of a book without notes (with notes, it heads the title page)
  const bismillahPage = (
    <div className="flex h-full flex-col items-center justify-center gap-5 px-6 text-center" style={{ color: "#3a2a18" }}>
      <span className="text-xs tracking-[0.5em] opacity-70">❖ ✦ ❖</span>
      <p
        dir="rtl"
        lang="ar"
        className="text-[2.1rem] leading-[2.3]"
        style={{ ...NASTALIQ, textShadow: "0 0 .6px rgba(58,42,24,.5)" }}
      >
        {BISMILLAH}
      </p>
      <span className="h-px w-16 opacity-40" style={{ background: "#3a2a18" }} />
    </div>
  );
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

  const failedPage = (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center font-serif text-sm">
      <p>These notes couldn’t be loaded.</p>
      <a href={reading?.entry.href} target="_blank" rel="noopener noreferrer" className="underline">Open on GitHub ↗</a>
    </div>
  );
  const leftOf = (k: number) => (k === 0 ? (hasNotes ? detailsPage : bismillahPage) : reading?.failed ? failedPage : notesPage(2 * k - 1));
  const rightOf = (k: number) => (k === 0 ? (hasNotes ? tocPage : detailsPage) : reading?.failed ? null : notesPage(2 * k));
  // clicking a page turns it, unless the click was on a link
  const onPage = (turnPage: () => void) => (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest("a, button")) turnPage(); };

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
              style={{ width: W - 9, height: H - 12, top: 6, left: 1, transform: `translateZ(${D / 2 - 2}px)`, cursor: right > 0 && right < last ? "pointer" : undefined }}
              onClick={onPage(next)}
            >
              {rightOf(right)}
            </div>

            {/* the leaf that turns */}
            {leaf && (
              <div ref={leafRef} className="ob-leaf" style={{ width: W - 9, height: H - 12, top: 6, left: 1, transform: `translateZ(${D / 2 + 1}px) rotateY(${leaf.dir === "fwd" ? 0 : -180}deg)` }}>
                <div className="ob-face parchment gutter-l">{rightOf(leaf.front)}</div>
                <div className="ob-face parchment gutter-r" style={{ transform: "rotateY(180deg)" }}>{leftOf(leaf.back)}</div>
              </div>
            )}

            {/* front board: the cover outside, a bookplate inside */}
            <div ref={coverRef} className="ob-cover" style={{ transform: `${frontZ} rotateY(0deg)` }}>
              {/* once it is open, the hidden cover must not catch clicks meant for the page on its back */}
              <div className="ob-face" style={{ pointerEvents: phase === "open" ? "none" : undefined }}><CoverArt book={b} look={look} /></div>
              <div className="ob-face" style={{ background: look.color, transform: "rotateY(180deg)" }}>
                <div className="parchment gutter-r absolute" style={{ inset: 7, cursor: right > 0 ? "pointer" : undefined }} onClick={onPage(prev)}>
                  {leftOf(left)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      {!g.wide && phase === "open" && (
        <MobileReader title={i.title ?? b.tip[0]} info={i} author={author} color={look.color} />
      )}
      {g.wide && reading && right > 0 && phase === "open" && (
        <div className="ob-bar">
          <button type="button" onClick={() => turnTo(0)}>← Contents</button>
          <span className="ob-now">{reading.entry.title}</span>
          <button type="button" onClick={prev} aria-label="Previous page">‹</button>
          <button type="button" onClick={next} disabled={right >= last} aria-label="Next page">›</button>
        </div>
      )}
      <button ref={closeRef} type="button" onClick={close} aria-label="Close" className="ob-x">✕</button>
    </div>,
    document.body,
  );
}
