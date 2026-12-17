(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DxfEngine = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 3-ступенчатый прайс lazermetal.ru (ООО «СиМП»): [до 100 м, 100–500 м, от 500 м, врезание ₽]
  function t(t100, t500, t1000, pierce) {
    return { t100, t500, t1000, pierce };
  }

  const PRICE_MATRIX = {
    steel: {
      id: 'steel',
      name: 'Сталь углеродистая Г/К и Х/К',
      densityKgM3: 7850,
      rates: {
        '1.0': t(43, 26, 23, 0),
        '1.5': t(45, 31, 28, 0),
        '2.0': t(47, 36, 32, 0),
        '2.5': t(53, 45, 40, 0),
        '3.0': t(63, 52, 47, 0),
        '4.0': t(73, 59, 53, 0),
        '5.0': t(88, 69, 63, 0),
        '6.0': t(113, 80, 73, 0),
        '8.0': t(158, 103, 93, 0),
        '10.0': t(208, 173, 130, 0),
        '12.0': t(250, 198, 163, 0),
        '14.0': t(349, 263, 230, 0),
        '16.0': t(448, 328, 298, 0),
        '18.0': t(499, 420, 374, 10),
        '20.0': t(550, 495, 450, 10),
        '22.0': t(700, 650, 600, 12),
        '24.0': t(850, 800, 750, 12),
        '28.0': t(1050, 1000, 950, 15),
        '30.0': t(1550, 1450, 1410, 15),
      },
    },
    stainless: {
      id: 'stainless',
      name: 'Нержавеющая сталь',
      densityKgM3: 7900,
      rates: {
        '1.0': t(56, 43, 36, 0),
        '1.5': t(92, 68, 43, 0),
        '2.0': t(118, 83, 68, 0),
        '3.0': t(158, 128, 88, 0),
        '4.0': t(208, 158, 118, 0),
        '5.0': t(298, 208, 148, 0),
        '6.0': t(398, 298, 223, 0),
        '8.0': t(598, 448, 348, 0),
        '10.0': t(748, 598, 448, 0),
        '12.0': t(850, 750, 600, 10),
        '14.0': t(1050, 950, 750, 10),
      },
    },
    aluminum: {
      id: 'aluminum',
      name: 'Алюминий / дюраль (АМГ, АМЦ)',
      densityKgM3: 2700,
      rates: {
        '1.0': t(54, 44, 35, 0),
        '1.5': t(89, 61, 47, 0),
        '2.0': t(114, 81, 66, 0),
        '3.0': t(153, 124, 84, 0),
        '4.0': t(202, 153, 114, 0),
        '5.0': t(289, 202, 144, 0),
        '6.0': t(386, 289, 216, 0),
        '8.0': t(580, 435, 338, 0),
        '10.0': t(726, 580, 435, 0),
        '12.0': t(790, 670, 560, 10),
        '14.0': t(930, 810, 690, 10),
        '16.0': t(1070, 950, 830, 10),
      },
    },
    brass: {
      id: 'brass',
      name: 'Латунь',
      densityKgM3: 8500,
      rates: {
        '1.0': t(52, 40, 34, 0),
        '1.5': t(88, 68, 58, 0),
        '2.0': t(110, 85, 72, 0),
        '3.0': t(133, 103, 88, 0),
        '4.0': t(160, 124, 106, 0),
        '5.0': t(196, 152, 130, 0),
        '6.0': t(268, 208, 178, 0),
        '8.0': t(500, 420, 390, 7),
        '10.0': t(650, 590, 550, 7),
      },
    },
    copper: {
      id: 'copper',
      name: 'Медь',
      densityKgM3: 8960,
      rates: {
        '1.0': t(72, 55, 47, 0),
        '1.5': t(110, 85, 72, 0),
        '2.0': t(149, 116, 99, 0),
        '4.0': t(370, 300, 260, 5),
        '6.0': t(480, 400, 360, 7),
        '8.0': t(590, 500, 460, 7),
      },
    },
  };

  const ANNOTATION_TYPES = new Set([
    'TEXT', 'MTEXT', 'DIMENSION', 'LEADER', 'MULTILEADER', 'MLEADER',
    'HATCH', 'POINT', 'XLINE', 'RAY', 'SOLID', 'WIPEOUT', 'IMAGE',
  ]);

  const SHEET_MAX_W_MM = 3000;
  const SHEET_MAX_H_MM = 1500;
  const MIN_SAFE_HOLE_MM = 5.0;
  const WHOLESALE_CUT_THRESHOLD_M = 500;
  const DEFAULT_MIN_ORDER_RUB = 5000;
  const DEFAULT_ENGINEER_RATE_RUB = 1000;

  function dist2d(a, b) {
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  }

  function polylineLength(pts) {
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      total += dist2d(pts[i], pts[i + 1]);
    }
    return total;
  }

  function quantizePt(pt, tolMm) {
    const step = tolMm > 0 ? tolMm : 0.05;
    return [Math.round(pt[0] / step), Math.round(pt[1] / step)];
  }

  function ptKey(q) {
    return `${q[0]}:${q[1]}`;
  }

  function canonSegKey(p1, p2, tolMm) {
    const q1 = quantizePt(p1, tolMm);
    const q2 = quantizePt(p2, tolMm);
    if (q1[0] < q2[0] || (q1[0] === q2[0] && q1[1] <= q2[1])) {
      return `${q1[0]}:${q1[1]}|${q2[0]}:${q2[1]}`;
    }
    return `${q2[0]}:${q2[1]}|${q1[0]}:${q1[1]}`;
  }

  function toPairs(dxfString) {
    const lines = String(dxfString || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const pairs = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const code = parseInt(lines[i].trim(), 10);
      if (Number.isNaN(code)) continue;
      pairs.push([code, lines[i + 1].trim()]);
    }
    return pairs;
  }

  function parseEntityStream(pairs, startIdx, endMarkerValue) {
    const entities = [];
    let i = startIdx;
    while (i < pairs.length) {
      const [code, val] = pairs[i];
      if (code === 0 && (val === endMarkerValue || val === 'ENDSEC' || val === 'ENDBLK')) {
        break;
      }
      if (code === 0) {
        const type = val.toUpperCase();
        const raw = [];
        i++;
        while (i < pairs.length && pairs[i][0] !== 0) {
          raw.push(pairs[i]);
          i++;
        }
        if (type === 'POLYLINE') {
          const verts = [];
          while (i < pairs.length) {
            const [nc, nv] = pairs[i];
            if (nc === 0 && nv.toUpperCase() === 'VERTEX') {
              const vRaw = [];
              i++;
              while (i < pairs.length && pairs[i][0] !== 0) {
                vRaw.push(pairs[i]);
                i++;
              }
              verts.push(vRaw);
            } else if (nc === 0 && nv.toUpperCase() === 'SEQEND') {
              i++;
              while (i < pairs.length && pairs[i][0] !== 0) i++;
              break;
            } else {
              break;
            }
          }
          entities.push({ type: 'POLYLINE', raw, verts });
        } else {
          entities.push({ type, raw });
        }
        continue;
      }
      i++;
    }
    return { entities, nextIdx: i };
  }

  function parseDxfSections(dxfString) {
    const pairs = toPairs(dxfString);
    const blocks = {};
    let entities = [];
    let i = 0;

    while (i < pairs.length) {
      const [code, val] = pairs[i];
      if (code === 0 && val === 'SECTION' && i + 1 < pairs.length && pairs[i + 1][0] === 2) {
        const secName = pairs[i + 1][1].toUpperCase();
        i += 2;
        if (secName === 'BLOCKS') {
          while (i < pairs.length) {
            const [bc, bv] = pairs[i];
            if (bc === 0 && bv === 'ENDSEC') {
              i++;
              break;
            }
            if (bc === 0 && bv.toUpperCase() === 'BLOCK') {
              const bMeta = [];
              i++;
              while (i < pairs.length && pairs[i][0] !== 0) {
                bMeta.push(pairs[i]);
                i++;
              }
              let bName = '';
              let bx = 0;
              let by = 0;
              for (const [mc, mv] of bMeta) {
                if (mc === 2 || mc === 3) bName = bName || mv;
                else if (mc === 10) bx = parseFloat(mv) || 0;
                else if (mc === 20) by = parseFloat(mv) || 0;
              }
              const parsed = parseEntityStream(pairs, i, 'ENDBLK');
              i = parsed.nextIdx;
              if (i < pairs.length && pairs[i][0] === 0 && pairs[i][1].toUpperCase() === 'ENDBLK') {
                i++;
                while (i < pairs.length && pairs[i][0] !== 0) i++;
              }
              if (bName) {
                blocks[bName] = { baseX: bx, baseY: by, entities: parsed.entities };
              }
              continue;
            }
            i++;
          }
          continue;
        }
        if (secName === 'ENTITIES') {
          const parsed = parseEntityStream(pairs, i, 'ENDSEC');
          entities = parsed.entities;
          i = parsed.nextIdx;
          continue;
        }
      }
      i++;
    }

    return { blocks, entities };
  }

  function sampleBulgeSegment(p1, p2, bulge, steps = 24) {
    if (!bulge || Math.abs(bulge) < 1e-9) {
      return [p1, p2];
    }
    const dx = p2[0] - p1[0];
    const dy = p2[1] - p1[1];
    const chord = Math.hypot(dx, dy);
    if (chord < 1e-9) return [p1, p2];

    const cot = (1 / bulge - bulge) / 2;
    const cx = (p1[0] + p2[0]) / 2 - dy * cot;
    const cy = (p1[1] + p2[1]) / 2 + dx * cot;
    const radius = Math.hypot(p1[0] - cx, p1[1] - cy);
    const startAngle = Math.atan2(p1[1] - cy, p1[0] - cx);
    const sweep = 4 * Math.atan(bulge);

    const pts = [];
    for (let s = 0; s <= steps; s++) {
      const a = startAngle + (sweep * s) / steps;
      pts.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a)]);
    }
    return pts;
  }

  function bulgeArcLength(p1, p2, bulge) {
    const chord = dist2d(p1, p2);
    if (chord < 1e-9) return 0;
    if (!bulge || Math.abs(bulge) < 1e-9) return chord;
    const theta = 4 * Math.atan(Math.abs(bulge));
    const radius = chord / (2 * Math.sin(theta / 2));
    return radius * theta;
  }

  function evaluateBSpline(degree, knots, controlPts, weights, numSamples = 72) {
    const n = controlPts.length - 1;
    if (n < 1) return controlPts.slice();
    const p = Math.min(degree, n);
    if (knots.length < n + p + 2) {
      return controlPts.slice();
    }
    const uMin = knots[p];
    const uMax = knots[n + 1];
    if (!(uMax > uMin)) return controlPts.slice();

    const pts = [];
    for (let s = 0; s <= numSamples; s++) {
      let u = uMin + ((uMax - uMin) * s) / numSamples;
      if (s === numSamples) u = uMax - 1e-9;

      let k = p;
      for (let j = p; j <= n; j++) {
        if (u >= knots[j] && u < knots[j + 1]) {
          k = j;
          break;
        }
      }
      if (s === numSamples) k = n;

      const d = [];
      const w = [];
      for (let j = 0; j <= p; j++) {
        const idx = Math.max(0, Math.min(n, k - p + j));
        const wi = weights && weights[idx] != null ? weights[idx] : 1;
        d.push([controlPts[idx][0] * wi, controlPts[idx][1] * wi]);
        w.push(wi);
      }

      for (let r = 1; r <= p; r++) {
        for (let j = p; j >= r; j--) {
          const iLeft = k - p + j;
          const iRight = iLeft + 1 + p - r;
          const denom = knots[iRight] - knots[iLeft];
          const alpha = denom > 1e-12 ? (u - knots[iLeft]) / denom : 0;
          d[j] = [
            (1 - alpha) * d[j - 1][0] + alpha * d[j][0],
            (1 - alpha) * d[j - 1][1] + alpha * d[j][1],
          ];
          w[j] = (1 - alpha) * w[j - 1] + alpha * w[j];
        }
      }
      const wOut = w[p] || 1;
      pts.push([d[p][0] / wOut, d[p][1] / wOut]);
    }
    return pts;
  }

  function applyTransform(pt, tf) {
    if (!tf) return pt;
    const x = (pt[0] - tf.baseX) * tf.sx;
    const y = (pt[1] - tf.baseY) * tf.sy;
    const c = Math.cos(tf.rotRad);
    const s = Math.sin(tf.rotRad);
    return [x * c - y * s + tf.tx, x * s + y * c + tf.ty];
  }

  function buildAuditEntity(ent, blocks, tf, depth = 0) {
    const out = [];
    const type = ent.type;

    if (type === 'INSERT' && depth < 4) {
      let bName = '';
      let tx = 0, ty = 0, sx = 1, sy = 1, rotDeg = 0;
      for (const [c, v] of ent.raw) {
        if (c === 2) bName = v;
        else if (c === 10) tx = parseFloat(v) || 0;
        else if (c === 20) ty = parseFloat(v) || 0;
        else if (c === 41) sx = parseFloat(v) || 1;
        else if (c === 42) sy = parseFloat(v) || 1;
        else if (c === 50) rotDeg = parseFloat(v) || 0;
      }
      const blk = blocks[bName];
      if (blk) {
        const localTf = {
          baseX: blk.baseX,
          baseY: blk.baseY,
          tx,
          ty,
          sx,
          sy,
          rotRad: (rotDeg * Math.PI) / 180,
        };
        for (const child of blk.entities) {
          const nested = buildAuditEntity(child, blocks, localTf, depth + 1);
          for (const item of nested) {
            if (tf) {
              if (item.pts) item.pts = item.pts.map((p) => applyTransform(p, tf));
              if (item.center) item.center = applyTransform(item.center, tf);
              if (item.p1) item.p1 = applyTransform(item.p1, tf);
              if (item.p2) item.p2 = applyTransform(item.p2, tf);
            }
            out.push(item);
          }
        }
        return out;
      }
    }

    const scale = tf ? (Math.abs(tf.sx) + Math.abs(tf.sy)) / 2 : 1;

    if (type === 'LINE') {
      let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
      for (const [c, v] of ent.raw) {
        if (c === 10) x1 = parseFloat(v) || 0;
        else if (c === 20) y1 = parseFloat(v) || 0;
        else if (c === 11) x2 = parseFloat(v) || 0;
        else if (c === 21) y2 = parseFloat(v) || 0;
      }
      out.push({ type, p1: applyTransform([x1, y1], tf), p2: applyTransform([x2, y2], tf) });
      return out;
    }

    if (type === 'CIRCLE') {
      let cx = 0, cy = 0, r = 0;
      for (const [c, v] of ent.raw) {
        if (c === 10) cx = parseFloat(v) || 0;
        else if (c === 20) cy = parseFloat(v) || 0;
        else if (c === 40) r = Math.abs(parseFloat(v) || 0);
      }
      out.push({ type, center: applyTransform([cx, cy], tf), radius: r * scale });
      return out;
    }

    if (type === 'ARC') {
      let cx = 0, cy = 0, r = 0, a1 = 0, a2 = 0;
      for (const [c, v] of ent.raw) {
        if (c === 10) cx = parseFloat(v) || 0;
        else if (c === 20) cy = parseFloat(v) || 0;
        else if (c === 40) r = Math.abs(parseFloat(v) || 0);
        else if (c === 50) a1 = parseFloat(v) || 0;
        else if (c === 51) a2 = parseFloat(v) || 0;
      }
      let sweep = (a2 - a1) % 360;
      if (sweep < 0) sweep += 360;
      if (sweep === 0) sweep = 360;
      const steps = Math.max(12, Math.ceil((sweep / 360) * 64));
      const pts = [];
      for (let s = 0; s <= steps; s++) {
        const ang = ((a1 + (sweep * s) / steps) * Math.PI) / 180;
        pts.push(applyTransform([cx + r * Math.cos(ang), cy + r * Math.sin(ang)], tf));
      }
      out.push({ type, radius: r * scale, sweepDeg: sweep, pts });
      return out;
    }

    if (type === 'LWPOLYLINE') {
      let flags = 0;
      const vertices = [];
      let cur = null;
      for (const [c, v] of ent.raw) {
        if (c === 70) flags = parseInt(v, 10) || 0;
        else if (c === 10) {
          if (cur) vertices.push(cur);
          cur = { x: parseFloat(v) || 0, y: 0, bulge: 0 };
        } else if (c === 20 && cur) {
          cur.y = parseFloat(v) || 0;
        } else if (c === 42 && cur) {
          cur.bulge = parseFloat(v) || 0;
        }
      }
      if (cur) vertices.push(cur);
      const closed = Boolean(flags & 1);
      out.push({
        type,
        closed,
        vertices: vertices.map((vt) => {
          const p = applyTransform([vt.x, vt.y], tf);
          return { x: p[0], y: p[1], bulge: vt.bulge };
        }),
      });
      return out;
    }

    if (type === 'POLYLINE') {
      let flags = 0;
      for (const [c, v] of ent.raw) {
        if (c === 70) flags = parseInt(v, 10) || 0;
      }
      const vertices = [];
      for (const vRaw of ent.verts || []) {
        let vx = 0, vy = 0, bulge = 0;
        for (const [c, v] of vRaw) {
          if (c === 10) vx = parseFloat(v) || 0;
          else if (c === 20) vy = parseFloat(v) || 0;
          else if (c === 42) bulge = parseFloat(v) || 0;
        }
        const p = applyTransform([vx, vy], tf);
        vertices.push({ x: p[0], y: p[1], bulge });
      }
      out.push({ type, closed: Boolean(flags & 1), vertices });
      return out;
    }

    if (type === 'ELLIPSE') {
      let cx = 0, cy = 0, mx = 0, my = 0, ratio = 1, p1 = 0, p2 = 2 * Math.PI;
      for (const [c, v] of ent.raw) {
        if (c === 10) cx = parseFloat(v) || 0;
        else if (c === 20) cy = parseFloat(v) || 0;
        else if (c === 11) mx = parseFloat(v) || 0;
        else if (c === 21) my = parseFloat(v) || 0;
        else if (c === 40) ratio = parseFloat(v) || 1;
        else if (c === 41) p1 = parseFloat(v) || 0;
        else if (c === 42) p2 = parseFloat(v);
      }
      if (Number.isNaN(p2)) p2 = 2 * Math.PI;
      let span = p2 - p1;
      if (span <= 0) span += 2 * Math.PI;
      const closed = Math.abs(span - 2 * Math.PI) < 1e-4;
      const steps = 72;
      const pts = [];
      for (let s = 0; s <= steps; s++) {
        const t = p1 + (span * s) / steps;
        const px = cx + mx * Math.cos(t) - my * ratio * Math.sin(t);
        const py = cy + my * Math.cos(t) + mx * ratio * Math.sin(t);
        pts.push(applyTransform([px, py], tf));
      }
      out.push({ type, closed, pts });
      return out;
    }

    if (type === 'SPLINE') {
      let flags = 0, degree = 3;
      const knots = [];
      const ctrl = [];
      const weights = [];
      const fit = [];
      let curCtrl = null;
      let curFit = null;
      for (const [c, v] of ent.raw) {
        if (c === 70) flags = parseInt(v, 10) || 0;
        else if (c === 71) degree = parseInt(v, 10) || 3;
        else if (c === 40) knots.push(parseFloat(v) || 0);
        else if (c === 41) weights.push(parseFloat(v) || 1);
        else if (c === 10) {
          if (curCtrl) ctrl.push(curCtrl);
          curCtrl = [parseFloat(v) || 0, 0];
        } else if (c === 20 && curCtrl) {
          curCtrl[1] = parseFloat(v) || 0;
        } else if (c === 11) {
          if (curFit) fit.push(curFit);
          curFit = [parseFloat(v) || 0, 0];
        } else if (c === 21 && curFit) {
          curFit[1] = parseFloat(v) || 0;
        }
      }
      if (curCtrl) ctrl.push(curCtrl);
      if (curFit) fit.push(curFit);

      let pts = [];
      if (ctrl.length >= 2 && knots.length >= ctrl.length + degree + 1) {
        pts = evaluateBSpline(degree, knots, ctrl, weights.length === ctrl.length ? weights : null, 72);
      } else if (fit.length >= 2) {
        pts = fit;
      } else {
        pts = ctrl;
      }
      out.push({
        type,
        closed: Boolean(flags & 1),
        pts: pts.map((p) => applyTransform(p, tf)),
      });
      return out;
    }

    out.push({ type, raw: ent.raw });
    return out;
  }

  function auditDxfText(dxfString, options = {}) {
    const materialId = options.material || 'steel';
    const matInfo = PRICE_MATRIX[materialId] || PRICE_MATRIX.steel;
    const thicknessMm = Number(options.thicknessMm ?? 3.0);
    const densityKgM3 = Number(options.densityKgM3 ?? matInfo.densityKgM3);
    const tolMm = Number(options.tolMm ?? 0.05);
    const fileName = options.fileName || 'drawing.dxf';

    const { blocks, entities } = parseDxfSections(dxfString);
    const flattened = [];
    for (const ent of entities) {
      for (const item of buildAuditEntity(ent, blocks, null, 0)) {
        flattened.push(item);
      }
    }

    let cutLengthMm = 0;
    let closedLoops = 0;
    let smallHoles = 0;
    let holesUnder5mm = 0;
    let nonCutAnnotations = 0;
    const entityCounts = {};
    const allPoints = [];
    const segmentCounts = new Map();
    const openEdges = [];
    const svgPrimitives = [];
    const svgIssues = [];
    const qCoordMap = new Map();

    function registerPt(q, pt) {
      const k = ptKey(q);
      if (!qCoordMap.has(k)) qCoordMap.set(k, pt);
      return k;
    }

    function addOpenChain(pStart, pEnd) {
      const q1 = quantizePt(pStart, tolMm);
      const q2 = quantizePt(pEnd, tolMm);
      const k1 = registerPt(q1, pStart);
      const k2 = registerPt(q2, pEnd);
      if (k1 === k2) {
        closedLoops += 1;
      } else {
        openEdges.push([k1, k2]);
      }
    }

    function incKey(key, issueMeta) {
      const prev = segmentCounts.get(key) || { count: 0, meta: issueMeta };
      prev.count += 1;
      segmentCounts.set(key, prev);
    }

    for (const item of flattened) {
      const etype = item.type;
      entityCounts[etype] = (entityCounts[etype] || 0) + 1;

      if (ANNOTATION_TYPES.has(etype)) {
        nonCutAnnotations += 1;
        continue;
      }

      if (etype === 'LINE') {
        const len = dist2d(item.p1, item.p2);
        if (len <= 1e-6) continue;
        cutLengthMm += len;
        allPoints.push(item.p1, item.p2);
        svgPrimitives.push({ kind: 'polyline', pts: [item.p1, item.p2], closed: false });
        incKey(`SEG|${canonSegKey(item.p1, item.p2, tolMm)}`, {
          kind: 'duplicate',
          x: (item.p1[0] + item.p2[0]) / 2,
          y: (item.p1[1] + item.p2[1]) / 2,
          label: 'Дубль линии',
        });
        addOpenChain(item.p1, item.p2);
        continue;
      }

      if (etype === 'CIRCLE') {
        const r = item.radius;
        if (r <= 1e-6) continue;
        const [cx, cy] = item.center;
        const diam = 2 * r;
        cutLengthMm += 2 * Math.PI * r;
        closedLoops += 1;
        allPoints.push([cx - r, cy - r], [cx + r, cy + r]);
        const isSmall = diam < thicknessMm;
        const isUnder5 = diam < MIN_SAFE_HOLE_MM;
        if (isSmall) smallHoles += 1;
        if (isUnder5) {
          holesUnder5mm += 1;
          svgIssues.push({
            kind: 'small_hole',
            x: cx,
            y: cy,
            r,
            label: `Отверстие Ø${diam.toFixed(1)} мм (< 5 мм)`,
          });
        }
        svgPrimitives.push({ kind: 'circle', cx, cy, r, issue: isUnder5 });
        const qc = quantizePt([cx, cy], tolMm);
        const qr = Math.round(r / (tolMm > 0 ? tolMm : 0.05));
        incKey(`CIRCLE|${qc[0]}:${qc[1]}|${qr}`, {
          kind: 'duplicate',
          x: cx,
          y: cy,
          label: 'Дубль окружности',
        });
        continue;
      }

      if (etype === 'ARC') {
        if (item.radius <= 1e-6 || !item.pts || item.pts.length < 2) continue;
        cutLengthMm += item.radius * ((item.sweepDeg * Math.PI) / 180);
        allPoints.push(...item.pts);
        svgPrimitives.push({ kind: 'polyline', pts: item.pts, closed: false });
        const mid = item.pts[Math.floor(item.pts.length / 2)];
        const qMid = quantizePt(mid, tolMm);
        incKey(`ARC|${canonSegKey(item.pts[0], item.pts[item.pts.length - 1], tolMm)}|${qMid[0]}:${qMid[1]}`, {
          kind: 'duplicate',
          x: mid[0],
          y: mid[1],
          label: 'Дубль дуги',
        });
        addOpenChain(item.pts[0], item.pts[item.pts.length - 1]);
        continue;
      }

      if (etype === 'LWPOLYLINE' || etype === 'POLYLINE') {
        const verts = item.vertices || [];
        if (verts.length < 2) continue;
        let isClosed = Boolean(item.closed);
        const pFirst = [verts[0].x, verts[0].y];
        const pLast = [verts[verts.length - 1].x, verts[verts.length - 1].y];
        if (!isClosed && dist2d(pFirst, pLast) <= tolMm) {
          isClosed = true;
        }
        const pairCount = isClosed ? verts.length : Math.max(0, verts.length - 1);
        const polyPts = [];
        for (let idx = 0; idx < pairCount; idx++) {
          const va = verts[idx];
          const vb = verts[(idx + 1) % verts.length];
          const pa = [va.x, va.y];
          const pb = [vb.x, vb.y];
          cutLengthMm += bulgeArcLength(pa, pb, va.bulge);
          const sampled = sampleBulgeSegment(pa, pb, va.bulge, 24);
          if (idx === 0) polyPts.push(...sampled);
          else polyPts.push(...sampled.slice(1));

          if (Math.abs(va.bulge || 0) < 1e-9 && dist2d(pa, pb) > 1e-6) {
            incKey(`SEG|${canonSegKey(pa, pb, tolMm)}`, {
              kind: 'duplicate',
              x: (pa[0] + pb[0]) / 2,
              y: (pa[1] + pb[1]) / 2,
              label: 'Дубль сегмента полилинии',
            });
          }
        }
        if (polyPts.length < 2) continue;
        allPoints.push(...polyPts);
        svgPrimitives.push({ kind: 'polyline', pts: polyPts, closed: isClosed });
        if (isClosed) closedLoops += 1;
        else addOpenChain(polyPts[0], polyPts[polyPts.length - 1]);
        continue;
      }

      if (etype === 'ELLIPSE' || etype === 'SPLINE') {
        const pts = item.pts || [];
        if (pts.length < 2) continue;
        cutLengthMm += polylineLength(pts);
        allPoints.push(...pts);
        let isClosed = Boolean(item.closed);
        if (!isClosed && dist2d(pts[0], pts[pts.length - 1]) <= tolMm) {
          isClosed = true;
        }
        svgPrimitives.push({ kind: 'polyline', pts, closed: isClosed });
        const midPt = pts[Math.floor(pts.length / 2)];
        svgIssues.push({
          kind: 'spline_ellipse',
          x: midPt[0],
          y: midPt[1],
          label: `${etype} (заменить на дуги/полилинии)`,
        });
        if (isClosed) closedLoops += 1;
        else addOpenChain(pts[0], pts[pts.length - 1]);
      }
    }

    // Undirected graph analysis for open/connected chains
    const adj = new Map();
    for (const [u, v] of openEdges) {
      if (!adj.has(u)) adj.set(u, new Set());
      if (!adj.has(v)) adj.set(v, new Set());
      adj.get(u).add(v);
      adj.get(v).add(u);
    }

    const visited = new Set();
    let openContours = 0;
    let edgeComponents = 0;
    for (const node of adj.keys()) {
      if (visited.has(node)) continue;
      edgeComponents += 1;
      const compNodes = [];
      const queue = [node];
      visited.add(node);
      while (queue.length > 0) {
        const cur = queue.shift();
        compNodes.push(cur);
        for (const nxt of adj.get(cur)) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            queue.push(nxt);
          }
        }
      }
      const openEndpoints = compNodes.filter((n) => adj.get(n).size !== 2);
      if (openEndpoints.length > 0) {
        openContours += 1;
        for (const ep of openEndpoints) {
          const coord = qCoordMap.get(ep);
          if (coord) {
            svgIssues.push({
              kind: 'open_end',
              x: coord[0],
              y: coord[1],
              label: 'Разрыв контура',
            });
          }
        }
      }
    }

    let duplicateSegments = 0;
    for (const entry of segmentCounts.values()) {
      if (entry.count > 1) {
        duplicateSegments += entry.count - 1;
        if (entry.meta) svgIssues.push(entry.meta);
      }
    }

    const pierces = closedLoops + edgeComponents;
    let minX = 0, maxX = 0, minY = 0, maxY = 0;
    if (allPoints.length > 0) {
      minX = maxX = allPoints[0][0];
      minY = maxY = allPoints[0][1];
      for (const p of allPoints) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      }
    }
    const bboxWidthMm = maxX - minX;
    const bboxHeightMm = maxY - minY;
    const fitsSheet = (bboxWidthMm <= SHEET_MAX_W_MM && bboxHeightMm <= SHEET_MAX_H_MM)
      || (bboxHeightMm <= SHEET_MAX_W_MM && bboxWidthMm <= SHEET_MAX_H_MM);
    const exceedsSheet = allPoints.length > 0 && !fitsSheet;

    const cutLengthM = cutLengthMm / 1000;
    const bboxAreaM2 = (bboxWidthMm * bboxHeightMm) / 1_000_000;
    const bboxMassKg = bboxAreaM2 * (thicknessMm / 1000) * densityKgM3;
    const splinesAndEllipses = (entityCounts.SPLINE || 0) + (entityCounts.ELLIPSE || 0);
    const hasDefects = openContours > 0
      || duplicateSegments > 0
      || holesUnder5mm > 0
      || nonCutAnnotations > 0
      || splinesAndEllipses > 0
      || exceedsSheet;

    return {
      fileName,
      material: materialId,
      thicknessMm: Number(thicknessMm.toFixed(3)),
      densityKgM3: Number(densityKgM3.toFixed(2)),
      cutLengthMm: Number(cutLengthMm.toFixed(3)),
      cutLengthM: Number(cutLengthM.toFixed(4)),
      pierces,
      closedContours: closedLoops + Math.max(0, edgeComponents - openContours),
      openContours,
      duplicateSegments,
      smallHoles,
      holesUnder5mm,
      nonCutAnnotations,
      splinesAndEllipses,
      exceedsSheet,
      hasDefects,
      bboxWidthMm: Number(bboxWidthMm.toFixed(2)),
      bboxHeightMm: Number(bboxHeightMm.toFixed(2)),
      bboxAreaM2: Number(bboxAreaM2.toFixed(5)),
      bboxMassKg: Number(bboxMassKg.toFixed(4)),
      bounds: { minX, minY, maxX, maxY },
      entityCounts,
      svgPrimitives,
      svgIssues,
    };
  }

  function getRateEntry(materialId, thicknessMm) {
    const mat = PRICE_MATRIX[materialId];
    if (!mat) return null;
    const key = Number(thicknessMm).toFixed(1);
    return mat.rates[key] ?? null;
  }

  function getTierForLength(totalCutLengthM) {
    if (totalCutLengthM >= 500) {
      return { key: 't1000', label: 'от 500 м' };
    }
    if (totalCutLengthM >= 100) {
      return { key: 't500', label: '100–500 м' };
    }
    return { key: 't100', label: 'до 100 м' };
  }

  function getRatePerMeter(materialId, thicknessMm, totalCutLengthM = 0) {
    const entry = getRateEntry(materialId, thicknessMm);
    if (!entry) return null;
    const tier = getTierForLength(totalCutLengthM);
    return entry[tier.key];
  }

  function getDefaultPierceRub(materialId, thicknessMm) {
    const entry = getRateEntry(materialId, thicknessMm);
    return entry ? entry.pierce : 0;
  }

  function calculateQuote(items, options = {}) {
    const materialId = options.material || 'steel';
    const mat = PRICE_MATRIX[materialId] || PRICE_MATRIX.steel;
    const thicknessMm = Number(options.thicknessMm ?? 2.0);
    const minOrderRub = Number(options.minOrderRub ?? DEFAULT_MIN_ORDER_RUB);
    const includeEngineerFee = Boolean(options.includeEngineerFee);
    const engineerHourRate = Number(options.engineerHourRate ?? DEFAULT_ENGINEER_RATE_RUB);

    let totalCutLengthM = 0;
    let totalPierces = 0;
    let totalMassKg = 0;
    let totalAreaM2 = 0;
    let totalOpenContours = 0;
    let totalDuplicates = 0;
    let totalHolesUnder5mm = 0;
    let totalAnnotations = 0;
    let totalSplinesAndEllipses = 0;
    let filesWithDefects = 0;

    for (const entry of items || []) {
      const audit = entry.audit;
      const qty = Math.max(1, parseInt(entry.qty, 10) || 1);
      totalCutLengthM += audit.cutLengthM * qty;
      totalPierces += audit.pierces * qty;
      totalMassKg += audit.bboxMassKg * qty;
      totalAreaM2 += audit.bboxAreaM2 * qty;
      totalOpenContours += audit.openContours;
      totalDuplicates += audit.duplicateSegments;
      totalHolesUnder5mm += audit.holesUnder5mm;
      totalAnnotations += audit.nonCutAnnotations;
      totalSplinesAndEllipses += audit.splinesAndEllipses || 0;
      if (audit.hasDefects) filesWithDefects += 1;
    }

    const tierInfo = getTierForLength(totalCutLengthM);
    const matrixRate = getRatePerMeter(materialId, thicknessMm, totalCutLengthM);
    const ratePerMeterRub = Number(
      options.customRatePerMeter != null ? options.customRatePerMeter : (matrixRate ?? 47)
    );
    const piercePriceRub = Number(
      options.piercePrice != null ? options.piercePrice : getDefaultPierceRub(materialId, thicknessMm)
    );

    const lineItems = [];
    for (const entry of items || []) {
      const audit = entry.audit;
      const qty = Math.max(1, parseInt(entry.qty, 10) || 1);
      const cutM = audit.cutLengthM * qty;
      const pierces = audit.pierces * qty;
      const massKg = audit.bboxMassKg * qty;
      const cutCost = cutM * ratePerMeterRub;
      const pierceCost = pierces * piercePriceRub;

      lineItems.push({
        fileName: audit.fileName,
        qty,
        bboxWidthMm: audit.bboxWidthMm,
        bboxHeightMm: audit.bboxHeightMm,
        cutLengthM: Number(cutM.toFixed(3)),
        pierces,
        massKg: Number(massKg.toFixed(3)),
        cutCostRub: Number(cutCost.toFixed(2)),
        pierceCostRub: Number(pierceCost.toFixed(2)),
        subtotalRub: Number((cutCost + pierceCost).toFixed(2)),
        hasDefects: audit.hasDefects,
      });
    }

    const cutCostRub = totalCutLengthM * ratePerMeterRub;
    const pierceCostRub = totalPierces * piercePriceRub;
    const engineerCleanupFeeRub = includeEngineerFee && filesWithDefects > 0
      ? filesWithDefects * engineerHourRate
      : 0;

    const rawWorkCost = cutCostRub + pierceCostRub + engineerCleanupFeeRub;
    const minOrderApplied = rawWorkCost > 0 && minOrderRub > 0 && rawWorkCost < minOrderRub;
    const totalRub = minOrderApplied ? minOrderRub : rawWorkCost;

    return {
      material: materialId,
      materialName: mat.name,
      thicknessMm,
      volumeTierKey: tierInfo.key,
      volumeTierLabel: tierInfo.label,
      ratePerMeterRub,
      piercePriceRub,
      minOrderRub,
      minOrderApplied,
      totalCutLengthM: Number(totalCutLengthM.toFixed(3)),
      totalPierces,
      totalMassKg: Number(totalMassKg.toFixed(3)),
      totalAreaM2: Number(totalAreaM2.toFixed(4)),
      cutCostRub: Number(cutCostRub.toFixed(2)),
      pierceCostRub: Number(pierceCostRub.toFixed(2)),
      engineerCleanupFeeRub: Number(engineerCleanupFeeRub.toFixed(2)),
      totalRub: Number(totalRub.toFixed(2)),
      wholesaleDiscountEligible: totalCutLengthM >= WHOLESALE_CUT_THRESHOLD_M,
      defectsSummary: {
        filesWithDefects,
        totalOpenContours,
        totalDuplicates,
        totalHolesUnder5mm,
        totalAnnotations,
        totalSplinesAndEllipses,
      },
      lineItems,
    };
  }

  function buildCsvReport(quote) {
    const header = [
      'Файл', 'Кол-во', 'Габарит X (мм)', 'Габарит Y (мм)',
      'Длина реза (м)', 'Врезки (шт)', 'Масса (кг)', 'Стоимость реза с НДС (руб)', 'Статус DXF',
    ];
    const rows = [header.join(';')];
    for (const item of quote.lineItems) {
      rows.push([
        `"${String(item.fileName).replace(/"/g, '""')}"`,
        item.qty,
        item.bboxWidthMm,
        item.bboxHeightMm,
        item.cutLengthM,
        item.pierces,
        item.massKg,
        item.subtotalRub,
        item.hasDefects ? 'Требует проверки' : 'Готов к резке',
      ].join(';'));
    }
    rows.push([
      'Итого',
      '',
      '',
      '',
      quote.totalCutLengthM,
      quote.totalPierces,
      quote.totalMassKg,
      quote.totalRub,
      `Тариф ${quote.volumeTierLabel} (с НДС 20%)`,
    ].join(';'));
    return '\uFEFF' + rows.join('\r\n');
  }

  function wrapDxf(entitiesLines) {
    return [
      '0', 'SECTION', '2', 'HEADER',
      '9', '$INSUNITS', '70', '4',
      '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      ...entitiesLines,
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');
  }

  const DEMO_DXFS = {
    cassette: {
      id: 'cassette',
      title: 'Фасадная кассета 600×400',
      subtitle: 'Чистый DXF без ошибок',
      fileName: 'fasad_kasseta_600x400.dxf',
      dxf: wrapDxf([
        '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
        '10', '0', '20', '0',
        '10', '600', '20', '0',
        '10', '600', '20', '400',
        '10', '0', '20', '400',
        '0', 'CIRCLE', '8', '0', '10', '30', '20', '30', '40', '3.5',
        '0', 'CIRCLE', '8', '0', '10', '570', '20', '30', '40', '3.5',
        '0', 'CIRCLE', '8', '0', '10', '570', '20', '370', '40', '3.5',
        '0', 'CIRCLE', '8', '0', '10', '30', '20', '370', '40', '3.5',
        '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
        '10', '150', '20', '120',
        '10', '450', '20', '120',
        '10', '450', '20', '280',
        '10', '150', '20', '280',
      ]),
    },
    bracket_errors: {
      id: 'bracket_errors',
      title: 'Кронштейн с ошибками DXF',
      subtitle: 'Разрыв, дубль, Ø3 мм, текст',
      fileName: 'kronshtein_s_oshibkami.dxf',
      dxf: wrapDxf([
        // Open perimeter (missing closing segment on left edge) + duplicate bottom edge
        '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '260', '21', '0',
        '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '260', '21', '0',
        '0', 'LINE', '8', '0', '10', '260', '20', '0', '11', '260', '21', '140',
        '0', 'LINE', '8', '0', '10', '260', '20', '140', '11', '0', '21', '140',
        // Small holes Ø3mm (< 5mm rule)
        '0', 'CIRCLE', '8', '0', '10', '40', '20', '70', '40', '1.5',
        '0', 'CIRCLE', '8', '0', '10', '220', '20', '70', '40', '1.5',
        // Valid Ø16mm cutout
        '0', 'CIRCLE', '8', '0', '10', '130', '20', '70', '40', '8',
        // Non-cut text & dimension
        '0', 'TEXT', '8', '0', '10', '85', '20', '115', '40', '8', '1', 'ГИБ 90 ГРАД',
      ]),
    },
    flange: {
      id: 'flange',
      title: 'Фланец Ø240 мм (8 отв.)',
      subtitle: 'Серийная деталь с отв. Ø12',
      fileName: 'flanec_d240_8otv.dxf',
      dxf: (() => {
        const lines = [
          '0', 'CIRCLE', '8', '0', '10', '120', '20', '120', '40', '120',
          '0', 'CIRCLE', '8', '0', '10', '120', '20', '120', '40', '50',
        ];
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const x = (120 + 85 * Math.cos(a)).toFixed(3);
          const y = (120 + 85 * Math.sin(a)).toFixed(3);
          lines.push('0', 'CIRCLE', '8', '0', '10', x, '20', y, '40', '6');
        }
        return wrapDxf(lines);
      })(),
    },
  };

  return {
    PRICE_MATRIX,
    MIN_SAFE_HOLE_MM,
    SHEET_MAX_W_MM,
    SHEET_MAX_H_MM,
    WHOLESALE_CUT_THRESHOLD_M,
    DEFAULT_MIN_ORDER_RUB,
    DEFAULT_ENGINEER_RATE_RUB,
    DEMO_DXFS,
    parseDxfSections,
    auditDxfText,
    getRateEntry,
    getTierForLength,
    getRatePerMeter,
    getDefaultPierceRub,
    calculateQuote,
    buildCsvReport,
  };
}));
