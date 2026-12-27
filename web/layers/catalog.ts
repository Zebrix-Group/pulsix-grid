import { bundledLayers } from "./bundled.ts";
import { registerLayer, type Entry } from "./sdk.ts";

export type Catalog = { entries: Entry[]; error: string };
export type Action =
  | { type: "failed"; ids: string[] }
  | { type: "add"; input: unknown }
  | { type: "toggle" | "remove"; id: string }
  | { type: "error"; message: string };

export function initialCatalog(): Catalog {
  let entries: Entry[] = [];
  let error = "";
  for (const layer of bundledLayers) {
    try {
      entries = registerLayer(entries, layer, false);
    } catch {
      error = "A bundled layer is invalid and was skipped.";
    }
  }
  return { entries, error };
}

export function catalog(state: Catalog, action: Action): Catalog {
  const { entries } = state;
  switch (action.type) {
    case "failed":
      return {
        entries: entries.map((e) =>
          action.ids.includes(e.layer.id) ? { ...e, enabled: false } : e,
        ),
        error: "Failed layers were switched off.",
      };
    case "error":
      return { entries, error: action.message };
    case "add":
      try {
        return { entries: registerLayer(entries, action.input), error: "" };
      } catch (error) {
        return {
          entries,
          error: error instanceof Error ? error.message : "Invalid layer.",
        };
      }
    case "toggle":
      return {
        entries: entries.map((e) =>
          e.layer.id === action.id ? { ...e, enabled: !e.enabled } : e,
        ),
        error: "",
      };
    case "remove":
      return {
        entries: entries.filter((e) => !e.local || e.layer.id !== action.id),
        error: "",
      };
  }
}
