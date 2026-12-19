import { useEffect, useRef } from "react";
import { terrain, width, height, noise } from "./model";

export default function Island({
  cells,
  fire,
}: {
  cells: number[];
  fire: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    function paint(x: number, y: number, w: number, h: number, color: string) {
      if (!ctx) return;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }
    terrain.forEach(({ x, y, land, slope, neighbors }, i) => {
      const a = x * 10,
        b = y * 10,
        r = noise(i, 3);
      if (!land) {
        paint(
          a,
          b,
          10,
          10,
          neighbors.some((j) => terrain[j].land) ? "#27777a" : "#103d4a",
        );
        if (r > 0.83) paint(a, b + 4, 6, 1, "#44818a");
        return;
      }
      const shore = neighbors.some((j) => !terrain[j].land);
      const color =
        cells[i] > 0
          ? fire
            ? "#ff602e"
            : "#ff7169"
          : cells[i] < 0
            ? fire
              ? "#67464a"
              : "#53c7dc"
            : shore
              ? "#c6bf82"
              : slope > 0.8
                ? "#97b96a"
                : slope > 0
                  ? "#73a663"
                  : slope > -0.8
                    ? "#50895b"
                    : "#387961";
      paint(a, b, 10, 10, color);
      paint(a, b, 10, 10, r > 0.5 ? "#ffffff0b" : "#1028210c");
      if (cells[i] > 0) {
        paint(a + 2, b + 4, 6, 2, "#fff6b8");
        paint(a + 4, b + 2, 2, 6, "#fff6b8");
      } else if (cells[i] < 0) paint(a + 3, b + 4, 4, 2, "#10282155");
      else if (!shore) {
        if (!fire && r > 0.78) {
          paint(a + 2, b + 4, 7, 5, "#244849");
          paint(a + 1, b + 3, 7, 5, "#ffe9b0");
          paint(a, b + 2, 9, 2, "#a94e37");
          paint(a + 2, b, 5, 2, "#dc8150");
          paint(a + 4, b + 5, 2, 3, "#493f39");
        } else if (r < (fire ? 0.76 : 0.36)) {
          paint(a + 4, b + 6, 2, 4, "#423e2a");
          paint(a + 1, b + 5, 8, 3, "#194d40");
          paint(a + 2, b + 3, 6, 3, "#236748");
          paint(a + 3, b + 1, 4, 3, "#388454");
          paint(a + 4, b, 2, 2, "#bbd675");
        } else paint(a + 2, b + 6, 3, 1, "#e1ef995e");
      }
    });
  }, [cells, fire]);
  return (
    <canvas
      aria-label={fire ? "Fictional forest fire map" : "Fictional outbreak map"}
      role="img"
      width={width * 10}
      height={height * 10}
      ref={ref}
    />
  );
}
