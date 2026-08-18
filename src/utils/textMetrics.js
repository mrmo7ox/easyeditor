/**
 * textMetrics.js
 * Shared utility for measuring precise rendered bounding box dimensions of text layers.
 * Uses 2D Canvas measureText to account for font family, weight, tracking, and multi-line height.
 */
import { isRTL, processBiDiText } from './arabicShaper';

let tempCanvas = null;
let tempCtx = null;

export function getTextMetrics(textOptions = {}, transform = {}) {
    const textStr = textOptions.text || '';
    const fontSize = transform?.fontSize !== undefined ? transform.fontSize : (textOptions.fontSize || 100);
    const fontFamily = textOptions.fontFamily || 'sans-serif';
    const fontWeight = textOptions.fontWeight || 'normal';
    const tracking = transform?.tracking !== undefined ? transform.tracking : (textOptions.tracking || 0);
    const lineHeight = transform?.lineHeight !== undefined ? transform.lineHeight : (textOptions.lineHeight || 1.2);

    if (!tempCanvas && typeof document !== 'undefined') {
        tempCanvas = document.createElement('canvas');
        tempCtx = tempCanvas.getContext('2d');
    }

    let processedText = textStr;
    if (textOptions.textTransform === 'uppercase') processedText = processedText.toUpperCase();
    else if (textOptions.textTransform === 'lowercase') processedText = processedText.toLowerCase();
    else if (textOptions.textTransform === 'capitalize') processedText = processedText.replace(/\b\w/g, l => l.toUpperCase());

    const lines = processedText.split('\n');
    let maxLineWidth = 0;

    if (tempCtx) {
        tempCtx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
        lines.forEach(line => {
            const hasRTL = isRTL(line);
            if (hasRTL) {
                // For RTL / Arabic text, measure shaped line width accurately
                const displayLine = processBiDiText(line);
                const chars = Array.from(displayLine);
                let lineWidth = 0;
                chars.forEach(char => {
                    lineWidth += tempCtx.measureText(char).width + tracking;
                });
                if (chars.length > 0) lineWidth -= tracking;
                if (lineWidth > maxLineWidth) maxLineWidth = lineWidth;
            } else {
                const chars = line.split('');
                let lineWidth = 0;
                chars.forEach(char => {
                    lineWidth += tempCtx.measureText(char).width + tracking;
                });
                if (chars.length > 0) {
                    lineWidth -= tracking;
                }
                if (lineWidth > maxLineWidth) {
                    maxLineWidth = lineWidth;
                }
            }
        });
    }

    const width = maxLineWidth || 100;
    const numLines = Math.max(1, lines.length);
    const height = (numLines - 1) * (fontSize * lineHeight) + fontSize;

    return { width, height, lines };
}
