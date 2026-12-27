import { writeFileSync } from "node:fs";
import { exampleTwin } from "./example.ts";

try {
  writeFileSync("scene.json", JSON.stringify(exampleTwin(), null, 2) + "\n", {
    flag: "wx",
  });
  console.log(
    "Created a synthetic scene.json. Import it from Layers in Pulsix Grid.",
  );
} catch (error) {
  console.error(
    error.code === "EEXIST"
      ? "A scene.json already exists. Choose an empty directory."
      : "Could not write scene.json.",
  );
  process.exitCode = 1;
}
