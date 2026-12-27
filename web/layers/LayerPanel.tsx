import { useRef, type Dispatch } from "react";
import { Download, Plus } from "lucide-react";
import { example } from "./bundled.ts";
import {
  freshness,
  maxLayerBytes,
  type LayerPoint,
  type PointLayer,
} from "./sdk.ts";
import type { Action, Catalog } from "./catalog.ts";

function download() {
  const data = JSON.stringify(
    { ...example, id: "my-wind", title: "My wind demo" },
    null,
    2,
  );
  const url = URL.createObjectURL(
    new Blob([data], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "wind.layer.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function Credits({ layer, now }: { layer: PointLayer; now: number }) {
  return (
    <div className="layer-credits">
      <strong>{layer.observation}</strong> · {freshness(layer, now)}
      <time dateTime={layer.asOf}>
        {layer.asOf.replace("T", " ").replace("Z", " UTC")}
      </time>
      <span>
        {layer.source} · {layer.license}
      </span>
    </div>
  );
}

export function LayerDetails({
  layer,
  point,
  now,
}: {
  layer: PointLayer;
  point: LayerPoint;
  now: number;
}) {
  return (
    <div className="layer-details">
      <h3>{point.label}</h3>
      <p>{layer.title}</p>
      <strong>
        {point.value.toLocaleString("en-US", { maximumSignificantDigits: 10 })}{" "}
        {layer.unit}
      </strong>
      <Credits layer={layer} now={now} />
      <small>Fixed snapshot, independent of the ERCOT timeline.</small>
    </div>
  );
}

export function LayerControls({
  state,
  dispatch,
  inspect,
  now,
}: {
  state: Catalog;
  dispatch: Dispatch<Action>;
  inspect: (layer: PointLayer, point: LayerPoint) => void;
  now: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  async function load(file: File) {
    if (file.size > maxLayerBytes) {
      dispatch({ type: "error", message: "Choose a layer up to 2 MiB." });
      return;
    }
    try {
      dispatch({ type: "add", input: JSON.parse(await file.text()) });
    } catch {
      dispatch({ type: "error", message: "Choose a valid layer JSON file." });
    }
  }
  const active = state.entries.filter((e) => e.enabled).length;
  return (
    <details className="community">
      <summary>
        Community layers <span>{active} on</span>
      </summary>
      {state.entries.map(({ layer, enabled, local }) => (
        <div key={layer.id} className="layer-entry">
          <label>
            <input
              type="checkbox"
              checked={enabled}
              onChange={() => dispatch({ type: "toggle", id: layer.id })}
            />
            <i aria-hidden="true" style={{ background: layer.color }} />
            {layer.title}
          </label>
          <small>
            {local ? "Local" : "Bundled"} · {layer.points.length}{" "}
            {layer.points.length === 1 ? "point" : "points"} · {layer.unit}
          </small>
          {enabled && (
            <>
              <Credits layer={layer} now={now} />
              <select
                aria-label={"Inspect " + layer.title}
                value=""
                onChange={(event) => {
                  const point = layer.points.find(
                    (p) => p.id === event.target.value,
                  );
                  if (point) inspect(layer, point);
                }}
              >
                <option value="" disabled>
                  Inspect a point…
                </option>
                {layer.points.map((point) => (
                  <option key={point.id} value={point.id}>
                    {point.label}
                  </option>
                ))}
              </select>
            </>
          )}
          {local && (
            <button
              className="remove"
              aria-label={"Remove " + layer.title}
              onClick={() => dispatch({ type: "remove", id: layer.id })}
            >
              Remove layer
            </button>
          )}
        </div>
      ))}
      <button className="outline" onClick={() => input.current?.click()}>
        <Plus /> Add layer JSON
      </button>
      <input
        type="file"
        ref={input}
        hidden
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void load(file);
        }}
      />
      <button className="twinlink" onClick={download}>
        <Download /> Download layer template
      </button>
      <small>Local files stay on this device. Reload to clear.</small>
      <div role="status">{state.error}</div>
    </details>
  );
}
