/**
 * Motion Tools Inspector Component
 */

function bindSlider(id, valId, suffix = '') {
    const slider = document.getElementById(id);
    const val = document.getElementById(valId);
    if (!slider || !val) return;
    slider.addEventListener('input', () => {
        val.value = slider.value + suffix;
    });
    val.addEventListener('change', () => {
        const num = parseFloat(val.value);
        if (!isNaN(num)) {
            slider.value = num;
        }
    });
}

export function updateMotionTools(clip) {
    // Standard default transform values when clip selected
    const posXVal = document.getElementById('posXVal');
    const posYVal = document.getElementById('posYVal');
    if (posXVal) posXVal.value = '960';
    if (posYVal) posYVal.value = '540';
}

export function initMotionTools() {
    bindSlider('posX', 'posXVal');
    bindSlider('posY', 'posYVal');
    bindSlider('scale', 'scaleVal', '%');
    bindSlider('rotation', 'rotationVal', '°');
    bindSlider('opacity', 'opacityVal', '%');
}
