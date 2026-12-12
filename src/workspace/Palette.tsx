import { KINDS, PALETTE, type NodeKind } from "../engine";
import { useWorkspace } from "../state/workspace";
import { KindIcon } from "../ui/icons";

/** The component rail: click to add, or drag onto the canvas. */
export function Palette({ kinds = PALETTE }: { kinds?: NodeKind[] }) {
  const addNode = useWorkspace((s) => s.addNode);
  return (
    <nav className="rail" aria-label="Components">
      <span className="rail-title">Add</span>
      {kinds.map((k) => {
        const spec = KINDS[k];
        return (
          <button
            key={k}
            className="rail-item"
            draggable
            onDragStart={(e) => e.dataTransfer.setData("application/x-node-kind", k)}
            onClick={() => addNode(k)}
            title={`${spec.label}\n${spec.blurb}\nBest for: ${spec.bestFor[0]}`}
            aria-label={spec.label}
          >
            <KindIcon kind={k} size={16} />
            <span>{spec.short}</span>
          </button>
        );
      })}
    </nav>
  );
}
