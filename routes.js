export function drawRoutes(canvas) {
  if (window.matchMedia("(forced-colors: active)").matches) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const width = 510;
  const height = 270;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.scale(ratio, ratio);

  const origin = new Array(257, 169);
  const destinations = new Array(
    { code: "BKK", x: 107, y: 215, curve: new Array(170, 133), label: new Array(76, 239) },
    { code: "HKG", x: 162, y: 136, curve: new Array(219, 105), label: new Array(126, 117) },
    { code: "OKA", x: 354, y: 135, curve: new Array(290, 107), label: new Array(367, 151) },
    { code: "KIX", x: 426, y: 61, curve: new Array(294, 39), label: new Array(440, 64) },
    { code: "NRT", x: 466, y: 111, curve: new Array(355, 75), label: new Array(466, 134) },
    { code: "ICN", x: 321, y: 42, curve: new Array(268, 68), label: new Array(329, 31) },
    { code: "SGN", x: 190, y: 241, curve: new Array(277, 197), label: new Array(150, 259) },
    { code: "SIN", x: 315, y: 245, curve: new Array(336, 188), label: new Array(330, 254) }
  );

  ctx.strokeStyle = "rgba(175, 228, 212, .13)";
  for (let x = 20; x < width; x += 24) {
    for (let y = 15; y < height; y += 24) {
      ctx.beginPath();
      ctx.moveTo(x - 1.5, y);
      ctx.lineTo(x + 1.5, y);
      ctx.moveTo(x, y - 1.5);
      ctx.lineTo(x, y + 1.5);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = "rgba(146, 220, 197, .17)";
  for (const radius of new Array(33, 66, 99, 132, 165)) {
    ctx.beginPath();
    ctx.arc(...origin, radius, 0, 2 * Math.PI);
    ctx.stroke();
  }

  ctx.setLineDash(new Array(4, 4));
  ctx.lineWidth = 1.2;
  for (const { x, y, curve } of destinations) {
    const gradient = ctx.createLinearGradient(...origin, x, y);
    gradient.addColorStop(0, "#7ce0c8");
    gradient.addColorStop(1, "#99d8ca99");
    ctx.strokeStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(...origin);
    ctx.quadraticCurveTo(...curve, x, y);
    ctx.stroke();
  }
  ctx.setLineDash(new Array());

  function dot(x, y, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fill();
  }

  ctx.font = "600 12px system-ui";
  for (const { code, x, y, label } of destinations) {
    dot(x, y, 8, "#b3e9d72a");
    dot(x, y, 3.4, "#b3e9d7");
    ctx.fillStyle = "#b3d8d1";
    ctx.fillText(code, ...label);
  }

  const glow = ctx.createRadialGradient(...origin, 2, ...origin, 32);
  glow.addColorStop(0, "#99f2dca0");
  glow.addColorStop(1, "#99f2dc00");
  dot(...origin, 32, glow);
  dot(...origin, 11, "#a7f2dc35");
  dot(...origin, 5.4, "#b9ffe9");
  ctx.font = "750 14px system-ui";
  ctx.fillStyle = "#d2fff1";
  ctx.fillText("KHH", origin.at(0) + 16, origin.at(1) + 19);
}
