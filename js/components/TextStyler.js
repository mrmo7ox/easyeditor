/**
 * Text Styler Component
 */
export function initTextStyler() {
    const swatches = document.querySelectorAll('.color-swatch');
    swatches.forEach(swatch => {
        swatch.addEventListener('click', () => {
            swatches.forEach(s => s.style.transform = '');
            swatch.style.transform = 'scale(1.2)';
        });
    });

    // Alignment buttons
    const alignBtns = document.querySelectorAll('.flex-1.h-6');
    alignBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            if (['Left', 'Center', 'Right', 'Justify'].includes(btn.textContent.trim())) {
                alignBtns.forEach(b => {
                    if (['Left', 'Center', 'Right', 'Justify'].includes(b.textContent.trim())) {
                        b.className = 'flex-1 h-6 bg-ae-surface border border-ae-border rounded text-2xs text-ae-muted hover:text-ae-text';
                    }
                });
                btn.className = 'flex-1 h-6 bg-ae-active text-white rounded text-2xs';
            }
        });
    });
}
