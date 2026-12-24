export interface ClassificationMetrics {
  macroF1: number;
  accuracy: number;
  perClass: Record<string, { precision: number; recall: number; f1: number; support: number }>;
}

export function computeClassificationMetrics(
  yTrue: string[],
  yPred: string[]
): ClassificationMetrics {
  if (yTrue.length !== yPred.length || yTrue.length === 0) {
    throw new Error('yTrue and yPred must have equal non-zero length');
  }

  const labels = Array.from(new Set([...yTrue, ...yPred])).sort();
  const perClass: ClassificationMetrics['perClass'] = {};
  let correct = 0;

  for (let i = 0; i < yTrue.length; i++) {
    if (yTrue[i] === yPred[i]) correct++;
  }

  let f1Sum = 0;
  let activeClasses = 0;

  for (const label of labels) {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let support = 0;

    for (let i = 0; i < yTrue.length; i++) {
      const truth = yTrue[i]!;
      const pred = yPred[i]!;
      if (truth === label) support++;
      if (pred === label && truth === label) tp++;
      else if (pred === label && truth !== label) fp++;
      else if (pred !== label && truth === label) fn++;
    }

    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    perClass[label] = {
      precision: Number(precision.toFixed(4)),
      recall: Number(recall.toFixed(4)),
      f1: Number(f1.toFixed(4)),
      support,
    };

    if (support > 0) {
      f1Sum += f1;
      activeClasses++;
    }
  }

  return {
    macroF1: Number((activeClasses > 0 ? f1Sum / activeClasses : 0).toFixed(4)),
    accuracy: Number((correct / yTrue.length).toFixed(4)),
    perClass,
  };
}

export interface AnomalyEvalMetrics {
  precision: number;
  recall: number;
  f1: number;
  tp: number;
  fp: number;
  fn: number;
}

export function computeAnomalyMetrics(
  yTrue: boolean[],
  yPred: boolean[]
): AnomalyEvalMetrics {
  let tp = 0;
  let fp = 0;
  let fn = 0;

  for (let i = 0; i < yTrue.length; i++) {
    const truth = yTrue[i]!;
    const pred = yPred[i]!;
    if (pred && truth) tp++;
    else if (pred && !truth) fp++;
    else if (!pred && truth) fn++;
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
    tp,
    fp,
    fn,
  };
}
