import type { FC } from 'react';
export interface StudyReaderProps {
  doc: {
    title?: string;
    attribution?: string;
    cues?: { start?: number; end?: number; ko?: string; en?: string }[];
  };
  onSeek?: (seconds: number) => void;
}
export const StudyReader: FC<StudyReaderProps>;
