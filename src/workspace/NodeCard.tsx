import { Handle, Position, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import { CAN_SEND_TO, KINDS, fmtAge, fmtNum, fmtUsd, nodeTitle, subtitleOf } from "../engine";
import { useWorkspace } from "../state/workspace";
import { KindIcon } from "../ui/icons";
import { useSim, utilColor } from "./sim";

const SOURCES = ["oltp", "events", "airflow"];
/** streaming components are sized for the busiest moment, not the daily average */
const PEAK = ["oltp", "events", "cdc", "kafka", "flink", "redis"];

function NodeCardImpl({ id, selected }: NodeProps) {
  const nodes = useWorkspace((s) => s.graph.nodes);
  const detailed = useWorkspace((s) => s.detailed);
  const n = nodes.find((x) => x.id === id);
  const sim = useSim();
  if (!n) return null;
  const r = sim.nodes[id];
  const util = r?.util ?? 0;
  const worst = sim.issues.find((i) => i.nodeId === id && i.severity === "bad");
  const source = SOURCES.includes(n.kind);
  return (
    <div className={`node${selected ? " selected" : ""}${util >= 1 || worst ? " overloaded" : util >= 0.85 ? " hot" : ""}${detailed ? " detailed" : ""}`} style={{ ["--kind" as string]: KINDS[n.kind].color }}>
      {!source && <Handle type="target" position={Position.Left} />}
      <div className="node-head">
        <KindIcon kind={n.kind} size={15} />
        <div className="node-name">
          <span className="node-title">{nodeTitle(n, nodes)}</span>
          <span className="node-sub">{subtitleOf(n)}</span>
        </div>
      </div>
      <div className="node-load">
        <span>
          {n.kind === "airflow" ? <span className="muted">{r?.note}</span> : n.kind === "bi" ? <><b>{r ? fmtAge(r.lagSec) : "-"}</b> <span className="muted">old</span></> : <><b>{fmtNum(r?.load ?? 0)}</b> <span className="muted">{PEAK.includes(n.kind) ? "rows/s at peak" : "rows/s"}</span></>}
        </span>
        {util > 0 && <b className="util-num" style={{ color: utilColor(util) }}>{Math.round(util * 100)}%</b>}
      </div>
      {util > 0 && (
        <div className="bar">
          <div style={{ width: `${Math.min(100, util * 100)}%`, background: utilColor(util) }} />
        </div>
      )}
      {detailed && r && (
        <div className="node-foot">
          <span>{r.note ?? ""}</span>
          <span>{r.usd >= 0.5 ? `${fmtUsd(r.usd)}/mo` : ""}</span>
        </div>
      )}
      {worst && <div className="node-alert">{worst.text.length > 64 ? `${worst.text.slice(0, 62)}…` : worst.text}</div>}
      {CAN_SEND_TO[n.kind].length > 0 && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

export const NodeCard = memo(NodeCardImpl);
