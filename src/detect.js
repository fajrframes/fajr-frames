/* Looks inside each photo before it is used: anything that shows a person, an animal or a vehicle
   (even small, from behind, or as a silhouette) is rejected, because tags alone miss them.
   Model: YOLOX-Tiny (Apache-2.0, Megvii), COCO classes, run on the CPU with ONNX Runtime. */
import ort from 'onnxruntime-node';
import { p } from './util.js';

export const INPUT = 416;
const COCO = ['person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee', 'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'bottle', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch', 'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone', 'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush'];

/* Minimum confidence at which a class blocks a photo. People get the lowest bar. */
const BLOCK = {
  person: 0.2, bird: 0.3, cat: 0.3, dog: 0.3, horse: 0.3, sheep: 0.3, cow: 0.3, elephant: 0.3, bear: 0.3, zebra: 0.3, giraffe: 0.3,
  car: 0.4, truck: 0.35, bus: 0.35, train: 0.35, motorcycle: 0.35, airplane: 0.35, bicycle: 0.4, 'traffic light': 0.45, 'stop sign': 0.45,
  'wine glass': 0.35, bottle: 0.5, 'teddy bear': 0.2, backpack: 0.35, handbag: 0.35, umbrella: 0.4, 'sports ball': 0.5, surfboard: 0.4, skis: 0.4, snowboard: 0.4, skateboard: 0.4, kite: 0.4, 'cell phone': 0.5, tv: 0.5, laptop: 0.5, chair: 0.45, couch: 0.45, bed: 0.45, 'dining table': 0.45, toilet: 0.4, refrigerator: 0.45, oven: 0.45, sink: 0.45
};

let session = null;
async function model() {
  session ??= await ort.InferenceSession.create(p('models', 'yolox_tiny.onnx'));
  return session;
}

/* rgb: Uint8Array of INPUT*INPUT*3 (letterboxed, padding 114), as made by the renderer. */
/* allow: classes that do not block (site photos may show birds or distant traffic, never people). */
export async function detect(rgb, allow = []) {
  const s = await model();
  const n = INPUT * INPUT, data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { data[i] = rgb[i * 3 + 2]; data[n + i] = rgb[i * 3 + 1]; data[2 * n + i] = rgb[i * 3]; }
  const out = await s.run({ images: new ort.Tensor('float32', data, [1, 3, INPUT, INPUT]) });
  const o = out.output.data, C = 85;
  const found = {};
  let row = 0;
  for (const stride of [8, 16, 32]) {
    const g = INPUT / stride;
    for (let k = 0; k < g * g; k++, row++) {
      const obj = o[row * C + 4];
      if (obj < 0.1) continue;
      for (let c = 0; c < 80; c++) {
        const score = obj * o[row * C + 5 + c];
        const name = COCO[c];
        if (BLOCK[name] !== undefined && !allow.includes(name) && score >= BLOCK[name] && score > (found[name] || 0)) found[name] = score;
      }
    }
  }
  return Object.entries(found).map(([label, score]) => ({ label, score: Math.round(score * 100) / 100 }));
}
