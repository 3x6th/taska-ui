import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import { useEffect, useRef, useState } from "react";
import { CategoryDot } from "../components/IssueChips";
import { moveCard, transitionsFrom, type Move } from "./board";
import {
  HERO_KEY,
  INITIAL_COLUMNS,
  PEOPLE,
  STATUSES,
  TYPES,
  issueByKey,
  statusName,
  type Columns,
  type DemoStatus,
  type StatusKey,
} from "./demo";
import { IssueFace, type FaceIssue } from "./IssueFace";

function faceOf(key: string): FaceIssue {
  const issue = issueByKey(key);
  return { ...issue, typeName: TYPES[issue.type].name, look: TYPES[issue.type].look };
}

/** Keep the page still and leave time to drop in the very next lane, even at the edge. */
const AUTO_SCROLL = {
  canScroll: (element: Element) => element.classList.contains("wl-board-scroll"),
  threshold: { x: 0.18, y: 0 },
  acceleration: 6,
  interval: 10,
};

/** On touch the grip can be anywhere on a card nearly as wide as the screen.
 * The finger picks the lane, splitting the gaps halfway between equal lanes. */
const fingerColumn: CollisionDetection = ({ pointerCoordinates, droppableRects }) => {
  if (!pointerCoordinates) return [];
  const { x, y } = pointerCoordinates;
  let nearest = null;
  let distance = Infinity;
  for (const [id, rect] of droppableRects) {
    if (y < rect.top || y > rect.bottom) continue;
    const dx = Math.abs(x - (rect.left + rect.width / 2));
    if (dx < distance) {
      nearest = id;
      distance = dx;
    }
  }
  return nearest === null ? [] : [{ id: nearest }];
};

/** Clamp only the preview, never the finger that steers the scroll. */
const keepInView: Modifier = ({ transform, overlayNodeRect: card, windowRect }) => {
  if (!card || !windowRect) return transform;
  return { ...transform, x: Math.max(-card.left, Math.min(transform.x, windowRect.width - card.right)) };
};

/** The board has a status line of its own, so dnd-kit's says nothing. */
const SILENT = {
  announcements: {
    onDragStart: () => undefined,
    onDragOver: () => undefined,
    onDragEnd: () => undefined,
    onDragCancel: () => undefined,
  },
  screenReaderInstructions: { draggable: "" },
};

/** The last move on the board, as the issue's activity words one (§4.26). */
interface BoardLine {
  key: string;
  who: string;
  from: StatusKey;
  to: StatusKey;
}

const FIRST_LINE: BoardLine = {
  key: "HRB-40",
  who: PEOPLE.sofia.displayName,
  from: "IN_PROGRESS",
  to: "IN_REVIEW",
};

/**
 * The board of the first screen (DESIGN.md §5.11): four real columns over the
 * example's data. A card is dragged with the product's own sensors, or selected
 * and moved by the buttons of its transitions, from any column to any other.
 */
export function LiveBoard() {
  const [columns, setColumns] = useState<Columns>(INITIAL_COLUMNS);
  const [selected, setSelected] = useState<string | null>(HERO_KEY);
  const [dragged, setDragged] = useState<{ key: string; touch: boolean } | null>(null);
  const [line, setLine] = useState<BoardLine>(FIRST_LINE);
  const board = useRef<HTMLDivElement>(null);
  // The card that has just moved, until it is drawn in its new column. Moved by
  // its own button, it gets the focus it had there; and below four lanes, where
  // the board shows a column or two, the board goes sideways to it — the board
  // alone: the page stays where the reader has it (§5.11).
  const moved = useRef<{ key: string; focus: boolean } | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );

  useEffect(() => {
    const last = moved.current;
    moved.current = null;
    const card = last && board.current?.querySelector<HTMLElement>(`[data-card="${last.key}"]`);
    if (!card) return;
    if (last.focus) card.querySelector<HTMLElement>(".wl-card-select")?.focus();
    const column = card.closest<HTMLElement>(".board-column");
    const scroller = card.closest<HTMLElement>(".wl-board-scroll");
    if (!column || !scroller) return;
    scroller.scrollLeft = column.offsetLeft - (parseFloat(getComputedStyle(scroller).scrollPaddingLeft) || 0);
  }, [columns]);

  const settle = (key: string, move: Move | null, focus: boolean) => {
    if (!move) return;
    moved.current = { key, focus };
    setColumns(move.columns);
    setSelected(key);
    setLine({ key, who: "You", from: move.from, to: move.to });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null);
    if (over) settle(String(active.id), moveCard(columns, String(active.id), over.id as StatusKey), false);
  };

  return (
    <div className="wl-board" ref={board}>
      <DndContext
        accessibility={SILENT}
        autoScroll={AUTO_SCROLL}
        collisionDetection={dragged?.touch ? fingerColumn : undefined}
        id="welcome-board"
        onDragCancel={() => setDragged(null)}
        onDragEnd={onDragEnd}
        onDragStart={({ active, activatorEvent }) =>
          setDragged({ key: String(active.id), touch: activatorEvent.type === "touchstart" })
        }
        sensors={sensors}
      >
        <div className={`wl-board-scroll${dragged ? " is-dragging" : ""}`}>
          <div className="wl-grid wl-board-columns">
            {STATUSES.map((status) => (
              <Column key={status.key} count={columns[status.key].length} status={status}>
                {columns[status.key].map((key) => (
                  <Card
                    key={key}
                    issueKey={key}
                    onMove={(to) => settle(key, moveCard(columns, key, to), true)}
                    onSelect={() => setSelected((current) => (current === key ? null : key))}
                    selected={selected === key}
                    status={status.key}
                  />
                ))}
              </Column>
            ))}
          </div>
        </div>
        <DragOverlay dropAnimation={null} modifiers={dragged?.touch ? [keepInView] : undefined}>
          {dragged ? (
            <div className="issue-card drag-overlay-card">
              <IssueFace issue={faceOf(dragged.key)} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      <div className="wl-grid wl-board-answer">
        <p className="wl-board-line" role="status">
          <span className="wl-mono">{line.key}</span> <strong>{line.who}</strong> moved {statusName(line.from)} to{" "}
          {statusName(line.to)}
        </p>
      </div>
    </div>
  );
}

function Column({ status, count, children }: { status: DemoStatus; count: number; children: React.ReactNode }) {
  const { isOver, setNodeRef } = useDroppable({ id: status.key });
  return (
    <section
      aria-label={`${status.name} column`}
      className={`board-column${isOver ? " is-over" : ""}`}
      data-status-key={status.key}
      ref={setNodeRef}
    >
      <div className="column-head">
        <CategoryDot category={status.category} />
        <strong>{status.name}</strong>
        <span className="count-pill">{count}</span>
      </div>
      <div className="issue-list">{count ? children : <div className="empty-column">Drop issues here</div>}</div>
    </section>
  );
}

/**
 * One card: §4.8's face in a container, because the selected one holds buttons
 * and a button holds none. Selecting is a button laid over the whole face, with
 * the card's name; the transitions sit above it in the card's foot.
 */
function Card({
  issueKey,
  status,
  selected,
  onSelect,
  onMove,
}: {
  issueKey: string;
  status: StatusKey;
  selected: boolean;
  onSelect: () => void;
  onMove: (to: StatusKey) => void;
}) {
  // The listeners only: dnd-kit's attributes announce a keyboard drag that no sensor here has.
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: issueKey });
  const face = faceOf(issueKey);
  return (
    <div
      className={`issue-card wl-board-card${selected ? " is-selected" : ""}${isDragging ? " is-dragging" : ""}`}
      data-card={issueKey}
      ref={setNodeRef}
      {...listeners}
    >
      <IssueFace issue={face} />
      <button
        aria-expanded={selected}
        aria-label={`${issueKey} ${face.summary}`}
        className="wl-card-select"
        onClick={onSelect}
        type="button"
      />
      {selected ? (
        <span aria-label={`Move ${issueKey}`} className="wl-card-moves" role="group">
          {transitionsFrom(status).map((transition) => (
            <button
              className="secondary-button compact-button"
              key={transition.to}
              onClick={() => onMove(transition.to)}
              title={`Move to ${statusName(transition.to)}`}
              type="button"
            >
              {transition.name}
            </button>
          ))}
        </span>
      ) : null}
    </div>
  );
}
