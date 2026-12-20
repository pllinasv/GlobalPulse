import { useEffect, useRef } from "react";
import { fictionalTerrain, terrain, width, height, noise } from "./model";
import {
  cityParks,
  cityRoads,
  segrePaths,
  seuVellaCenter,
  seuVellaOutline,
} from "./lleida-city";

export default function Island({
  cells,
  fire,
}: {
  cells: number[];
  fire: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const map = fire ? terrain : fictionalTerrain;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    function paint(x: number, y: number, w: number, h: number, color: string) {
      if (!ctx) return;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }
    map.forEach(({ x, y, land, slope, neighbors }, i) => {
      const a = x * 10,
        b = y * 10,
        r = noise(i, 3);
      if (!land) {
        paint(
          a,
          b,
          10,
          10,
          neighbors.some((j) => map[j].land) ? "#27777a" : "#103d4a",
        );
        if (r > 0.83) paint(a, b + 4, 6, 1, "#44818a");
        return;
      }
      const shore = neighbors.some((j) => !map[j].land);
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
    if (fire) {
      function drawPath(
        points: readonly (readonly [number, number])[],
        close = false,
      ) {
        if (!ctx || points.length < 2) return;
        ctx.beginPath();
        ctx.moveTo(points[0][0], points[0][1]);
        points.slice(1).forEach(([x, y]) => ctx.lineTo(x, y));
        if (close) ctx.closePath();
      }
      ctx.globalAlpha = 0.34;
      cityParks.forEach((park) => {
        drawPath(park, true);
        ctx.fillStyle = "#d2dfb6";
        ctx.fill();
      });
      ctx.globalAlpha = 1;

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      (["main", "street"] as const).forEach((kind) => {
        const roadPath = new Path2D();
        cityRoads
          .filter((road) => road.kind === kind)
          .forEach(({ points }) => {
            if (points.length < 2) return;
            roadPath.moveTo(points[0][0], points[0][1]);
            points.slice(1).forEach(([x, y]) => roadPath.lineTo(x, y));
          });
        ctx.strokeStyle = kind === "main" ? "#9b7955" : "#615f54";
        ctx.lineWidth = kind === "main" ? 3.8 : 1.8;
        ctx.stroke(roadPath);
        ctx.strokeStyle = kind === "main" ? "#f2d5a9" : "#f2ead8";
        ctx.lineWidth = kind === "main" ? 2.3 : 0.8;
        ctx.stroke(roadPath);
      });

      segrePaths.forEach((river) => {
        drawPath(river);
        ctx.strokeStyle = "#1c5d6b";
        ctx.lineWidth = 15;
        ctx.stroke();
        drawPath(river);
        ctx.strokeStyle = "#57999b";
        ctx.lineWidth = 11;
        ctx.stroke();
      });

      drawPath(seuVellaOutline, true);
      ctx.fillStyle = "#d2b57988";
      ctx.fill();
      ctx.strokeStyle = "#8c633c";
      ctx.lineWidth = 2;
      ctx.stroke();
      const [landmarkX, landmarkY] = seuVellaCenter;
      ctx.fillStyle = "#8c4d34";
      ctx.fillRect(landmarkX - 7, landmarkY - 5, 14, 11);
      ctx.fillRect(landmarkX - 6, landmarkY - 11, 4, 17);
      ctx.fillRect(landmarkX + 2, landmarkY - 11, 4, 17);
      ctx.fillRect(landmarkX - 8, landmarkY - 12, 8, 3);
      ctx.fillRect(landmarkX, landmarkY - 12, 8, 3);
      ctx.fillStyle = "#fffaf1";
      ctx.fillRect(landmarkX - 1, landmarkY + 1, 2, 5);
      const labelX = landmarkX + 12;
      const labelY = landmarkY - 25;
      ctx.fillStyle = "#fffaf1";
      ctx.fillRect(labelX - 4, labelY - 12, 88, 20);
      ctx.strokeStyle = "#d9d2c4";
      ctx.lineWidth = 1;
      ctx.strokeRect(labelX - 4, labelY - 12, 88, 20);
      ctx.fillStyle = "#27352d";
      ctx.font = "600 12px 'DM Sans', sans-serif";
      ctx.fillText("Seu Vella", labelX, labelY + 2);
    }
  }, [cells, fire, map]);
  return (
    <canvas
      aria-label={fire ? "Lleida city map showing streets, the Segre, and Seu Vella with a synthetic fire simulation" : "Fictional outbreak map"}
      role="img"
      width={width * 10}
      height={height * 10}
      ref={ref}
    />
  );
}
