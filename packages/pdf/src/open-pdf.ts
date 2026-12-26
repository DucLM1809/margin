// Embedded scripts never run: only pdf.js's `pdf.sandbox` module runs them, and it is never loaded (ADR-0010).
import { getDocument, PDFWorker, VerbosityLevel, type PDFDocumentLoadingTask } from "pdfjs-dist";

/** How long the worker may go without finishing a step before it is taken for dead. */
const STALLED_AFTER = 60_000;

// Apart from `new Worker(...)`, or Vite would bundle the worker again as a script of the app's.
const WORKER_URL = new URL("../node_modules/pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url);

export class EngineFileMissing extends Error {
  constructor() {
    super("A PDF engine file didn't load");
    this.name = "EngineFileMissing";
  }
}

interface AssetRequest {
  kind: "cMapUrl" | "standardFontDataUrl" | "wasmUrl";
  filename: string;
}

/** Named one by one, so the script sandbox beside the decoders (`quickjs-eval`) never ships. */
function assetUrl({ kind, filename }: AssetRequest): URL {
  if (kind === "cMapUrl") {
    const name = filename.replace(/\.bcmap$/, "");
    // Vite lists the folder's files from this template.
    return new URL(`../node_modules/pdfjs-dist/cmaps/${name}.bcmap`, import.meta.url);
  }
  switch (filename) {
    // The only two fonts pdf.js doesn't take from the system.
    case "FoxitSymbol.pfb":
      return new URL("../node_modules/pdfjs-dist/standard_fonts/FoxitSymbol.pfb", import.meta.url);
    case "FoxitDingbats.pfb":
      return new URL(
        "../node_modules/pdfjs-dist/standard_fonts/FoxitDingbats.pfb",
        import.meta.url,
      );
    case "openjpeg.wasm":
      return new URL("../node_modules/pdfjs-dist/wasm/openjpeg.wasm", import.meta.url);
    case "jbig2.wasm":
      return new URL("../node_modules/pdfjs-dist/wasm/jbig2.wasm", import.meta.url);
    default:
      throw new Error(`No PDF engine file ${filename}`);
  }
}

/** A PDF file being read by a worker of its own. */
export interface OpenedPdf {
  task: PDFDocumentLoadingTask;
  /** The kinds of engine files that didn't load. */
  missing: AssetRequest["kind"][];
  /** Rejects when the worker doesn't load, dies or stops answering. */
  failed: Promise<never>;
  /** The worker finished a step, so it is still answering. */
  progressed: () => void;
  /** Nothing more is asked of the worker for now, so silence no longer means it is dead. */
  settled: () => void;
  close: () => Promise<void>;
}

export function openPdf(bytes: ArrayBuffer): OpenedPdf {
  // Ours rather than pdf.js's, which after one failed load never starts another.
  const port = new Worker(WORKER_URL, { type: "module" });
  const watch = watchWorker(port);
  const worker = PDFWorker.create({ port, verbosity: VerbosityLevel.ERRORS });
  const missing: AssetRequest["kind"][] = [];
  class EngineFiles {
    async fetch(request: AssetRequest): Promise<Uint8Array> {
      try {
        const response = await fetch(assetUrl(request));
        if (!response.ok) throw new Error(`${request.filename}: ${response.status}`);
        return new Uint8Array(await response.arrayBuffer());
      } catch (error) {
        missing.push(request.kind);
        throw error;
      }
    }
  }
  const task = getDocument({
    data: new Uint8Array(bytes),
    worker,
    verbosity: VerbosityLevel.ERRORS,
    enableXfa: false,
    BinaryDataFactory: EngineFiles,
    useWorkerFetch: false,
  });
  return {
    task,
    missing,
    failed: watch.failed,
    progressed: watch.progressed,
    settled: watch.stop,
    async close() {
      // Destroying the task waits on the worker, which may be dead.
      watch.progressed();
      await Promise.race([task.destroy().catch(() => {}), watch.failed.catch(() => {})]);
      watch.stop();
      worker.destroy();
      port.terminate();
    },
  };
}

function watchWorker(port: Worker): {
  failed: Promise<never>;
  progressed: () => void;
  stop: () => void;
} {
  let reject: (error: Error) => void = () => {};
  const failed = new Promise<never>((_resolve, rejectFailed) => {
    reject = rejectFailed;
  });
  port.addEventListener("error", (event) => {
    // A script that doesn't load says so with a bare Event; only one that ran has a message.
    reject(
      event instanceof ErrorEvent
        ? new Error(`The PDF worker failed: ${event.message}`)
        : new EngineFileMissing(),
    );
  });
  const wait = () =>
    setTimeout(() => reject(new Error("The PDF worker stopped answering")), STALLED_AFTER);
  let timer = wait();
  // Nobody may be waiting on it when the worker dies.
  failed.catch(() => {});
  return {
    failed,
    progressed() {
      clearTimeout(timer);
      timer = wait();
    },
    stop: () => clearTimeout(timer),
  };
}
