import type { VisitResult } from '../api/types';

export type ProtocolBlock = {
  title: string;
  text: string;
};

const emptyProtocol = 'Результат приёма пока не заполнен в медицинской карте.';

export function protocolBlocks(result: VisitResult): ProtocolBlock[] {
  const fromSections = (result.sections ?? [])
    .map((section) => ({
      title: section.title.trim(),
      text: section.text.trim(),
    }))
    .filter((section) => section.title !== '' && section.text !== '');
  if (fromSections.length > 0) return fromSections;
  const summary = (result.summary_text || '').trim();
  if (summary !== '') return [{ title: 'Протокол', text: summary }];
  return [];
}

export function protocolEmptyMessage(result: VisitResult): string | null {
  if (protocolBlocks(result).length > 0) return null;
  const message = (result.empty_message || '').trim();
  return message || emptyProtocol;
}
