import { ArrowLeft, ArrowRight, Check, CircleCheck, Clock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useChatSource } from "../chat/store";
import { cuesFromMarkdown } from "../design/world.js";
import { LESSONS, lessonBySlug } from "../lessons";
import { loadProgress, updateProgress } from "../progress";
import { SIMS } from "../sims";
import { SimView } from "../sims/SimView";
import { LessonMarkdown } from "../ui/LessonMarkdown";
import { Toc } from "../ui/Toc";

/** The path: one food order, followed chapter by chapter from the app database to a dashboard. */
export function LearnPage() {
  const done = loadProgress().lessonsDone ?? [];
  const next = LESSONS.find((l) => !done.includes(l.slug));
  return (
    <div className="page learn-page">
      <header className="tools-head">
        <h1>The path</h1>
        <p className="lead">
          One continuous story: a single food order on QuickBite, followed from the row the app saves to the number on a dashboard. Each lesson answers one question and links into the sandbox, a simulation or real SQL.
        </p>
        {next && (
          <Link className="btn primary" to={`/learn/${next.slug}`}>
            {done.length ? "Continue" : "Start"} with chapter {next.chapter}: {next.title} <ArrowRight size={16} />
          </Link>
        )}
      </header>
      <ol className="lesson-list">
        {LESSONS.map((l) => (
          <li key={l.slug}>
            <Link to={`/learn/${l.slug}`} className={`card lesson-row${done.includes(l.slug) ? " done" : ""}`}>
              <span className="lesson-num">{done.includes(l.slug) ? <Check size={16} strokeWidth={3} /> : l.chapter}</span>
              <span className="grow">
                <b>{l.title}</b>
                <span>{l.question}</span>
              </span>
              <span className="lesson-min"><Clock size={13} /> {l.minutes} min</span>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function LessonPage() {
  const { slug } = useParams();
  const lesson = lessonBySlug(slug);
  const [done, setDone] = useState<string[]>(() => loadProgress().lessonsDone ?? []);
  const scroller = useRef<HTMLElement>(null);
  // the page scrolls, not the window. Braces matter: newer Chrome returns a Promise from scrollTo, and an effect may only return a cleanup function
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [slug]);
  useChatSource("lesson", {
    label: lesson ? `Lesson ${lesson.chapter} · ${lesson.title}` : "Lesson",
    suggestions: ["Explain this lesson's main idea with a different example", "Quiz me on this lesson", "What would an interviewer ask about this?"],
    build: () => (lesson ? { lesson: lesson.title, question: lesson.question, inOneLine: lesson.oneLine, text: lesson.body } : {}),
  });
  if (!lesson)
    return (
      <div className="page">
        <p className="hint">No such lesson. <Link to="/learn">Back to the path</Link>.</p>
      </div>
    );
  const i = LESSONS.indexOf(lesson);
  const prev = LESSONS[i - 1];
  const next = LESSONS[i + 1];
  const isDone = done.includes(lesson.slug);
  const recall = cuesFromMarkdown(lesson.body);
  // "Revise in 60 seconds" is the answer to the recall card, so that one section waits behind it (Practice and Next stay in place).
  const revise = lesson.body.match(/^## Revise in 60 seconds.*\n([\s\S]*?)(?=^## |(?![\s\S]))/m);
  const toggle = () => {
    const list = isDone ? done.filter((s) => s !== lesson.slug) : [...done, lesson.slug];
    setDone(list);
    updateProgress((p) => (p.lessonsDone = list));
  };
  return (
    <article className="page lesson" ref={scroller}>
      <div className="lesson-layout">
        <div className="lesson-col">
          <header className="lesson-head">
            <Link to="/learn" className="lesson-back"><ArrowLeft size={14} /> Lessons</Link>
            <p className="eyebrow">Chapter {lesson.chapter} · {lesson.minutes} min read</p>
            <h1>{lesson.title}</h1>
            <p className="lead">{lesson.question}</p>
            <p className="lesson-oneline"><span className="tag">In one line</span>{lesson.oneLine}</p>
          </header>
          <kr-guide className="kr-announce" />
          <LessonMarkdown>{revise ? lesson.body.replace(revise[0], "") : lesson.body}</LessonMarkdown>
          <kr-recall world="dataeng" lesson-id={lesson.slug} title={lesson.title} href={`#/learn/${lesson.slug}`} cues={JSON.stringify(recall.cues)} qa={JSON.stringify(recall.qa)} />
          {revise && (
            <details className="takeaways">
              <summary>Revise in 60 seconds (open after you have tried)</summary>
              <LessonMarkdown>{revise[1]}</LessonMarkdown>
            </details>
          )}
          <footer className="lesson-foot">
            <button className={`btn${isDone ? "" : " primary"}`} onClick={toggle}>
              <CircleCheck size={16} /> {isDone ? "Marked as done" : "Mark as done"}
            </button>
            <span className="grow" />
            {prev && <Link className="btn ghost" to={`/learn/${prev.slug}`}><ArrowLeft size={15} /> {prev.title}</Link>}
            {next && <Link className="btn" to={`/learn/${next.slug}`}>{next.title} <ArrowRight size={15} /></Link>}
          </footer>
        </div>
        <Toc scroller={scroller} of={lesson.slug} />
      </div>
    </article>
  );
}

/** Every focused simulation on one page, in chapter order. */
export function SimsPage() {
  return (
    <div className="page sims-page">
      <header className="tools-head">
        <h1>Simulations</h1>
        <p className="lead">{SIMS.length} small experiments, one idea each. Move a slider and the arithmetic re-runs. Each one also sits inside the lesson that explains it.</p>
      </header>
      {SIMS.map((s) => {
        const lesson = LESSONS.find((l) => l.chapter === s.chapter);
        return (
          <div key={s.id} id={s.id}>
            <SimView sim={s} />
            {lesson && <p className="sim-lesson">From <Link to={`/learn/${lesson.slug}`}>chapter {lesson.chapter}: {lesson.title}</Link></p>}
          </div>
        );
      })}
    </div>
  );
}
