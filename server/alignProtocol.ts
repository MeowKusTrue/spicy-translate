export const emptyAlignmentPass = () => ({ pass: 0, passTotal: 0, track: '', attempted: 0, resolved: 0, unresolved: 0, candidates: 0 });

/** Worker progress is numeric metadata, never an arbitrary object copied into server state. */
export function alignmentPassProgress(value: Record<string, unknown>) {
  const fields = ['pass', 'passTotal', 'attempted', 'resolved', 'unresolved', 'candidates'] as const;
  if (!fields.every(k => Number.isSafeInteger(value[k]) && Number(value[k]) >= 0)
    || ![1, 2, 3].includes(Number(value.passTotal)) || Number(value.pass) < 1 || Number(value.pass) > Number(value.passTotal)
    || value.track !== 'orig' && value.track !== 'bgo') return null;
  return { pass: Number(value.pass), passTotal: Number(value.passTotal), track: value.track,
    attempted: Number(value.attempted), resolved: Number(value.resolved), unresolved: Number(value.unresolved), candidates: Number(value.candidates) };
}

export function alignmentRunIdentity(operation: string, passes: number) {
  if (!['align','words','separate','transcribe','backing'].includes(operation) || ![1,2,3].includes(passes)) throw new Error('invalid alignment operation or passes');
  return `${operation}-passes${passes}`;
}
