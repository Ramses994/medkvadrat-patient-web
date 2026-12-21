import { describe, expect, it } from 'vitest';
import { swipeShouldClose } from './swipeClose';

describe('swipeShouldClose', () => {
  it('closes after a horizontal swipe past the threshold', () => {
    expect(swipeShouldClose(80, 10)).toBe(true);
    expect(swipeShouldClose(-90, 4)).toBe(true);
  });

  it('closes after a downward swipe past the threshold', () => {
    expect(swipeShouldClose(8, 88)).toBe(true);
  });

  it('ignores short moves and upward pans', () => {
    expect(swipeShouldClose(20, 4)).toBe(false);
    expect(swipeShouldClose(4, -90)).toBe(false);
  });
});
