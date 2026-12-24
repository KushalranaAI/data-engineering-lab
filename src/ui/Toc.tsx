import { useEffect, useState, type RefObject } from "react";

/** The lesson's own h2 headings, in page order. Looked up on every use, because Markdown can re-create them. */
const headings = (root: HTMLElement | null) => [...(root?.querySelectorAll<HTMLElement>(".lesson-col > .prose > h2") ?? [])];

/**
 * "On this page": the lesson's sections beside the text, with the one in view marked. Shown from 1100px (styles.css).
 * `scroller` is the element that scrolls (the page, not the window); `of` changes when the lesson does.
 */
export function Toc({ scroller, of }: { scroller: RefObject<HTMLElement | null>; of: string }) {
  const [titles, setTitles] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    setTitles(headings(el).map((h) => h.textContent ?? ""));
    const onScroll = () => {
      const line = el.getBoundingClientRect().top + 120;
      setActive(Math.max(0, headings(el).findLastIndex((h) => h.getBoundingClientRect().top < line)));
    };
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [scroller, of]);
  if (titles.length < 3) return null;
  return (
    <nav className="toc" aria-label="On this page">
      <p>On this page</p>
      <ol>
        {titles.map((title, i) => (
          <li key={i}>
            <button type="button" aria-current={i === active ? "location" : undefined} onClick={() => headings(scroller.current)[i]?.scrollIntoView()}>
              {title}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
