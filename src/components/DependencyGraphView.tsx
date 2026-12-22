import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Filter,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { STATUS_META, type Subject } from '../types';
import { getDependencyChain } from '../utils/graph';

interface DependencyGraphViewProps {
  subjects: Subject[];
  focusedSubjectId: string | null;
  onFocusSubjectChange: (id: string | null) => void;
  onOpenSubjectDrawer: (subject: Subject) => void;
  onOpenSubjectNotes?: (subject: Subject) => void;
  notesCounts?: Map<string, number>;
  onOpenAdmin: () => void;
}

const NODE_W = 200;
const NODE_H = 74;
const COL_GAP = 88;
const ROW_GAP = 26;
const PAD_X = 36;
const HEADER_H = 54;
const PAD_BOTTOM = 40;

interface PositionedNode {
  subject: Subject;
  x: number;
  y: number;
  colIndex: number;
}

export function DependencyGraphView({
  subjects,
  focusedSubjectId,
  onFocusSubjectChange,
  onOpenSubjectDrawer,
  onOpenSubjectNotes,
  notesCounts,
  onOpenAdmin,
}: DependencyGraphViewProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [isolateChain, setIsolateChain] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeId = hoveredId ?? focusedSubjectId;

  const subjectsById = useMemo(() => {
    const map = new Map<string, Subject>();
    for (const s of subjects) map.set(s.id, s);
    return map;
  }, [subjects]);

  const chain = useMemo(() => {
    if (!activeId || !subjectsById.has(activeId)) return null;
    return getDependencyChain(activeId, subjects);
  }, [activeId, subjects, subjectsById]);

  const focusedChain = useMemo(() => {
    if (!focusedSubjectId || !subjectsById.has(focusedSubjectId)) return null;
    return getDependencyChain(focusedSubjectId, subjects);
  }, [focusedSubjectId, subjects, subjectsById]);

  useEffect(() => {
    if (!focusedSubjectId && isolateChain) {
      setIsolateChain(false);
    }
  }, [focusedSubjectId, isolateChain]);

  const visibleSubjects = useMemo(() => {
    if (!isolateChain || !focusedSubjectId || !focusedChain) return subjects;
    const keep = new Set<string>([
      focusedSubjectId,
      ...focusedChain.ancestors,
      ...focusedChain.descendants,
    ]);
    return subjects.filter((s) => keep.has(s.id));
  }, [isolateChain, focusedSubjectId, focusedChain, subjects]);

  const layout = useMemo(() => {
    const semMap = new Map<number, Subject[]>();
    for (const s of visibleSubjects) {
      if (!semMap.has(s.semester)) semMap.set(s.semester, []);
      semMap.get(s.semester)!.push(s);
    }

    const semesters = Array.from(semMap.keys()).sort((a, b) => a - b);
    const maxRows = Math.max(1, ...semesters.map((sem) => semMap.get(sem)!.length));

    const nodes: PositionedNode[] = [];
    const nodeById = new Map<string, PositionedNode>();
    const columns: { semester: number; year: number; x: number }[] = [];

    semesters.forEach((semester, colIndex) => {
      const colSubjects = [...semMap.get(semester)!].sort((a, b) =>
        a.code.localeCompare(b.code, 'ru'),
      );
      const x = PAD_X + colIndex * (NODE_W + COL_GAP);
      const colTotalHeight =
        colSubjects.length * NODE_H + (colSubjects.length - 1) * ROW_GAP;
      const maxTotalHeight = maxRows * NODE_H + (maxRows - 1) * ROW_GAP;
      const offsetY = HEADER_H + (maxTotalHeight - colTotalHeight) / 2;

      columns.push({
        semester,
        year: colSubjects[0]?.year ?? Math.ceil(semester / 2),
        x,
      });

      colSubjects.forEach((subject, rowIndex) => {
        const node: PositionedNode = {
          subject,
          x,
          y: offsetY + rowIndex * (NODE_H + ROW_GAP),
          colIndex,
        };
        nodes.push(node);
        nodeById.set(subject.id, node);
      });
    });

    const edges: {
      id: string;
      from: PositionedNode;
      to: PositionedNode;
      d: string;
      span: number;
    }[] = [];

    for (const target of nodes) {
      for (const preId of target.subject.prerequisites) {
        const source = nodeById.get(preId);
        if (!source) continue;

        const x1 = source.x + NODE_W;
        const y1 = source.y + NODE_H / 2;
        const x2 = target.x;
        const y2 = target.y + NODE_H / 2;
        const span = Math.abs(target.colIndex - source.colIndex);

        let d: string;
        if (source.x < target.x) {
          const dx = Math.max(44, (x2 - x1) * 0.48);
          const arcLift = span > 1 ? -Math.min(26, (span - 1) * 12) : 0;
          d = `M ${x1} ${y1} C ${x1 + dx} ${y1 + arcLift}, ${x2 - dx} ${y2 + arcLift}, ${x2} ${y2}`;
        } else {
          const sideX = Math.max(x1, x2) + 40;
          d = `M ${x1} ${y1} C ${sideX} ${y1}, ${sideX} ${y2}, ${x2} ${y2}`;
        }

        edges.push({
          id: `${source.subject.id}->${target.subject.id}`,
          from: source,
          to: target,
          d,
          span,
        });
      }
    }

    const totalWidth = Math.max(
      720,
      PAD_X * 2 + semesters.length * NODE_W + Math.max(0, semesters.length - 1) * COL_GAP,
    );
    const totalHeight = Math.max(
      380,
      HEADER_H + maxRows * NODE_H + (maxRows - 1) * ROW_GAP + PAD_BOTTOM,
    );

    return { nodes, edges, columns, totalWidth, totalHeight };
  }, [visibleSubjects]);

  const fitToContainer = () => {
    const el = containerRef.current;
    if (!el) return;
    const widthRatio = (el.clientWidth - 24) / layout.totalWidth;
    const nextZoom = Math.min(1.05, Math.max(0.45, Number(widthRatio.toFixed(2))));
    setZoom(nextZoom);
    setPan({ x: 0, y: 0 });
  };

  useEffect(() => {
    fitToContainer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isolateChain, layout.columns.length]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('[data-graph-node="true"]')) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    setPan({
      x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  if (subjects.length === 0) {
    return (
      <section className="py-16 border-b border-[#252522] space-y-4 max-w-xl">
        <h1 className="text-3xl font-medium tracking-[-0.02em] text-[#ECEAE3]">
          Карта связей
        </h1>
        <p className="text-sm leading-relaxed text-[#8F8D85]">
          Граф зависимостей построится автоматически, как только вы добавите предметы и укажете их пререквизиты в панели управления.
        </p>
        <button
          type="button"
          onClick={onOpenAdmin}
          className="bg-[#ECEAE3] px-4 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white transition-colors cursor-pointer"
        >
          Открыть управление
        </button>
      </section>
    );
  }

  const focusedSubject = focusedSubjectId ? subjectsById.get(focusedSubjectId) ?? null : null;

  const getNodeVisualState = (
    id: string,
  ): 'default' | 'active' | 'ancestor' | 'descendant' | 'dimmed' => {
    if (!activeId || !chain) return 'default';
    if (id === activeId) return 'active';
    if (chain.ancestors.has(id)) return 'ancestor';
    if (chain.descendants.has(id)) return 'descendant';
    return 'dimmed';
  };

  const getEdgeVisualState = (
    fromId: string,
    toId: string,
  ): 'default' | 'ancestor' | 'descendant' | 'dimmed' => {
    if (!activeId || !chain) return 'default';
    if (
      (toId === activeId && chain.ancestors.has(fromId)) ||
      (chain.ancestors.has(toId) && chain.ancestors.has(fromId))
    ) {
      return 'ancestor';
    }
    if (
      (fromId === activeId && chain.descendants.has(toId)) ||
      (chain.descendants.has(fromId) && chain.descendants.has(toId))
    ) {
      return 'descendant';
    }
    return 'dimmed';
  };

  return (
    <div className="space-y-6 anim-rise">
      <section className="relative flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 pb-6 pt-2">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-[#252522] anim-line-draw"
        />
        <div className="space-y-2 max-w-2xl">
          <h1 className="text-3xl font-medium tracking-[-0.02em] text-[#ECEAE3]">
            Карта связей
          </h1>
          <p className="text-sm leading-relaxed text-[#8F8D85]">
            Наведите курсор или выберите предмет, чтобы увидеть, что нужно изучить заранее и какие курсы опираются на него дальше.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs text-[#8F8D85]">
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <span className="inline-block h-[2px] w-5 bg-[#D89B3C]" aria-hidden="true" />
            <span>База (до курса)</span>
          </span>
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <span className="inline-block h-[2px] w-5 bg-[#6EB387]" aria-hidden="true" />
            <span>Открывает далее</span>
          </span>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#252522] pb-3">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="graph-focus" className="font-mono text-xs text-[#5F5D57]">
              Предмет:
            </label>
            <select
              id="graph-focus"
              value={focusedSubjectId ?? ''}
              onChange={(e) => onFocusSubjectChange(e.target.value || null)}
              className="border border-[#3A3A35] bg-[#141412] px-2.5 py-1.5 font-mono text-xs text-[#ECEAE3] focus:border-[#D89B3C] focus:outline-none max-w-[260px]"
            >
              <option value="">Весь учебный план</option>
              {[...subjects]
                .sort((a, b) => a.semester - b.semester || a.code.localeCompare(b.code, 'ru'))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    Сем. {s.semester} · {s.code} — {s.shortTitle}
                  </option>
                ))}
            </select>
          </div>

          {focusedSubject && (
            <>
              <button
                type="button"
                onClick={() => setIsolateChain((prev) => !prev)}
                aria-pressed={isolateChain}
                className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
                  isolateChain
                    ? 'border-[#D89B3C] text-[#D89B3C]'
                    : 'border-[#3A3A35] text-[#8F8D85] hover:text-[#ECEAE3]'
                }`}
              >
                <Filter className="w-3 h-3" aria-hidden="true" />
                <span>Только цепочка</span>
              </button>
              <button
                type="button"
                onClick={() => onFocusSubjectChange(null)}
                className="inline-flex items-center gap-1 font-mono text-xs text-[#8F8D85] hover:text-[#ECEAE3] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Снять выбор</span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
            aria-label="Уменьшить масштаб"
            className="inline-flex h-8 w-8 items-center justify-center border border-[#252522] text-[#8F8D85] hover:border-[#3A3A35] hover:text-[#ECEAE3] cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="w-12 text-center font-mono text-xs tabular-nums text-[#ECEAE3]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
            aria-label="Увеличить масштаб"
            className="inline-flex h-8 w-8 items-center justify-center border border-[#252522] text-[#8F8D85] hover:border-[#3A3A35] hover:text-[#ECEAE3] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={fitToContainer}
            aria-label="Вписать в экран"
            className="ml-1 inline-flex h-8 items-center gap-1.5 border border-[#252522] px-2.5 font-mono text-xs text-[#8F8D85] hover:border-[#3A3A35] hover:text-[#ECEAE3] cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Вписать</span>
          </button>
        </div>
      </div>

      {/* Sharp hairline SVG canvas */}
      <div
        ref={containerRef}
        className="relative overflow-hidden border border-[#252522] bg-[#0C0C0B]"
        style={{ height: 'min(620px, 66vh)', minHeight: '400px' }}
      >
        <svg
          role="img"
          aria-label="Интерактивный граф зависимостей предметов по семестрам"
          width="100%"
          height="100%"
          className={`select-none touch-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            handlePointerUp();
            setHoveredId(null);
          }}
        >
          <defs>
            <marker
              id="arrow-def"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#47463F" />
            </marker>
            <marker
              id="arrow-anc"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#D89B3C" />
            </marker>
            <marker
              id="arrow-desc"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#6EB387" />
            </marker>
          </defs>

          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {layout.columns.map((col) => (
              <g key={col.semester}>
                <line
                  x1={col.x + NODE_W / 2}
                  y1={HEADER_H - 12}
                  x2={col.x + NODE_W / 2}
                  y2={layout.totalHeight - 18}
                  stroke="#1E1E1B"
                  strokeDasharray="3 5"
                  strokeWidth="1"
                />
                <text
                  x={col.x + NODE_W / 2}
                  y={25}
                  textAnchor="middle"
                  fill="#ECEAE3"
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="11.5"
                  fontWeight="500"
                >
                  Семестр {col.semester}
                </text>
                <text
                  x={col.x + NODE_W / 2}
                  y={40}
                  textAnchor="middle"
                  fill="#5F5D57"
                  fontFamily="JetBrains Mono, monospace"
                  fontSize="10"
                >
                  {col.year} курс
                </text>
              </g>
            ))}

            {layout.edges
              .map((edge) => ({
                edge,
                state: getEdgeVisualState(edge.from.subject.id, edge.to.subject.id),
              }))
              .sort((a, b) => {
                const order = { dimmed: 0, default: 1, ancestor: 2, descendant: 3 };
                return order[a.state] - order[b.state];
              })
              .map(({ edge, state }) => {
                const stroke =
                  state === 'ancestor'
                    ? '#D89B3C'
                    : state === 'descendant'
                      ? '#6EB387'
                      : state === 'dimmed'
                        ? '#20201D'
                        : '#47463F';
                const markerEnd =
                  state === 'ancestor'
                    ? 'url(#arrow-anc)'
                    : state === 'descendant'
                      ? 'url(#arrow-desc)'
                      : 'url(#arrow-def)';
                return (
                  <path
                    key={edge.id}
                    d={edge.d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={state === 'ancestor' || state === 'descendant' ? 2 : 1.1}
                    strokeOpacity={state === 'dimmed' ? 0.2 : 1}
                    markerEnd={markerEnd}
                    className={`transition-[opacity,stroke,stroke-width] duration-200 ${
                      state === 'ancestor' || state === 'descendant' ? 'graph-edge-flow' : ''
                    }`}
                  />
                );
              })}

            {layout.nodes.map((node) => {
              const visual = getNodeVisualState(node.subject.id);
              const statusMeta = STATUS_META[node.subject.status];
              const isSelected = node.subject.id === focusedSubjectId;

              const stroke =
                visual === 'active'
                  ? '#ECEAE3'
                  : visual === 'ancestor'
                    ? '#D89B3C'
                    : visual === 'descendant'
                      ? '#6EB387'
                      : '#30302B';
              const fill = visual === 'active' ? '#1C1C19' : '#121210';

              return (
                <g
                  key={node.subject.id}
                  data-graph-node="true"
                  transform={`translate(${node.x}, ${node.y})`}
                  opacity={visual === 'dimmed' ? 0.22 : 1}
                  className="cursor-pointer transition-opacity duration-200"
                  onMouseEnter={() => setHoveredId(node.subject.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => {
                    if (isSelected) onOpenSubjectDrawer(node.subject);
                    else onFocusSubjectChange(node.subject.id);
                  }}
                >
                  <rect
                    width={NODE_W}
                    height={NODE_H}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={visual === 'active' ? 1.6 : 1}
                    className="transition-[fill,stroke,stroke-width] duration-200"
                  />
                  <text
                    x="12"
                    y="21"
                    fill="#8F8D85"
                    fontFamily="JetBrains Mono, monospace"
                    fontSize="10"
                  >
                    {node.subject.code}
                  </text>
                  <text
                    x={NODE_W - 12}
                    y="21"
                    textAnchor="end"
                    fill={statusMeta.dotColor}
                    fontFamily="JetBrains Mono, monospace"
                    fontSize="9.5"
                  >
                    {statusMeta.shortLabel}
                  </text>
                  <text
                    x="12"
                    y="45"
                    fill="#ECEAE3"
                    fontFamily="IBM Plex Sans, sans-serif"
                    fontSize="13"
                    fontWeight="500"
                  >
                    {node.subject.shortTitle.length > 20
                      ? `${node.subject.shortTitle.slice(0, 19)}…`
                      : node.subject.shortTitle}
                  </text>
                  <text
                    x="12"
                    y="63"
                    fill="#5F5D57"
                    fontFamily="JetBrains Mono, monospace"
                    fontSize="9.5"
                  >
                    {node.subject.assessment}
                    {node.subject.prerequisites.length > 0
                      ? ` · база: ${node.subject.prerequisites.length}`
                      : ' · базовый'}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        <p className="pointer-events-none absolute bottom-3 left-3 hidden sm:block font-mono text-[10.5px] text-[#5F5D57]">
          Повторный клик по предмету открывает подробное описание
        </p>
      </div>

      {focusedSubject && focusedChain && (
        <section className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-[#252522] pb-6">
          <div className="space-y-1">
            <p className="font-mono text-xs text-[#8F8D85] tabular-nums">
              {focusedSubject.code} · {focusedSubject.year} курс, {focusedSubject.semester} семестр ·{' '}
              <span className="text-[#D89B3C]">база: {focusedChain.ancestors.size}</span> ·{' '}
              <span className="text-[#6EB387]">далее: {focusedChain.descendants.size}</span>
            </p>
            <h2 className="text-lg font-medium text-[#ECEAE3]">{focusedSubject.title}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenSubjectDrawer(focusedSubject)}
              className="inline-flex items-center gap-2 border border-[#3A3A35] px-3.5 py-2 font-mono text-xs text-[#ECEAE3] hover:border-[#ECEAE3] transition-colors cursor-pointer"
            >
              <span>Сводка</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            {(() => {
              const count =
                notesCounts?.get(focusedSubject.id.trim().normalize('NFC').toLowerCase()) ?? 0;
              if (count === 0 || !onOpenSubjectNotes) return null;
              return (
                <button
                  type="button"
                  onClick={() => onOpenSubjectNotes(focusedSubject)}
                  className="inline-flex items-center gap-2 bg-[#ECEAE3] px-3.5 py-2 font-mono text-xs font-medium text-[#0F0F0E] hover:bg-white transition-colors cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Конспекты ({count})</span>
                </button>
              );
            })()}
          </div>
        </section>
      )}
    </div>
  );
}
