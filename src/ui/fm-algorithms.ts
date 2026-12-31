/** The YM2612's eight algorithms and their diagrams. */

/** Operators are numbered 1 to 4. */
interface Algorithm {
  /** The places of OP1 to OP4 in the diagram, one digit each. */
  columns: string;
  rows: string;
  /** Which operator modulates which. */
  links: string;
  /** The operators that are heard. */
  carriers: string;
}

const ALGORITHMS: Algorithm[] = [
  { columns: "0123", rows: "0000", links: "1>2 2>3 3>4", carriers: "4" },
  { columns: "0012", rows: "0100", links: "1>3 2>3 3>4", carriers: "4" },
  { columns: "0012", rows: "0110", links: "1>4 2>3 3>4", carriers: "4" },
  { columns: "0112", rows: "0010", links: "1>2 2>4 3>4", carriers: "4" },
  { columns: "0101", rows: "0011", links: "1>2 3>4", carriers: "24" },
  { columns: "0111", rows: "0012", links: "1>2 1>3 1>4", carriers: "234" },
  { columns: "0111", rows: "0012", links: "1>2", carriers: "234" },
  { columns: "0123", rows: "0000", links: "", carriers: "1234" },
];

const BOX_W = 32;
const BOX_H = 20;
/** From one box to the next. */
const STEP_X = BOX_W + 12;
const STEP_Y = BOX_H + 8;
const PAD_X = 8;
const PAD_Y = 6;
/** The room for the output lines, right of the boxes or below them. */
const OUT_W = 20;
const OUT_H = 12;

/** Whether an operator, counted from 1, is heard. */
export function isCarrier(algorithm: number, operator: number): boolean {
  return ALGORITHMS[algorithm].carriers.includes(String(operator));
}

/** The algorithm's diagram, as SVG markup. */
export function algorithmSvg(algorithm: number): string {
  const { columns, rows, links, carriers } = ALGORITHMS[algorithm];
  const centers = [1, 2, 3, 4].map((operator) => ({
    operator,
    carrier: isCarrier(algorithm, operator),
    x: PAD_X + Number(columns[operator - 1]) * STEP_X + BOX_W / 2,
    y: PAD_Y + Number(rows[operator - 1]) * STEP_Y + BOX_H / 2,
  }));
  const right = Math.max(...centers.map(({ x }) => x)) + BOX_W / 2;
  const bottom = Math.max(...centers.map(({ y }) => y)) + BOX_H / 2;

  const lines = [...links.matchAll(/(\d)>(\d)/g)].map(([, from, to]) => {
    const start = centers[Number(from) - 1];
    const end = centers[Number(to) - 1];
    return `<path d="M${start.x + BOX_W / 2} ${start.y}L${end.x - BOX_W / 2} ${end.y}"/>`;
  });

  // Carriers in one row go out through a shared line below them.
  const merged = carriers.length > 1 && rows === "0000";
  const mergeY = bottom + OUT_H + 2;
  const outputs = centers
    .filter(({ carrier }) => carrier)
    .map(({ x, y }) =>
      merged
        ? `<path d="M${x} ${bottom}V${mergeY}"/>`
        : `<path d="M${x + BOX_W / 2} ${y}H${right + 4}"/>`,
    );
  if (merged) {
    outputs.push(`<path d="M${centers[0].x} ${mergeY}H${centers[3].x + 6}"/>`);
  }

  const boxes = centers.map(
    ({ operator, carrier, x, y }) => `
      <rect x="${x - BOX_W / 2}" y="${y - BOX_H / 2}" width="${BOX_W}"
        height="${BOX_H}" rx="3"
        stroke="var(${carrier ? "--fm-carrier" : "--text-muted"})"/>
      <text x="${x}" y="${y + 4}">${operator}</text>`,
  );

  const width = right + PAD_X + OUT_W;
  const height = bottom + PAD_Y + (merged ? OUT_H : 0);
  return `
    <svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
      <g stroke="var(--text-muted)">${lines.join("")}</g>
      <g stroke="var(--fm-carrier)">${outputs.join("")}</g>
      ${boxes.join("")}
    </svg>`;
}
