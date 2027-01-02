"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { FlatBook, ScrollItem, Shelf, SpineBook } from "@/data/bookcase";
import { lookOf } from "@/lib/look";
import { FlatBookView, SpineBookView, coverBase } from "./Books";
import BookOpen, { type OpenBook } from "./BookOpen";
import ScrollBoxes, { BOX_W, PER_BOX } from "./Scrolls";
import ScrollOpen from "./ScrollOpen";

const GAP = 2; // px between books
const PAD = 56; // horizontal padding inside a shelf row
const PILE_W = 180; // the horizontal books lie in a pile this wide, at the end of its group

const widthOf = (b: SpineBook) => lookOf(b.tip[0], !!b.big, coverBase(b.cover), b.style).w;

type Group = { books: SpineBook[]; flats: FlatBook[]; scrolls: ScrollItem[] };

/** Gathers the subjects that share a shelf (`row:` in the shelf file). Without one, a subject follows the one before it. */
function groupsOf(shelves: Shelf[]): Group[] {
  const groups = new Map<number, Group>();
  let row = 1;
  for (const s of shelves) {
    row = s.row ?? row;
    const g = groups.get(row) ?? { books: [], flats: [], scrolls: [] };
    g.books.push(...s.books);
    g.flats.push(...(s.stack ?? []));
    g.scrolls.push(...(s.scrolls ?? []));
    groups.set(row, g);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, g]) => g)
    .filter((g) => g.books.length || g.flats.length || g.scrolls.length);
}

/** Fills each shelf before starting the next. `end` is the room the last shelf needs after its books
 *  (the scroll boxes and the pile of horizontal books). */
function pack(books: SpineBook[], avail: number, end: number): SpineBook[][] {
  const rows: SpineBook[][] = [[]];
  let used = 0;
  for (const b of books) {
    const w = widthOf(b) + GAP;
    const row = rows[rows.length - 1];
    if (row.length && used + w > avail) {
      rows.push([b]);
      used = w;
    } else {
      row.push(b);
      used += w;
    }
  }
  // the scroll boxes and the pile need room at the end of the last shelf, or a shelf of their own
  if (end > 0 && used + end > avail && rows[rows.length - 1].length) rows.push([]);
  return rows;
}

export default function Bookcase({ shelves }: { shelves: Record<string, Shelf> }) {
  const [open, setOpen] = useState<{ open: OpenBook; origin: HTMLElement } | null>(null);
  const [openScroll, setOpenScroll] = useState<{ scroll: ScrollItem; origin: HTMLElement } | null>(null);
  const [avail, setAvail] = useState(1000);
  const boxRef = useRef<HTMLDivElement>(null);

  // measure how much room a shelf has, and keep it up to date
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      setAvail(Math.max(160, el.clientWidth - PAD));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const all = Object.values(shelves);
  const groups = groupsOf(all);
  const everything: (SpineBook | FlatBook | ScrollItem)[] = groups.flatMap((g) => [...g.books, ...g.scrolls, ...g.flats]);
  // each group starts a new shelf, and takes more than one if it doesn't fit; its scrolls and pile go at its end
  const rows = groups.flatMap(({ books, flats, scrolls }) => {
    const boxes = Math.ceil(scrolls.length / PER_BOX);
    const end = (flats.length ? PILE_W : 0) + (boxes ? boxes * (BOX_W + 8) + 16 : 0);
    const packed = pack(books, avail, end);
    return packed.map((row, k): Group => (k === packed.length - 1 ? { books: row, flats, scrolls } : { books: row, flats: [], scrolls: [] }));
  });

  const show = (b: SpineBook | FlatBook | ScrollItem, origin: HTMLElement) =>
    setOpen({ open: { book: b, index: everything.indexOf(b) }, origin });

  return (
    <>
      <div ref={boxRef}>
        {rows.map(({ books, flats, scrolls }, i) => (
          <section key={i} className={i === rows.length - 1 ? "" : "mb-2"}>
            <div className="sh-row">
              {books.map((b) => <SpineBookView key={b.tip[0]} book={b} onOpen={(el) => show(b, el)} />)}
              {scrolls.length > 0 && <ScrollBoxes scrolls={scrolls} onOpen={(s, el) => setOpenScroll({ scroll: s, origin: el })} />}
              {flats.length > 0 && (
                <div className="ml-auto flex flex-col justify-end items-center flex-shrink-0">
                  {flats.map((b) => <FlatBookView key={b.tip[0]} book={b} onOpen={(el) => show(b, el)} />)}
                </div>
              )}
            </div>
            <div className="sh-plank" />
          </section>
        ))}
      </div>
      {open && <BookOpen open={open.open} origin={open.origin} onClose={() => setOpen(null)} />}
      {/* scrolls unroll instead of opening like a book */}
      {openScroll && <ScrollOpen scroll={openScroll.scroll} origin={openScroll.origin} onClose={() => setOpenScroll(null)} />}
    </>
  );
}
