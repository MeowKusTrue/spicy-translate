import { describe, expect, it } from 'vitest';
import { karaokeMotion } from '../src/core/index.ts';
import { karaokeFill, KaraokeSpring } from '../src/core/karaokeMotion.ts';
describe('upstream Spring motion targets', () => {
 it('rests slightly smaller before singing and at full size afterwards', () => {
  for (const letter of [false,true]) {
   expect(karaokeMotion(0,letter).s).toBeCloseTo(.95);
   expect(karaokeMotion(0,letter).y).toBeCloseTo(.01);
   for (const p of [1,2]) expect(karaokeMotion(p,letter)).toEqual({s:1,y:0,g:0});
  }
 });
 it('swells late, lifts and glows early instead of using a symmetric pulse', () => {
  expect(karaokeMotion(.7).s).toBeCloseTo(1.0505);
  expect(karaokeMotion(.7,true).s).toBeCloseTo(1.175);
  expect(karaokeMotion(.9).y).toBeCloseTo(-1/60);
  expect(karaokeMotion(.9,true).y).toBeCloseTo(-1/56);
  expect(karaokeMotion(.15).g).toBeCloseTo(1);
  expect(karaokeMotion(.6).g).toBeCloseTo(1);
 });
 it('keeps invalid progress finite', () => {
  expect(karaokeMotion(NaN)).toEqual(karaokeMotion(0));
 });
});

describe('fill and paused motion follow the media clock', () => {
 it('averages linear letter fills to exact word progress between letter boundaries', () => {
  // Four letters in [3,6], paused at 4.23: the second letter is 64% filled.
  const fills = [3,3.75,4.5,5.25].map(a => Number(karaokeFill((4.23-a)/.75).toFixed(1)));
  expect(fills).toEqual([100,56.8,-20,-20]);
  expect(fills.reduce((n,gp) => n + (gp+20)/120,0)/4).toBeCloseTo(.41,6);
 });
 it('snaps a paused or seek frame and clears spring velocity', () => {
  const spring = new KaraokeSpring(.95,.88,.64);
  spring.g = 1.05;
  spring.step(.1);
  expect(spring.v).not.toBe(0);
  spring.g = 1.02;
  expect(spring.step(0)).toBe(1.02);
  expect(spring.v).toBe(0);
  expect(spring.step(.15)).toBe(1.02);
 });
});
