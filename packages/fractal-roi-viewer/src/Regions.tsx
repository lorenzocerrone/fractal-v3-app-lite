// The regions over vizarr's canvas, as SVG.
//
// Not a deck.gl layer through `additionalLayers`: the npm package @biongff/vizarr 1.5.0
// bundles its own deck.gl and luma.gl in its `dist`, so a layer built with the deck.gl
// of this page is a second copy, and its shaders do not link in vizarr's renderer
// ("Vertex shader is not compiled"). The SVG follows the camera that vizarr reports
// through `onViewStateChange`, and lets the pointer through to the viewer.
import { type Camera, type Size, type Units, box, toScreen } from "./geometry";
import type { Region } from "./rois";

export function Regions({
  regions,
  units,
  px,
  camera,
  size,
  selected,
  hovered = null,
}: {
  regions: Region[];
  units: Units;
  px: { x: number; y: number };
  camera: Camera;
  size: Size;
  selected: string | null;
  hovered?: string | null;
}) {
  return (
    <svg
      data-testid="regions-overlay"
      width={size.width}
      height={size.height}
      style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }}
    >
      {regions.map((r) => {
        const [x, y, w, h] = box(r, units, px);
        const [x0, y0] = toScreen([x, y], camera, size);
        const [x1, y1] = toScreen([x + w, y + h], camera, size);
        const on = r.name === selected;
        return (
          <rect
            key={r.name}
            data-region={r.name}
            x={x0}
            y={y0}
            width={x1 - x0}
            height={y1 - y0}
            fill="none"
            stroke={on ? "#ffff00" : "#ff0000"}
            strokeWidth={on || r.name === hovered ? 3 : 2}
            shapeRendering="crispEdges"
          />
        );
      })}
    </svg>
  );
}
