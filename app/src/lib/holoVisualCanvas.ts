type Painter = (ctx: CanvasRenderingContext2D, width: number, height: number, seconds: number) => void;
const tau = Math.PI * 2;
const silver = (alpha: number) => `rgba(218,238,255,${alpha})`;

function mount(canvas: HTMLCanvasElement, reduced: boolean, paint: Painter) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { destroy() {} };
  let width = 0, height = 0, elapsed = 0, previous = 0, frame = 0;
  let visible = true, disposed = false;
  function draw(context: CanvasRenderingContext2D) {
    context.clearRect(0, 0, width, height);
    context.save();
    paint(context, width, height, elapsed);
    context.restore();
  }
  const tick = (now: number) => {
    if (previous) elapsed += Math.min(now - previous, 64) / 1000;
    previous = now;
    draw(ctx);
    frame = requestAnimationFrame(tick);
  };
  const refresh = () => {
    cancelAnimationFrame(frame);
    previous = 0;
    if (disposed || document.hidden || !visible) return;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
    draw(ctx);
    if (!reduced) frame = requestAnimationFrame(tick);
  };
  const resize = new ResizeObserver(refresh);
  const view = new IntersectionObserver(([entry]) => {
    if (visible !== entry.isIntersecting) {
      visible = entry.isIntersecting;
      refresh();
    }
  });
  resize.observe(canvas);
  view.observe(canvas);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('resize', refresh);
  refresh();
  return { destroy() {
    disposed = true;
    cancelAnimationFrame(frame);
    resize.disconnect();
    view.disconnect();
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('resize', refresh);
  } };
}

function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}

function halo(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  const light = c.createRadialGradient(x, y, 0, x, y, r);
  light.addColorStop(0, color);
  light.addColorStop(1, silver(0));
  c.fillStyle = light;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

export function mountWeatherHoloCanvas(canvas: HTMLCanvasElement, motif: string, reducedMotion = false) {
  return mount(canvas, reducedMotion, (c, w, h, t) => {
    const x = w * .68, y = h * .45;
    c.lineWidth = .75;
    if (motif === 'rain') {
      for (let i = 0; i < w / 5; i++) {
        const phase = (i * .618 + t * (1.1 + i % 4 * .15)) % 1;
        const end = h * (.8 + i % 6 * .03), left = (i * 97.31) % w;
        const px = left + (1 - phase) * 24, py = phase * end;
        c.strokeStyle = silver(.18 + i % 5 * .09);
        c.beginPath();
        if (phase < .82) {
          c.moveTo(px, py);
          c.lineTo(px - 4, py + end * .16);
        } else {
          const p = (phase - .82) / .18;
          c.strokeStyle = silver(.5 * (1 - p));
          c.ellipse(left, end, p * 11, p * 1.6, 0, 0, tau);
        }
        c.stroke();
      }
    } else if (motif === 'cloud' || motif === 'wind') {
      const mist = motif === 'cloud';
      for (let i = 0; i < (mist ? 3 : 10); i++) {
        const base = h * (mist ? .24 + i * .21 : .18 + i * .068);
        const fade = c.createLinearGradient(0, base - h * .15, 0, base + h * .34);
        fade.addColorStop(0, silver(.25));
        fade.addColorStop(1, silver(0));
        c.beginPath();
        for (let u = 0; u <= 1.02; u += .01) {
          const phase = u * tau - t * (mist ? .38 + i * .1 : 1.7) + i * .52;
          c.lineTo(u * w, base + h * (.1 * Math.sin(phase) + .035 * Math.sin(phase * 3)));
        }
        c.strokeStyle = silver(mist ? .18 : .2 + i % 3 * .14);
        if (!mist) {
          c.setLineDash([w * .55, w * .45]);
          c.lineDashOffset = -w * (t * .36 + i * .19);
        }
        c.stroke();
        if (mist) {
          c.lineTo(w, h);
          c.lineTo(0, h);
          c.fillStyle = fade;
          c.fill();
        }
      }
    } else {
      const night = motif === 'night';
      halo(c, x, night ? h : y, h, night ? silver(.2) : 'rgba(255,232,179,.38)');
      if (night) {
        dot(c, x, y, h * .15, silver(.96));
        c.globalCompositeOperation = 'destination-out';
        dot(c, x + h * .06, y - h * .04, h * .14, '#000');
        c.globalCompositeOperation = 'source-over';
      } else {
        dot(c, x, y, h * .13, '#fff3d5');
        for (let i = 0; i < 36; i++) {
          const a = i * tau / 36 + t * .055, r = h * (.25 + i % 4 * .088);
          c.strokeStyle = i % 2 ? silver(.6) : '#ffeac680';
          c.beginPath();
          c.moveTo(x + Math.cos(a) * h * .18, y + Math.sin(a) * h * .18);
          c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
          c.stroke();
        }
      }
      for (let i = 1; i < w / 6; i++) {
        dot(c, (i * .618 % 1) * w, (i * .357 + (night ? 0 : t * .05)) % 1 * h,
          .5 + i % 3 * .24, silver(.58 + .4 * Math.sin(i + t * 2)));
      }
    }
  });
}

export function mountRouteHoloCanvas(canvas: HTMLCanvasElement, origin: string, destination: string, reducedMotion = false) {
  return mount(canvas, reducedMotion, (c, w, h, t) => {
    c.lineWidth = .65;
    for (let i = 1; i < 6; i++) {
      const y = h * i / 6;
      c.strokeStyle = silver(.07);
      c.beginPath(); c.moveTo(8, y); c.lineTo(w - 8, y); c.stroke();
    }
    for (let i = 1; i < 16; i++) {
      const x = w * i / 16;
      c.strokeStyle = silver(.045);
      c.beginPath(); c.moveTo(x, 3); c.lineTo(x, h - 3); c.stroke();
    }
    const left = Math.min(w * .17, 72), right = Math.max(left + 20, w - Math.min(w * .17, 72));
    const y0 = h * .72, y1 = h * .72, rise = h * .57;
    c.beginPath();
    c.moveTo(left, y0);
    c.quadraticCurveTo((left + right) / 2, Math.min(y0, y1) - rise, right, y1);
    const arc = c.createLinearGradient(left, 0, right, 0);
    arc.addColorStop(0, silver(.2)); arc.addColorStop(.5, silver(.85)); arc.addColorStop(1, silver(.3));
    c.strokeStyle = arc; c.lineWidth = 1.15; c.stroke();
    const progress = reducedMotion ? .68 : (t * .27) % 1;
    const px = left + (right - left) * progress;
    const py = y0 + (y1 - y0) * progress - 4 * rise * progress * (1 - progress);
    halo(c, px, py, 13, silver(.27)); dot(c, px, py, 1.7, '#f5fbff');
    [[left, origin, 'left'], [right, destination, 'right']].forEach(([xv, label, side]) => {
      const x = Number(xv);
      dot(c, x, y0, 3, '#f5fbff');
      c.strokeStyle = silver(.65); c.lineWidth = .7;
      c.beginPath(); c.arc(x, y0, 7, 0, tau); c.stroke();
      c.fillStyle = silver(.92); c.font = '11px system-ui, sans-serif';
      c.textAlign = side === 'left' ? 'left' : 'right';
      c.fillText(String(label || '未知地点').slice(0, 14), side === 'left' ? x - 8 : x + 8, h - 5);
    });
  });
}

export function mountConstellationHoloCanvas(canvas: HTMLCanvasElement, memoryCount: number, webCount: number, inferenceCount: number, reducedMotion = false) {
  return mount(canvas, reducedMotion, (c, w, h, t) => {
    const y = h * .48, left = 13, right = w - 13, core = w * .5;
    const lanes = [[left, y, silver(.65)], [core, y, '#f4fbff'], [right, y, silver(.65)]] as const;
    c.lineWidth = .8;
    c.strokeStyle = silver(.26);
    c.beginPath(); c.moveTo(left, y); c.lineTo(right, y); c.stroke();
    for (let i = 0; i < Math.min(memoryCount, 4); i++) {
      const ny = h * (.18 + i * .21);
      c.strokeStyle = silver(.2); c.beginPath(); c.moveTo(left, y); c.lineTo(w * (.22 + i * .035), ny); c.stroke();
    }
    for (let i = 0; i < Math.min(webCount, 4); i++) {
      const ny = h * (.18 + i * .21);
      c.strokeStyle = silver(.2); c.beginPath(); c.moveTo(right, y); c.lineTo(w * (.78 - i * .035), ny); c.stroke();
    }
    lanes.forEach(([x, ly, color], i) => {
      dot(c, x, ly, i === 1 ? 3 : 2, color);
      c.fillStyle = silver(.64); c.font = '9px system-ui, sans-serif';
      c.textAlign = i === 0 ? 'left' : i === 2 ? 'right' : 'center';
      c.fillText(i === 0 ? `记忆 ${memoryCount}` : i === 2 ? `信源 ${webCount}` : `推理 ${inferenceCount}`, x, h - 3);
    });
    for (let i = 0; i < 8; i++) {
      const progress = reducedMotion ? i / 8 : (t * .53 + i / 8) % 1;
      const x = left + progress * (right - left);
      dot(c, x, y + Math.sin(progress * tau * 2) * .8, i % 3 === 0 ? 1.5 : .85, silver(.4 + .55 * Math.sin(progress * Math.PI)));
    }
  });
}
