import { getAllEffects } from '../text-effects';
import { isRTL, processBiDiText } from '../utils/arabicShaper';

function traceShapePath(ctx, path) {
  if (path.type === 'rect') {
    if (path.roundness) {
      ctx.roundRect(path.x - path.width / 2, path.y - path.height / 2, path.width, path.height, path.roundness);
    } else {
      ctx.rect(path.x - path.width / 2, path.y - path.height / 2, path.width, path.height);
    }
  } else if (path.type === 'ellipse') {
    ctx.ellipse(path.x, path.y, path.rx, path.ry, 0, 0, Math.PI * 2);
  } else if (path.type === 'path' && path.points && path.points.length > 0) {
    ctx.moveTo(path.points[0].x, path.points[0].y);
    const segmentTo = (prev, pt) => {
      if (pt.handleIn && prev.handleOut) {
        ctx.bezierCurveTo(
          prev.x + prev.handleOut.x, prev.y + prev.handleOut.y,
          pt.x + pt.handleIn.x, pt.y + pt.handleIn.y,
          pt.x, pt.y
        );
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    };
    for (let j = 1; j < path.points.length; j++) segmentTo(path.points[j - 1], path.points[j]);
    if (path.closed) {
      const first = path.points[0];
      const last = path.points[path.points.length - 1];
      if (first.handleIn && last.handleOut) segmentTo(last, first);
      else ctx.closePath();
    }
  }
}

export function drawShapeContent(ctx, track, clip) {
  const paths = clip.paths || [];
  if (paths.length === 0) return;
  ctx.beginPath();
  paths.forEach((path) => traceShapePath(ctx, path));
  const fillColor = clip.fill || track.fill || track.color || '#ffab40';
  if (fillColor && fillColor !== 'none') {
    ctx.fillStyle = fillColor;
    ctx.fill();
  }
  const strokeWidth = clip.strokeWidth ?? track.strokeWidth ?? 0;
  const strokeColor = clip.stroke || track.stroke || '#ffffff';
  if (strokeWidth > 0 && strokeColor && strokeColor !== 'none') {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = strokeWidth;
    ctx.stroke();
  }
}

export function applyMaskClip(ctx, track, transform) {
  if (!track.masks || track.masks.length === 0) return;
  ctx.beginPath();
  track.masks.forEach((mask) => {
    const mx = transform[`mask_${mask.id}_x`] ?? mask.x;
    const my = transform[`mask_${mask.id}_y`] ?? mask.y;
    const baseW = mask.width ?? (mask.rx ? mask.rx * 2 : 200);
    const baseH = mask.height ?? (mask.ry ? mask.ry * 2 : 200);
    const exp = (transform[`mask_${mask.id}_expansion`] ?? 100) / 100;
    const finalW = (transform[`mask_${mask.id}_width`] ?? baseW) * exp;
    const finalH = (transform[`mask_${mask.id}_height`] ?? baseH) * exp;

    if (mask.type === 'rect') {
      if (mask.roundness) ctx.roundRect(mx - finalW / 2, my - finalH / 2, finalW, finalH, mask.roundness);
      else ctx.rect(mx - finalW / 2, my - finalH / 2, finalW, finalH);
    } else if (mask.type === 'ellipse') {
      ctx.ellipse(mx, my, Math.max(0.1, finalW / 2), Math.max(0.1, finalH / 2), 0, 0, Math.PI * 2);
    } else if (mask.type === 'path' && mask.points && mask.points.length > 0) {
      const offX = mx - (mask.x || 0);
      const offY = my - (mask.y || 0);
      ctx.moveTo(mask.points[0].x + offX, mask.points[0].y + offY);
      for (let j = 1; j < mask.points.length; j++) {
        const pt = mask.points[j];
        const prev = mask.points[j - 1];
        if (pt.handleIn && prev.handleOut) {
          ctx.bezierCurveTo(
            prev.x + prev.handleOut.x + offX, prev.y + prev.handleOut.y + offY,
            pt.x + pt.handleIn.x + offX, pt.y + pt.handleIn.y + offY,
            pt.x + offX, pt.y + offY
          );
        } else {
          ctx.lineTo(pt.x + offX, pt.y + offY);
        }
      }
      if (mask.closed) ctx.closePath();
    }
  });
  ctx.clip();
}

function collectCharEffectControls(effect, transform) {
  const controls = {};
  (effect.controls || []).forEach((ctrl) => {
    controls[ctrl.id] = transform[`effect_${effect.instanceId}_${ctrl.id}`] ?? ctrl.default;
  });
  return controls;
}

export function drawTextContent(ctx, track, clip, transform, localTime, pxScale) {
  const opts = track.textOptions;
  if (!opts || !opts.text) return;

  const currentFontSize = transform.fontSize !== undefined ? transform.fontSize : (opts.fontSize || 100);
  const currentStrokeWidth = transform.strokeWidth !== undefined ? transform.strokeWidth : (opts.strokeWidth ?? 0);
  const currentLineHeight = transform.lineHeight !== undefined ? transform.lineHeight : (opts.lineHeight || 1.2);
  const currentTracking = transform.tracking !== undefined ? transform.tracking : (opts.tracking || 0);

  const rangeStart = transform.rangeStart ?? 0;
  const rangeEnd = transform.rangeEnd ?? 100;
  const rangeOffset = transform.rangeOffset ?? 0;
  const rangeSmoothness = Math.max(1, transform.rangeSmoothness ?? 100);
  const rStart = Math.min(rangeStart, rangeEnd) + rangeOffset;
  const rEnd = Math.max(rangeStart, rangeEnd) + rangeOffset;

  const animCharOffsetX = transform.charOffsetX ?? 0;
  const animCharOffsetY = transform.charOffsetY ?? 0;
  const animCharScaleX = transform.charScaleX ?? (transform.charScale ?? 1);
  const animCharScaleY = transform.charScaleY ?? (transform.charScale ?? 1);
  const animCharRotation = transform.charRotation ?? 0;
  const animCharOpacity = transform.charOpacity ?? 100;
  const textSkew = transform.textSkew ?? 0;
  const textBlur = transform.textBlur ?? 0;

  ctx.font = `${opts.fontWeight || 'normal'} ${currentFontSize}px ${opts.fontFamily}`;
  ctx.fillStyle = opts.fillColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (textBlur > 0) {
    const existingFilter = ctx.filter && ctx.filter !== 'none' ? `${ctx.filter} ` : '';
    ctx.filter = `${existingFilter}blur(${textBlur * pxScale}px)`;
  }

  if (opts.shadowEnabled) {
    ctx.shadowColor = opts.shadowColor || 'rgba(0, 0, 0, 0.8)';
    ctx.shadowBlur = (opts.shadowBlur ?? 8) * pxScale;
    ctx.shadowOffsetX = (opts.shadowOffsetX ?? 2) * pxScale;
    ctx.shadowOffsetY = (opts.shadowOffsetY ?? 2) * pxScale;
  }

  let processedText = opts.text;
  if (opts.textTransform === 'uppercase') processedText = processedText.toUpperCase();
  else if (opts.textTransform === 'lowercase') processedText = processedText.toLowerCase();
  else if (opts.textTransform === 'capitalize') processedText = processedText.replace(/\b\w/g, (l) => l.toUpperCase());

  const textAlign = opts.align || 'center';
  const lines = processedText.split('\n');
  const lineHeightPx = currentFontSize * currentLineHeight;
  const startY = -((lines.length - 1) / 2) * lineHeightPx;

  const allEffects = getAllEffects();
  const charEffects = (track.effects || [])
    .map((effect) => ({ effect, plugin: allEffects.find((fx) => fx.id === effect.id) }))
    .filter(({ plugin }) => plugin && plugin.applyEffect);

  const hasCharAnimators = (
    animCharOffsetX || animCharOffsetY ||
    animCharScaleX !== 1 || animCharScaleY !== 1 ||
    animCharRotation || animCharOpacity !== 100 ||
    (opts.charOverrides && Object.keys(opts.charOverrides).length > 0) ||
    charEffects.length > 0
  );

  if (isRTL(processedText) && !hasCharAnimators && currentTracking === 0 && textSkew === 0) {
    ctx.textAlign = textAlign;
    ctx.direction = 'rtl';
    let maxLineWidth = 0;
    lines.forEach((lineStr) => {
      maxLineWidth = Math.max(maxLineWidth, ctx.measureText(lineStr).width);
    });
    lines.forEach((lineStr, lineIdx) => {
      const lineCenterY = startY + lineIdx * lineHeightPx;
      let lineX = 0;
      if (textAlign === 'left') lineX = -maxLineWidth / 2;
      else if (textAlign === 'right') lineX = maxLineWidth / 2;
      if (opts.strokeEnabled && currentStrokeWidth > 0) {
        ctx.strokeStyle = opts.strokeColor || '#000000';
        ctx.lineWidth = currentStrokeWidth;
        ctx.strokeText(lineStr, lineX, lineCenterY);
      }
      ctx.fillText(lineStr, lineX, lineCenterY);
    });
    return;
  }

  let maxLineWidth = 0;
  const measuredLines = lines.map((lineStr) => {
    const displayLine = isRTL(lineStr) ? processBiDiText(lineStr) : lineStr;
    const lineChars = Array.from(displayLine);
    const lineCharWidths = lineChars.map((char) => ctx.measureText(char).width);
    let lineTotalWidth = lineCharWidths.reduce((sum, cw) => sum + cw + currentTracking, 0);
    if (lineChars.length > 0) lineTotalWidth -= currentTracking;
    maxLineWidth = Math.max(maxLineWidth, lineTotalWidth);
    return { lineChars, lineCharWidths, lineTotalWidth };
  });

  const totalChars = measuredLines.reduce((sum, line) => sum + line.lineChars.length, 0) + Math.max(0, measuredLines.length - 1);
  let globalCharIndex = 0;

  measuredLines.forEach(({ lineChars, lineCharWidths, lineTotalWidth }, lineIdx) => {
    let startX;
    if (textAlign === 'left') startX = -maxLineWidth / 2;
    else if (textAlign === 'right') startX = maxLineWidth / 2 - lineTotalWidth;
    else startX = -lineTotalWidth / 2;
    const lineCenterY = startY + lineIdx * lineHeightPx;

    lineChars.forEach((char, i) => {
      ctx.save();
      let cx = startX + lineCharWidths[i] / 2;
      let cy = lineCenterY;
      let copacity = 1;
      let cscaleX = 1;
      let cscaleY = 1;
      let crotation = 0;

      const charPos = totalChars > 1 ? (globalCharIndex / (totalChars - 1)) * 100 : 0;
      let rangeWeight = 0;
      if (rStart === rEnd) rangeWeight = charPos <= rStart ? 1 : 0;
      else if (charPos >= rStart && charPos <= rEnd) rangeWeight = 1;
      else if (charPos < rStart) rangeWeight = Math.max(0, 1 - (rStart - charPos) / rangeSmoothness);
      else rangeWeight = Math.max(0, 1 - (charPos - rEnd) / rangeSmoothness);

      if (animCharOffsetX) cx += Number(animCharOffsetX) * rangeWeight;
      if (animCharOffsetY) cy += Number(animCharOffsetY) * rangeWeight;
      if (animCharScaleX !== 1) cscaleX *= 1 + (Number(animCharScaleX) - 1) * rangeWeight;
      if (animCharScaleY !== 1) cscaleY *= 1 + (Number(animCharScaleY) - 1) * rangeWeight;
      if (animCharRotation) crotation += ((Number(animCharRotation) * Math.PI) / 180) * rangeWeight;
      if (animCharOpacity !== 100) {
        const targetOp = Math.max(0, Math.min(100, Number(animCharOpacity))) / 100;
        copacity *= 1 - (1 - targetOp) * rangeWeight;
      }

      if (textSkew !== 0) ctx.transform(1, 0, Math.tan((textSkew * Math.PI) / 180), 1, 0, 0);

      let glyph = char;
      charEffects.forEach(({ effect, plugin }) => {
        const res = plugin.applyEffect({
          charIndex: globalCharIndex,
          char,
          fillColor: opts.fillColor,
          totalChars,
          time: localTime,
          clipDuration: clip.duration,
          controls: collectCharEffectControls(effect, transform),
        }) || {};
        if (res.yOffset) cy += res.yOffset;
        if (res.xOffset) cx += res.xOffset;
        if (res.opacity !== undefined) copacity *= res.opacity > 1 ? res.opacity / 100 : res.opacity;
        if (res.scale !== undefined) { cscaleX *= res.scale; cscaleY *= res.scale; }
        if (res.scaleX !== undefined) cscaleX *= res.scaleX;
        if (res.scaleY !== undefined) cscaleY *= res.scaleY;
        if (res.rotation !== undefined) crotation += (res.rotation * Math.PI) / 180;
        if (res.char) glyph = res.char;
        if (res.fillColor) ctx.fillStyle = res.fillColor;
      });

      const override = opts.charOverrides?.[globalCharIndex];
      if (override) {
        if (override.xOffset) cx += Number(override.xOffset);
        if (override.yOffset) cy += Number(override.yOffset);
        if (override.opacity !== undefined) copacity *= override.opacity > 1 ? override.opacity / 100 : override.opacity;
        if (override.scale !== undefined) { cscaleX *= Number(override.scale); cscaleY *= Number(override.scale); }
        if (override.rotation !== undefined) crotation += (Number(override.rotation) * Math.PI) / 180;
        if (override.fillColor) ctx.fillStyle = override.fillColor;
      }

      ctx.translate(cx, cy);
      if (crotation) ctx.rotate(crotation);
      if (cscaleX !== 1 || cscaleY !== 1) ctx.scale(cscaleX, cscaleY);
      ctx.globalAlpha *= Math.max(0, Math.min(1, copacity));

      if (opts.strokeEnabled && currentStrokeWidth > 0) {
        ctx.strokeStyle = opts.strokeColor || '#000000';
        ctx.lineWidth = currentStrokeWidth;
        ctx.strokeText(glyph, 0, 0);
      }
      ctx.fillText(glyph, 0, 0);
      ctx.restore();

      startX += lineCharWidths[i] + currentTracking;
      globalCharIndex++;
    });

    if (lineIdx < measuredLines.length - 1) globalCharIndex++;
  });
}
