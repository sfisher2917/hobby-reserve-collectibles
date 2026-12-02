import { searchText } from "./guide-model.js";

const CDN = "https://cdn.jsdelivr.net/npm";
const OCR_VERSION = "tesseract.js@6.0.1";
const OCR_URL = `${CDN}/${OCR_VERSION}/dist`;
const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
let script;

function getOcr() {
  if (!script) {
    script = new Promise((resolve, reject) => {
      const loader = document.createElement("script");
      loader.src = `${OCR_URL}/tesseract.min.js`;
      loader.async = true;
      loader.onload = () => resolve(window.Tesseract);
      loader.onerror = () => {
        loader.remove();
        script = undefined;
        reject(new Error("The scan engine could not load. Try again or search by name."));
      };
      document.head.append(loader);
    });
  }
  return script;
}

function loadPhoto(file) {
  if (file.size > MAX_PHOTO_BYTES) return Promise.reject(new Error("Choose a photo under 20 MB."));
  return new Promise((resolve, reject) => {
    const photo = new Image();
    const url = URL.createObjectURL(file);
    photo.onload = () => {
      URL.revokeObjectURL(url);
      resolve(photo);
    };
    photo.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This photo could not be opened. Try a JPEG or PNG."));
    };
    photo.src = url;
  });
}

export async function scanPhoto(file, preview, progress) {
  const photo = await loadPhoto(file);
  const scale = Math.min(1, 1800 / Math.max(photo.naturalWidth, photo.naturalHeight));
  preview.width = Math.max(1, Math.round(photo.naturalWidth * scale));
  preview.height = Math.max(1, Math.round(photo.naturalHeight * scale));
  const context = preview.getContext("2d", { alpha: false });
  context.fillStyle = "white";
  context.fillRect(0, 0, preview.width, preview.height);
  context.drawImage(photo, 0, 0, preview.width, preview.height);
  preview.hidden = false;

  const engine = await getOcr();
  let worker;
  try {
    worker = await engine.createWorker("eng", 1, {
      workerPath: `${OCR_URL}/worker.min.js`,
      corePath: `${CDN}/tesseract.js-core@6.0.0`,
      langPath: `${CDN}/@tesseract.js-data/eng@1.0.0/4.0.0_best_int`,
      logger: status => {
        if (status.status === "recognizing text") progress(Math.round(status.progress * 100));
      },
    });
    await worker.setParameters({ tessedit_pageseg_mode: "11" });
    const result = await worker.recognize(preview);
    await worker.setParameters({ tessedit_pageseg_mode: "7" });
    const heading = await worker.recognize(preview, { rectangle: {
      left: Math.floor(preview.width * 0.07),
      top: Math.floor(preview.height * 0.015),
      width: Math.max(1, Math.floor(preview.width * 0.56)),
      height: Math.max(1, Math.floor(preview.height * 0.09)),
    } });
    return { fullText: result.data.text, heading: heading.data.text };
  } finally {
    if (worker) await worker.terminate();
  }
}

const POKEMON_NUMBER = /\b([A-Z]{0,6}\d{1,4}[A-Z]?)\s*[/|]\s*(?:[A-Z]{0,6})\d{1,4}\b/i;
const SERIAL_NUMBER = /\b(\d{1,4})\s*[/|]\s*(\d{1,4})\b/g;
const ONE_PIECE_NUMBER = /\b(?:OP|ST|EB|PRB)\d{2}\s*-\s*\d{3}\b/i;
const GRADE = /\b(PSA|BGS|CGC|SGC)\b[\s:.-]*(?:GEM\s*(?:MT|MINT)?\s*|MINT\s*)?(10|[1-9](?:\.5)?)\b/i;
const IGNORE_LINE = /\b(topps|panini|chrome|holofoil|collector|rookie|official|cards?|edition|copyright|trademark|weakness|resistance|retreat|hit points|printed|grade|gem mt|mint|psa|cgc|bgs|sgc|illustrat(?:or|ed)|disney|usa|limited)\b/i;

export function readCardText(text, knownNames = [], heading = "") {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const normalized = ` ${searchText(text)} `;
  const compactHeading = searchText(heading).replaceAll(" ", "");
  const known = [...new Set(knownNames)].sort((a, b) => b.length - a.length)
    .find(name => {
      const clean = searchText(name);
      return normalized.includes(` ${clean} `) || compactHeading.includes(clean.replaceAll(" ", ""));
    });
  const hpName = lines.map(line => line.match(/^(.*?)\s+(?:HP\s*\d{2,3}|\d{2,3}\s*HP)\b/i)?.[1])
    .filter(Boolean).map(name => name.replace(/^(?:BASIC|STAGE\s*\d)\b\s*/i, "").trim())
    .find(name => /\p{L}{3}/u.test(name) && name.length <= 55);
  const title = heading.trim().replace(/^(?:BASIC|STAGE\s*\d)\b\s*/i, "").trim();
  const isNameLine = line => /^[\p{Lu}][\p{L} .’'\-]{3,44}$/u.test(line) && /\s/.test(line) && !IGNORE_LINE.test(line);
  const otherName = lines.slice(0, 14).find(isNameLine);
  const grade = text.match(GRADE);
  const pieceCode = text.match(ONE_PIECE_NUMBER)?.[0].replace(/\s/g, "");
  const explicitNumber = text.match(/(?:#|\bNO\.\s*)\s*([A-Z0-9][A-Z0-9-]{0,12})\b/i)?.[1];
  const ratio = text.match(POKEMON_NUMBER);
  // A serial stamp on a sports parallel describes print run, not the card number.
  const numberedSport = /\b(topps|bowman|panini|upper deck|fleer|donruss|prizm)\b/i.test(text);
  const variant = grade ? `${grade[1].toUpperCase()} ${grade[2]}`
    : numberedSport && [...text.matchAll(SERIAL_NUMBER)].some(([, first, second]) => Number(first) <= Number(second))
      ? "Serial numbered"
      : /\breverse\s+holo\b/i.test(text) ? "Reverse Holo" : "";
  const headingName = isNameLine(title) ? title : "";
  const name = known || hpName || headingName || (numberedSport || !ratio ? otherName : "");
  return {
    name: (name || "").slice(0, 100),
    number: (pieceCode || explicitNumber || (!numberedSport ? ratio?.[1] : "") || "").toUpperCase(),
    variant,
    catalog: numberedSport || pieceCode ? "tracked" : "pokemon",
  };
}
