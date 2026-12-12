import { ArrowRight } from "lucide-react";
import { isValidElement, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import rehypeRaw from "rehype-raw";
import remarkGfm from "remark-gfm";
import { parseFlow } from "../lessons";
import { SimEmbed } from "../sims/SimView";
import { SqlBlock } from "../sql/SqlRunner";

/** A ```flow block: lanes of boxes joined by arrows. Wraps on narrow screens. */
function FlowDiagram({ src }: { src: string }) {
  const flow = parseFlow(src);
  return (
    <figure className="flow">
      {flow.lanes.map((lane, i) => (
        <div key={i} className="flow-lane">
          {lane.label && <span className="flow-label">{lane.label}</span>}
          <div className="flow-boxes">
            {lane.boxes.map((b, j) => (
              <span key={j} className="flow-step">
                {j > 0 && <ArrowRight size={15} className="flow-arrow" aria-hidden />}
                <span className="flow-box">
                  <b>{b.title}</b>
                  {b.note && <small>{b.note}</small>}
                </span>
              </span>
            ))}
          </div>
        </div>
      ))}
      {flow.title && <figcaption>{flow.title}</figcaption>}
    </figure>
  );
}

const text = (node: ReactNode): string => (typeof node === "string" ? node : Array.isArray(node) ? node.map(text).join("") : isValidElement<{ children?: ReactNode }>(node) ? text(node.props.children) : "");

/**
 * Lesson Markdown with three interactive fences: ```sim (a simulator), ```flow (a diagram) and ```sql run (a
 * runnable query). `sql run` is rewritten to the language `sqlrun` first, because the info string after the first
 * word does not survive raw-HTML processing.
 */
export function LessonMarkdown({ children }: { children: string }) {
  return (
    <div className="prose lesson-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        components={{
          pre({ children: kids }) {
            const code = Array.isArray(kids) ? kids[0] : kids;
            if (isValidElement<{ className?: string; children?: ReactNode }>(code)) {
              const lang = /language-(\w+)/.exec(code.props.className ?? "")?.[1];
              const body = text(code.props.children).replace(/\n$/, "");
              if (lang === "sim") return <SimEmbed id={body} />;
              if (lang === "flow") return <FlowDiagram src={body} />;
              if (lang === "sqlrun") return <SqlBlock code={body} />;
            }
            return <pre>{kids}</pre>;
          },
          a({ href, children: kids }) {
            const inApp = href?.startsWith("#/");
            return (
              <a href={href} className={inApp ? "lesson-link" : undefined} {...(inApp ? {} : { target: "_blank", rel: "noreferrer" })}>
                {kids}
                {inApp && <ArrowRight size={13} />}
              </a>
            );
          },
          table: ({ children: kids }) => <div className="table-wrap"><table>{kids}</table></div>,
        }}
      >
        {children.replace(/^```sql run[ \t]*$/gm, "```sqlrun")}
      </ReactMarkdown>
    </div>
  );
}
