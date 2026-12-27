import { useRef, useState } from "react";
import { FileSpreadsheet, X } from "lucide-react";
import { csvAdapter, csvHeader, exampleCsv } from "./intervalCsv.ts";
import { maxBytes, previewIntervals } from "./intervals.ts";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
type Report = ReturnType<typeof previewIntervals>;

function Coverage({ report, sample }: { report: Report; sample: boolean }) {
  return (
    <>
      <h3>
        {sample ? "Synthetic example" : "Local file"} · {report.days.length}{" "}
        {report.days.length === 1 ? "day" : "days"}
      </h3>
      <dl className="coverageTotals">
        {(
          [
            ["Intervals", report.unique],
            ["Missing", report.missing],
            ["Estimated", report.estimated],
            ["Duplicates", report.duplicates],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{number.format(value)}</dd>
          </div>
        ))}
      </dl>
      <p>
        Each interval counts once. Incomplete days show a dash. An asterisk
        marks values that include estimates.
      </p>
      <table>
        <caption>Daily coverage · America/Chicago</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Intervals</th>
            <th scope="col">
              Import
              <br />
              kWh
            </th>
            <th scope="col">
              Peak
              <br />
              kW
            </th>
          </tr>
        </thead>
        <tbody>
          {report.days.map((d) => (
            <tr key={d.date}>
              <th scope="row">
                {d.date}
                {d.estimates > 0 && <small>{d.estimates} estimated</small>}
                {d.duplicates > 0 && <small>{d.duplicates} repeated</small>}
              </th>
              <td>
                {d.received}/{d.slots}
                {d.slots > d.received && (
                  <small>{d.slots - d.received} missing</small>
                )}
              </td>
              {[d.totalKwh, d.peakKw].map((value, i) => (
                <td key={i}>
                  {value === null
                    ? "—"
                    : number.format(value) + (d.estimates ? "*" : "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Peak is the highest 15-minute average demand. Closing clears this
        preview.
      </p>
    </>
  );
}

export function IntervalPreview() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const revision = useRef(0);
  const [report, setReport] = useState<Report>();
  const [sample, setSample] = useState(false);
  const [message, setMessage] = useState("");
  function clear() {
    revision.current++;
    setReport(undefined);
    setMessage("");
    if (input.current) input.current.value = "";
  }
  async function preview(file?: File) {
    clear();
    const current = revision.current;
    setSample(!file);
    if (file && file.size > maxBytes) {
      setMessage("Choose a file up to 2 MiB.");
      return;
    }
    setMessage("Checking intervals…");
    let text: string;
    try {
      text = file ? await file.text() : exampleCsv();
    } catch {
      if (current === revision.current)
        setMessage("Could not read the file. Choose another CSV.");
      return;
    }
    if (current !== revision.current || !dialog.current?.open) return;
    try {
      setReport(previewIntervals(csvAdapter, text));
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invalid file.");
    }
  }
  return (
    <>
      <button className="outline" onClick={() => dialog.current?.showModal()}>
        <FileSpreadsheet /> Preview meter CSV
      </button>
      <dialog
        ref={dialog}
        className="intervalPreview"
        aria-labelledby="previewTitle"
        onClose={clear}
        onDrop={(e) => {
          e.stopPropagation();
          e.preventDefault();
          if (e.dataTransfer.files.length === 1)
            void preview(e.dataTransfer.files[0]);
          else {
            clear();
            setMessage("Choose one CSV at a time.");
          }
        }}
      >
        <button
          className="close"
          aria-label="Close preview"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <h2 id="previewTitle">Meter CSV preview</h2>
        <p>
          Check one channel on this device. Nothing is uploaded, linked to a
          building or compared with prices.
        </p>
        <code>{csvHeader}</code>
        <p>
          Use quarter-hour starts with a UTC offset, import in kWh and quality
          of measured or estimated. Up to 2 MiB.
        </p>
        <div className="previewActions">
          <button className="outline" onClick={() => input.current?.click()}>
            Choose CSV
          </button>
          <button className="outline" onClick={() => preview()}>
            Try example
          </button>
          {report && <button onClick={clear}>Clear</button>}
        </div>
        <input
          type="file"
          ref={input}
          hidden
          accept=".csv,text/csv"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void preview(file);
          }}
        />
        <div role="status">
          {message ||
            (report && (
              <span className="previewStatus">
                {report.unique} intervals checked, {report.missing} missing,{" "}
                {report.duplicates} duplicates, {report.estimated} estimated.
              </span>
            ))}
        </div>
        {report && <Coverage report={report} sample={sample} />}
      </dialog>
    </>
  );
}
