import { expect, it } from 'vitest';
import { alignmentPassProgress, alignmentRunIdentity, emptyAlignmentPass } from '../server/alignProtocol.ts';

it('separates alignment output identities by operation and pass count', () => {
  const keys = ['words','backing','separate'].flatMap(op => [1,2,3].map(passes => alignmentRunIdentity(op,passes)));
  expect(new Set(keys).size).toBe(9);
  expect(() => alignmentRunIdentity('../escape',2)).toThrow();
  expect(() => alignmentRunIdentity('words',4)).toThrow();
});
it('forwards only valid pass metadata including honest skipped passes and separate track counts', () => {
  const value = {pass:3,passTotal:3,track:'bgo',attempted:2,resolved:1,unresolved:4,candidates:2};
  expect(alignmentPassProgress({...value,running:false,out:'injected'})).toEqual(value);
  expect(alignmentPassProgress({...value,pass:4})).toBeNull();
  expect(alignmentPassProgress({...value,attempted:NaN})).toBeNull();
  expect(alignmentPassProgress({...value,unresolved:-1})).toBeNull();
  expect(alignmentPassProgress({...value,track:'main'})).toBeNull();
  expect(emptyAlignmentPass()).toEqual({pass:0,passTotal:0,track:'',attempted:0,resolved:0,unresolved:0,candidates:0});
});
