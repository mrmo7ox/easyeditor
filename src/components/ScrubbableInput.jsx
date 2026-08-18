import React, { useState, useRef, useEffect } from 'react';

export default function ScrubbableInput({
    value,
    onChange,
    onDragStart,
    className = '',
    suffix = '',
    min = -Infinity,
    max = Infinity,
    step = 1,
}) {
    const [isEditing, setIsEditing] = useState(false);
    const [tempValue, setTempValue] = useState(value);
    const inputRef = useRef(null);

    useEffect(() => {
        if (!isEditing) setTempValue(value);
    }, [value, isEditing]);

    useEffect(() => {
        if (isEditing && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [isEditing]);

    const handleMouseDown = (e) => {
        if (isEditing) return;
        if (e.button !== 0) return;

        const startX = e.clientX;
        const startY = e.clientY;
        const startValue = Number(value) || 0;

        // Scale drag sensitivity by step: fine-grained steps drag slowly, coarse steps drag faster
        const baseSensitivity = Math.max(0.01, Math.min(step, 1));
        const multiplier = e.shiftKey ? baseSensitivity * 10 : baseSensitivity;
        let hasDragged = false;

        // Force body cursor while dragging
        document.body.classList.add('cursor-scrub-custom');

        const onMouseMove = (evt) => {
            const deltaX = evt.clientX - startX;
            const deltaY = evt.clientY - startY;
            if (!hasDragged && (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3)) {
                hasDragged = true;
                onDragStart?.();
            }
            if (hasDragged) {
                let newValue = startValue + (deltaX * multiplier);
                // Round to the nearest step increment
                newValue = Math.round(newValue / step) * step;
                // Clamp to [min, max]
                newValue = Math.min(max, Math.max(min, newValue));
                onChange(newValue);
            }
        };

        const onMouseUp = () => {
            document.body.classList.remove('cursor-scrub-custom');
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);

            if (!hasDragged) {
                setIsEditing(true);
                setTempValue(value);
            }
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

    const handleSubmit = () => {
        setIsEditing(false);
        const parsed = parseFloat(tempValue);
        if (!isNaN(parsed)) {
            // Clamp to [min, max] on manual input commit
            const clamped = Math.min(max, Math.max(min, parsed));
            if (clamped !== value) {
                onDragStart?.();
            }
            onChange(clamped);
        } else {
            setTempValue(value);
        }
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter') {
            handleSubmit();
        } else if (e.key === 'Escape') {
            setIsEditing(false);
            setTempValue(value);
        }
    };

    if (isEditing) {
        return (
            <input
                ref={inputRef}
                type="number"
                className={`outline-none bg-ae-active text-white rounded px-1 ${className}`}
                value={tempValue}
                min={min === -Infinity ? undefined : min}
                max={max === Infinity ? undefined : max}
                step={step}
                onChange={(e) => setTempValue(e.target.value)}
                onFocus={(e) => e.target.select()}
                onClick={(e) => e.target.select()}
                onBlur={handleSubmit}
                onKeyDown={handleKeyDown}
                autoFocus
            />
        );
    }

    return (
        <span
            className={`cursor-scrub-custom hover:text-white transition-colors select-none ${className}`}
            onMouseDown={handleMouseDown}
        >
            {Number(value).toFixed(1).replace('.0', '')}{suffix}
        </span>
    );
}