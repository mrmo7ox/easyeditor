import React, { useState, useRef, useEffect } from 'react';

export default function ScrubbableInput({ value, onChange, className = '', suffix = '' }) {
    const [isEditing, setIsEditing] = useState(false);
    const [tempValue, setTempValue] = useState(value);
    const inputRef = useRef(null);

    useEffect(() => {
        if (!isEditing) setTempValue(value);
    }, [value, isEditing]);

    const handleMouseDown = (e) => {
        if (isEditing) return;
        e.preventDefault();

        const startX = e.clientX;
        const startValue = Number(value) || 0;
        const multiplier = e.shiftKey ? 2 : 0.2;

        // Force body cursor while dragging
        document.body.classList.add('cursor-scrub-custom');

        const onMouseMove = (evt) => {
            const deltaX = evt.clientX - startX;
            let newValue = startValue + (deltaX * multiplier);
            newValue = Math.round(newValue * 10) / 10;

            onChange(newValue);
        };

        const onMouseUp = () => {
            document.body.classList.remove('cursor-scrub-custom');
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
        };

        document.addEventListener('mousemove', onMouseMove);
        document.addEventListener('mouseup', onMouseUp);
    };

    const handleDoubleClick = () => {
        setIsEditing(true);
        setTempValue(value);
    };

    const handleSubmit = () => {
        setIsEditing(false);
        const parsed = parseFloat(tempValue);
        if (!isNaN(parsed)) {
            onChange(parsed);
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
                onChange={(e) => setTempValue(e.target.value)}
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
            onDoubleClick={handleDoubleClick}
        >
            {Number(value).toFixed(1).replace('.0', '')}
        </span>
    );
}