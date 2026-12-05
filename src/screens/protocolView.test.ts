import { describe, expect, it } from 'vitest';
import type { VisitResult } from '../api/types';
import { protocolBlocks, protocolEmptyMessage } from './protocolView';

function result(partial: Partial<VisitResult>): VisitResult {
  return {
    planning_id: 1,
    starts_at: '2026-06-01 10:00',
    arrived: true,
    has_protocol: true,
    ...partial,
  };
}

describe('protocolBlocks', () => {
  it('keeps only non-empty titled sections', () => {
    const blocks = protocolBlocks(
      result({
        sections: [
          { key: 'complaints', title: 'Жалобы', text: 'боль' },
          { key: 'history', title: 'Анамнез', text: '   ' },
          { key: 'therapy', title: 'Медикаментозная терапия', text: 'препарат' },
        ],
      }),
    );
    expect(blocks.map((b) => b.title)).toEqual(['Жалобы', 'Медикаментозная терапия']);
    expect(protocolEmptyMessage(result({ sections: blocks.map((b, i) => ({ key: String(i), ...b })) }))).toBeNull();
  });

  it('uses a neutral message when the protocol is empty', () => {
    expect(protocolEmptyMessage(result({ has_protocol: false, sections: [] }))).toBe(
      'Результат приёма пока не заполнен в медицинской карте.',
    );
  });
});
