import { useState } from 'react';
import { SPRITE_SHEETS } from '../utils/spriteManifest.js';

/**
 * Pixelated sprite sheet thumbnail component rendered purely via CSS background cropping.
 * Marked aria-hidden so buttons/labels preserve existing accessible names cleanly.
 *
 * @param {object} props
 * @param {'buildings' | 'terrain' | 'items' | 'units' | 'overlays'} props.sheet - Target atlas name.
 * @param {string} props.name - Sprite frame key inside `SPRITE_SHEETS[sheet].frames`.
 * @param {number} [props.size=18] - Rendered square CSS pixel size.
 * @param {string} [props.className=''] - Optional utility classes.
 * @param {string} [props.title] - Optional tooltip text.
 * @returns {import('react').JSX.Element | null} Cropped pixelated sprite span, or null if unknown key.
 */
export default function SpriteIcon({
  sheet,
  name,
  size = 18,
  className = '',
  title,
}) {
  const [failed, setFailed] = useState(false);
  const meta = SPRITE_SHEETS[sheet];
  const frame = meta?.frames?.[name];
  if (!meta || !frame || failed) {
    return null;
  }

  const [col, row] = frame;
  const scaleX = size / meta.cellW;
  const scaleY = size / meta.cellH;
  const bgW = Math.round(meta.width * scaleX);
  const bgH = Math.round(meta.height * scaleY);
  const posX = -Math.round(col * size);
  const posY = -Math.round(row * size);

  return (
    <span
      aria-hidden="true"
      data-sprite-sheet={sheet}
      data-sprite-name={name}
      title={title}
      onError={() => setFailed(true)}
      className={`inline-block shrink-0 align-middle ${className}`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        backgroundImage: `url(${meta.src})`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${bgW}px ${bgH}px`,
        backgroundPosition: `${posX}px ${posY}px`,
        imageRendering: sheet === 'items' ? 'auto' : 'pixelated',
      }}
    />
  );
}
