import { display, type Grid } from "./model.ts";
import { gridHref, market } from "./region.ts";
import { installed, kinds } from "./scene/plants.ts";

/** What is on record for a state whose operators publish no hourly reports. */
export function StatePanel({ grid }: { grid?: Grid }) {
  if (!grid) return null;
  const rows = installed(grid.layers.plants),
    most = rows[0]?.mw ?? 1;
  const unknown = grid.layers.lines.filter(
    (f) => f.properties?.kv == null,
  ).length;
  return (
    <div className="state-panel">
      <small className="stamp">Installed MW · EIA {grid.eia}</small>
      {rows.map(({ kind, mw, plants }) => (
        <div className="state-fuel" key={kind}>
          <span>
            {kinds[kind].name} <small>{plants}</small>
          </span>
          <b>{display(mw)}</b>
          <i
            style={{
              width: (100 * mw) / most + "%",
              background: kinds[kind].color,
            }}
          />
        </div>
      ))}
      <small className="hint">
        Nameplate capacity, not output. Each plant counts once, under the first
        technology EIA lists for it.
      </small>
      <p>
        {market} has no wholesale market and is outside EIA’s hourly grid
        reports. Demand, fuel mix, carbon, prices and forecasts are unavailable
        here, not zero.
      </p>
      {unknown > 0 && (
        <p>
          {display(unknown)} of {display(grid.counts.lines)} mapped lines have
          no voltage on record.
        </p>
      )}
      <a href={gridHref({ region: "national" })}>National map →</a>
    </div>
  );
}
