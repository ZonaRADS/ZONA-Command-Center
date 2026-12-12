/**
 * Ambient animated backdrop: aurora blobs, a masked grid, a few twinkling points and film grain.
 * Pure CSS (see `.zbg*` in styles/index.css): transform/opacity animations only, so it composites on
 * the GPU and costs no main-thread work. Hidden from assistive tech and print; frozen under reduced motion.
 */
const STARS: [number, number, number][] = [
  [8, 14, 0],
  [22, 62, 1.4],
  [37, 28, 2.6],
  [54, 9, 0.8],
  [68, 44, 3.1],
  [81, 18, 1.9],
  [92, 58, 0.4],
  [15, 84, 2.2],
  [47, 76, 3.6],
  [74, 88, 1.1],
];

export function Backdrop() {
  return (
    <div className="zbg" aria-hidden>
      <div className="zbg-blob a" />
      <div className="zbg-blob b" />
      <div className="zbg-blob c" />
      <div className="zbg-grid" />
      <div className="zbg-stars">
        {STARS.map(([x, y, d]) => (
          <span key={`${x}-${y}`} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${d}s` }} />
        ))}
      </div>
      <div className="zbg-horizon" />
      <div className="zbg-grain" />
    </div>
  );
}
