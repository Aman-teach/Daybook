export function Landscape() {
  const ridge = (x, n) =>
    [
      97 + 15 * Math.sin(x / 64) + 10 * Math.cos(x / 28),
      120 + 21 * Math.sin(x / 88 + 1.3),
      147 + 17 * Math.cos(x / 65 - 0.5),
      161 + 12 * Math.sin(x / 75 + 2),
    ][n];
  function curve(n, off = 0) {
    return Array.from(
      { length: 81 },
      (_, i) =>
        (i ? "L" : "M") + i * 5 + " " + (ridge(i * 5, n) + off).toFixed(2),
    ).join(" ");
  }
  return (
    <svg
      className="land"
      viewBox="0 0 400 190"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <defs>
        <pattern id="grain" width="9" height="8" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="3" r=".65" fill="#766f4e" opacity=".32" />
        </pattern>
      </defs>
      <path fill="#eee9d7" d="M0 0h400v190H0z" />
      <circle cx="290" cy="54" r="25" fill="#d59454" />
      {["#b7ba94", "#8d9d78", "#637e61", "#3d5e4e"].map((color, n) => (
        <g key={color}>
          <path d={curve(n) + " L400 195H0Z"} fill={color} />
          {Array.from({ length: 19 }, (_, i) => (
            <path
              key={i}
              d={curve(n, 3 + i * 3)}
              fill="none"
              stroke="#f4edd4"
              opacity=".27"
              strokeWidth=".7"
            />
          ))}
        </g>
      ))}
      <rect width="400" height="190" fill="url(#grain)" />
    </svg>
  );
}
