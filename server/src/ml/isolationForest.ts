function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface IsolationNode {
  splitAttr: number;
  splitValue: number;
  left: IsolationNode | null;
  right: IsolationNode | null;
  size: number;
}

function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n;
}

function buildTree(
  points: number[][],
  height: number,
  maxHeight: number,
  rng: () => number
): IsolationNode {
  const n = points.length;
  if (height >= maxHeight || n <= 1) {
    return { splitAttr: -1, splitValue: 0, left: null, right: null, size: n };
  }

  const dims = points[0]?.length ?? 0;
  if (dims === 0) {
    return { splitAttr: -1, splitValue: 0, left: null, right: null, size: n };
  }

  // Try random attributes until we find one with non-zero range
  const perm = Array.from({ length: dims }, (_, i) => i);
  for (let i = perm.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [perm[i], perm[j]] = [perm[j]!, perm[i]!];
  }

  for (const attr of perm) {
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const p of points) {
      const v = p[attr]!;
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    }
    if (maxVal > minVal) {
      const splitValue = minVal + rng() * (maxVal - minVal);
      const leftPts: number[][] = [];
      const rightPts: number[][] = [];
      for (const p of points) {
        if (p[attr]! < splitValue) leftPts.push(p);
        else rightPts.push(p);
      }
      return {
        splitAttr: attr,
        splitValue,
        left: buildTree(leftPts, height + 1, maxHeight, rng),
        right: buildTree(rightPts, height + 1, maxHeight, rng),
        size: n,
      };
    }
  }

  return { splitAttr: -1, splitValue: 0, left: null, right: null, size: n };
}

function pathLength(point: number[], node: IsolationNode, depth: number): number {
  if (node.left === null || node.right === null || node.splitAttr === -1) {
    return depth + cFactor(node.size);
  }
  if (point[node.splitAttr]! < node.splitValue) {
    return pathLength(point, node.left, depth + 1);
  }
  return pathLength(point, node.right, depth + 1);
}

export class SeededIsolationForest {
  private trees: IsolationNode[] = [];
  private sampleSize = 0;

  constructor(
    private readonly numTrees = 100,
    private readonly maxSampleSize = 256,
    private readonly seed = 42
  ) {}

  fit(data: number[][]): void {
    this.trees = [];
    if (data.length === 0) return;

    const rng = createRng(this.seed);
    this.sampleSize = Math.min(this.maxSampleSize, data.length);
    const maxHeight = Math.ceil(Math.log2(Math.max(2, this.sampleSize)));

    for (let t = 0; t < this.numTrees; t++) {
      const sample: number[][] = [];
      if (data.length <= this.sampleSize) {
        sample.push(...data);
      } else {
        const indices = Array.from({ length: data.length }, (_, i) => i);
        for (let i = 0; i < this.sampleSize; i++) {
          const j = i + Math.floor(rng() * (indices.length - i));
          [indices[i], indices[j]] = [indices[j]!, indices[i]!];
          sample.push(data[indices[i]!]!);
        }
      }
      this.trees.push(buildTree(sample, 0, maxHeight, rng));
    }
  }

  score(point: number[]): number {
    if (this.trees.length === 0 || this.sampleSize <= 1) return 0;
    const denom = cFactor(this.sampleSize);
    if (denom <= 0) return 0;

    let totalPath = 0;
    for (const tree of this.trees) {
      totalPath += pathLength(point, tree, 0);
    }
    const avgPath = totalPath / this.trees.length;
    return Math.pow(2, -avgPath / denom);
  }

  scoreAll(data: number[][]): number[] {
    return data.map((p) => this.score(p));
  }
}
