/* Slideshow video: the same slides as the carousel, cross-faded, with a nature sound underneath. */
import { execFileSync } from 'node:child_process';

export function makeSlideshow({ slides, sound, out, hold = 2.8, edge = 3.2, fade = 0.5 }) {
  const d = slides.map((_, i) => (i === 0 || i === slides.length - 1 ? edge : hold));
  const total = d.reduce((a, b) => a + b, 0) - fade * (slides.length - 1);
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  slides.forEach((f, i) => args.push('-loop', '1', '-framerate', '30', '-t', String(d[i] + 0.1), '-i', f));
  args.push('-i', sound);
  const parts = slides.map((_, i) => `[${i}:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,format=yuv420p[v${i}]`);
  let prev = 'v0', t = 0;
  for (let i = 1; i < slides.length; i++) {
    t += d[i - 1] - fade;
    parts.push(`[${prev}][v${i}]xfade=transition=fade:duration=${fade}:offset=${t.toFixed(3)}[x${i}]`);
    prev = `x${i}`;
  }
  parts.push(`[${slides.length}:a]atrim=0:${total.toFixed(3)},asetpts=N/SR/TB,afade=t=in:st=0:d=0.8,afade=t=out:st=${(total - 1.2).toFixed(3)}:d=1.2[a]`);
  args.push('-filter_complex', parts.join(';'), '-map', `[${prev}]`, '-map', '[a]', '-t', total.toFixed(3),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-r', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out);
  execFileSync('ffmpeg', args);
  return { seconds: Math.round(total * 10) / 10 };
}
