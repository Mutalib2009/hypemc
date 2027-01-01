import React from 'react';
import { parseMinecraftText } from '@shared/minecraft-text';

export const MinecraftText: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const segments = React.useMemo(() => parseMinecraftText(text), [text]);
  if (segments.length === 0) return <span className={className}>{text}</span>;

  return (
    <span className={className}>
      {segments.map((seg, i) => (
        <span
          key={i}
          style={{
            color: seg.color,
            fontWeight: seg.bold ? 700 : undefined,
            fontStyle: seg.italic ? 'italic' : undefined,
            textDecoration:
              seg.underlined && seg.strikethrough
                ? 'underline line-through'
                : seg.underlined
                ? 'underline'
                : seg.strikethrough
                ? 'line-through'
                : undefined,
          }}
        >
          {seg.text}
        </span>
      ))}
    </span>
  );
};
