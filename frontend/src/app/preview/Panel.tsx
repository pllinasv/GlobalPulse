"use client";
import { GripVertical, X, Minus, Plus, MoveDiagonal2 } from "lucide-react";
import {
  useCallback,
  useState,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";

export function layoutKey(user: string) {
  return "globalpulse:atlas:" + user + ":";
}
type Props = {
  prefix: string;
  id: string;
  title: string;
  children: ReactNode;
  onClose: () => void;
  front: number;
  raise: () => void;
};

export function Panel({
  prefix,
  id,
  title,
  children,
  onClose,
  front,
  raise,
}: Props) {
  const box = useRef<HTMLElement>(null);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  const storage = prefix + id;
  const [mini, collapse] = useState(false);
  const [size, resize] = useState<number[]>([]);
  const horizontal = id === "search" || id === "time";
  const resizing = useRef<number[] | null>(null);
  function save(key: string, value: unknown) {
    try {
      localStorage.setItem(storage + key, JSON.stringify(value));
    } catch {}
  }
  function minimize(next: boolean) {
    collapse(next);
    save(":mini", next);
  }
  function setSize(w: number, h: number) {
    const r = box.current!.getBoundingClientRect();
    const dims = [
      Math.max(230, Math.min(innerWidth - r.left, w)),
      Math.max(130, Math.min(innerHeight - r.top, h)),
    ];
    resize(dims);
    save(":size", dims);
  }
  useLayoutEffect(() => {
    try {
      const dims = JSON.parse(localStorage.getItem(storage + ":size") || "[]");
      if (
        Array.isArray(dims) &&
        dims.length === 2 &&
        dims.every(Number.isFinite)
      )
        resize(dims);
      collapse(
        id !== "feed" && localStorage.getItem(storage + ":mini") === "true",
      );
    } catch {}
  }, [storage, id]);

  const move = useCallback(
    (x: number, y: number, save: boolean) => {
      const node = box.current!;
      const parent = node.parentElement!;
      // Keep the grab handle clear of the launcher and the fixed map tools.
      const rail = parent.clientHeight > 600 ? 64 : 0;
      const w = Math.max(0, parent.clientWidth - node.offsetWidth - rail);
      const h = Math.max(
        0,
        node.parentElement!.clientHeight - node.offsetHeight,
      );
      const left = Math.max(0, Math.min(w, x));
      const nearCorner =
        left < 220 || left + node.offsetWidth > parent.clientWidth - 210;
      const top = Math.min(h, Math.max(nearCorner ? 66 : 0, y));
      Object.assign(node.style, {
        left: left + "px",
        top: top + "px",
        bottom: "auto",
        right: "auto",
        transform: "none",
      });
      if (save) {
        try {
          localStorage.setItem(
            storage,
            JSON.stringify([left / (w || 1), top / (h || 1)]),
          );
        } catch {
          /* Dragging still works when storage is disabled. */
        }
      }
    },
    [storage],
  );

  useLayoutEffect(() => {
    const node = box.current!;
    const parent = node.parentElement!;
    const restore = () => {
      if (drag.current || resizing.current) return;
      try {
        const pos = JSON.parse(localStorage.getItem(storage) || "null");
        if (
          Array.isArray(pos) &&
          pos.length === 2 &&
          pos.every(Number.isFinite)
        ) {
          move(
            pos[0] *
              Math.max(
                0,
                parent.clientWidth -
                  node.offsetWidth -
                  (parent.clientHeight > 600 ? 64 : 0),
              ),
            pos[1] * (parent.clientHeight - node.offsetHeight),
            false,
          );
        }
      } catch {
        /* Keep CSS defaults. */
      }
    };
    restore();
    const observer = new ResizeObserver(restore);
    observer.observe(parent);
    observer.observe(node);
    return () => observer.disconnect();
  }, [storage, move]);

  return (
    <section
      ref={box}
      aria-label={title}
      className={"panel panel-" + id}
      data-mini={mini}
      style={{
        zIndex: front,
        width: mini ? 190 : size[0],
        height: mini ? 44 : horizontal ? undefined : size[1],
      }}
      onDoubleClick={(e) => {
        if ((e.target as Element).closest(".handle")) minimize(!mini);
      }}
      onPointerDownCapture={raise}
      onFocusCapture={raise}
    >
      <div className="panel-bar">
        <button
          className="handle"
          aria-label={"Move " + title}
          title="Drag or use arrow keys to move"
          onKeyDown={(e) => {
            const step = e.shiftKey ? 50 : 12;
            const delta: Record<string, number[]> = {
              ArrowUp: [0, -step],
              ArrowDown: [0, step],
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
            };
            if (!delta[e.key]) return;
            e.preventDefault();
            const r = box.current!.getBoundingClientRect();
            move(r.left + delta[e.key][0], r.top + delta[e.key][1], true);
          }}
          onPointerDown={(e) => {
            if (e.button || !e.isPrimary) return;
            const r = box.current!.getBoundingClientRect();
            drag.current = {
              id: e.pointerId,
              moved: false,
              x: e.clientX - r.left,
              y: e.clientY - r.top,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d?.id === e.pointerId) {
              d.moved = true;
              move(e.clientX - d.x, e.clientY - d.y, false);
            }
          }}
          onLostPointerCapture={() => {
            const moved = drag.current?.moved;
            drag.current = null;
            if (!moved) return;
            const r = box.current!.getBoundingClientRect();
            move(r.left, r.top, true);
          }}
        >
          <GripVertical size={16} />
          <span>{title}</span>
        </button>
        <button
          className="fold"
          aria-label={(mini ? "Restore " : "Minimize ") + title}
          onClick={() => minimize(!mini)}
        >
          {mini ? <Plus /> : <Minus />}
        </button>
        <button
          className="panel-close"
          aria-label={"Close " + title}
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>
      {children}
      {!mini && (
        <button
          className="resize-panel"
          title="Drag or use arrow keys to resize"
          aria-label={"Resize " + title}
          onKeyDown={(e) => {
            if (!e.key.startsWith("Arrow")) return;
            e.preventDefault();
            const r = box.current!.getBoundingClientRect();
            setSize(
              r.width +
                (e.key === "ArrowRight" ? 20 : e.key === "ArrowLeft" ? -20 : 0),
              r.height +
                (e.key === "ArrowDown" ? 20 : e.key === "ArrowUp" ? -20 : 0),
            );
          }}
          onPointerDown={(e) => {
            const r = box.current!.getBoundingClientRect();
            move(r.left, r.top, true);
            resizing.current = [e.clientX - r.width, e.clientY - r.height];
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (resizing.current)
              setSize(
                e.clientX - resizing.current[0],
                e.clientY - resizing.current[1],
              );
          }}
          onLostPointerCapture={() => {
            resizing.current = null;
            const r = box.current!.getBoundingClientRect();
            move(r.left, r.top, true);
          }}
        >
          <MoveDiagonal2 />
        </button>
      )}
    </section>
  );
}
