import { spreadId } from "../region.ts";
import { useState, useRef, type Dispatch } from "react";
import { Download, Plus } from "lucide-react";
import { example, lineExample, polygonExample } from "./bundled.ts";
import {
  featuresOf,
  freshness,
  shape,
  maxLayerBytes,
  type Entry,
  type LayerFeature,
  type Layer,
} from "./sdk.ts";
import type { Action, Catalog } from "./catalog.ts";

const templates = [example, lineExample, polygonExample];
function download(layer: Layer) {
  const data = JSON.stringify(
    { ...layer, id: "my-" + layer.id, title: "My " + layer.title },
    null,
    2,
  );
  const url = URL.createObjectURL(
    new Blob([data], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = layer.id + ".layer.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function Credits({ entry, now }: { entry: Entry; now: number }) {
  const { layer, status } = entry;
  return (
    <div className="layer-credits">
      <strong>{layer.observation}</strong> ·{" "}
      {status === "waiting"
        ? "Waiting for data"
        : status === "unavailable"
          ? "Feed unavailable"
          : status === "delayed"
            ? "Delayed · last valid data"
            : freshness(layer, now)}
      {layer.asOf && (
        <time dateTime={layer.asOf}>
          {layer.asOf.replace("T", " ").replace("Z", " UTC")}
        </time>
      )}
      <span>
        {layer.source} · {layer.license}
      </span>
      {layer.id === spreadId && status && (
        <span>
          Larger dots show wider spreads. Positive means real-time prices are
          higher.
        </span>
      )}
    </div>
  );
}

export function LayerDetails({
  entry,
  feature,
  now,
}: {
  entry: Entry;
  feature: LayerFeature;
  now: number;
}) {
  return (
    <div className="layer-details">
      <h3>{feature.label}</h3>
      <p>{entry.layer.title}</p>
      <strong>
        {feature.value.toLocaleString("en-US", {
          maximumSignificantDigits: 10,
        })}{" "}
        {entry.layer.unit}
      </strong>
      <Credits entry={entry} now={now} />
      <small>
        {entry.status
          ? "Latest available feed, independent of replay."
          : "Fixed snapshot, independent of the market timeline."}
      </small>
    </div>
  );
}

function LayerRow({
  entry,
  dispatch,
  inspect,
  now,
}: Omit<Controls, "state"> & { entry: Entry }) {
  const { layer, enabled, local, status } = entry;
  const kind = shape(layer);
  const noun =
    kind === "Polygon" ? "polygon" : kind === "LineString" ? "line" : "point";
  const features = featuresOf(layer);
  return (
    <div className="layer-entry">
      <label>
        <input
          type="checkbox"
          checked={enabled}
          onChange={() => dispatch({ type: "toggle", id: layer.id })}
        />
        <i
          aria-hidden="true"
          data-shape={kind}
          style={{ background: layer.color }}
        />
        {layer.title}
      </label>
      <small>
        {status ? "Live adapter" : local ? "Local" : "Bundled"} ·{" "}
        {features.length} {noun}
        {features.length !== 1 ? "s" : ""} · {layer.unit}
      </small>
      {enabled && (
        <>
          <Credits entry={entry} now={now} />
          {features.length > 0 && (
            <select
              aria-label={"Inspect " + layer.title}
              value=""
              onChange={(event) => {
                const feature = features.find(
                  (f) => f.id === event.target.value,
                );
                if (feature) inspect(layer, feature);
              }}
            >
              <option value="" disabled>
                Inspect a {noun}…
              </option>
              {features.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          )}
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
  );
}

type Controls = {
  state: Catalog;
  dispatch: Dispatch<Action>;
  inspect: (layer: Layer, feature: LayerFeature) => void;
  now: number;
};
export function LayerControls({ state, ...controls }: Controls) {
  const input = useRef<HTMLInputElement>(null);
  const [template, setTemplate] = useState(0);
  async function load(file: File) {
    if (file.size > maxLayerBytes) {
      controls.dispatch({
        type: "error",
        message: "Choose a layer up to 2 MiB.",
      });
      return;
    }
    try {
      controls.dispatch({ type: "add", input: JSON.parse(await file.text()) });
    } catch {
      controls.dispatch({
        type: "error",
        message: "Choose a valid layer JSON file.",
      });
    }
  }
  const active = state.entries.filter((e) => e.enabled).length;
  return (
    <details className="community">
      <summary>
        Community layers <span>{active} on</span>
      </summary>
      {state.entries.map((entry) => (
        <LayerRow key={entry.layer.id} entry={entry} {...controls} />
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
      <label className="template-type">
        Template
        <select
          aria-label="Layer template type"
          value={template}
          onChange={(e) => setTemplate(+e.target.value)}
        >
          <option value={0}>Point</option>
          <option value={1}>Line</option>
          <option value={2}>Polygon</option>
        </select>
      </label>
      <button
        className="twinlink"
        onClick={() => download(templates[template])}
      >
        <Download /> Download layer template
      </button>
      <small>Local files stay on this device. Reload to clear.</small>
      <div role="status">{state.error}</div>
    </details>
  );
}
