import { ids, markets, states } from "./region.ts";

/** Every place with its own map, for the region menus. */
export function RegionOptions() {
  return (
    <>
      <optgroup label="Markets">
        {ids.map((id) => (
          <option key={id} value={id}>
            {markets[id].label}
          </option>
        ))}
      </optgroup>
      <optgroup label="States">
        {Object.entries(states).map(([id, { label }]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </optgroup>
    </>
  );
}
